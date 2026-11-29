use crate::domain::{
    AccountBalance, ActionIntent, ActionProposal, AuditEntry, BeloQuote, ConnectionMode, Contact,
    Currency, LiveMarketRates, MarketRateItem, McpTraceEntry, OAuthStatus, OperationKind,
    PaymentRail, PiggyBank, ProposalStatus, RuleSet,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{Duration, Utc};
use rand::RngCore;
use reqwest::StatusCode;
use rust_decimal::Decimal;
use rust_decimal_macros::dec;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Instant;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use uuid::Uuid;

const SESSION_FILENAME: &str = "belo_mcp_session.json";

pub const BELO_MCP_URL: &str = "https://b2b.belo.app/mcp";
pub const BELO_RESOURCE_URL: &str = "https://b2b.belo.app";
pub const BELO_BIFROST_FALLBACK: &str = "https://bifrost.belo.app";
pub const BELO_PUBLIC_PRICE_URL: &str = "https://api.belo.app/public/price";
pub const BELO_REDIRECT_URI: &str = "http://127.0.0.1:43821/oauth/callback";
#[cfg(mobile)]
const BELO_CLIENT_NAME: &str = "belo Copilot (Mobile Tauri v2)";
#[cfg(not(mobile))]
const BELO_CLIENT_NAME: &str = "belo Copilot (Desktop Tauri v2)";
pub const DEMO_OTP_CODE: &str = "482910";

/// Validates OAuth authorization callback URLs (desktop loopback or mobile deep link `belocopilot://`),
/// checks CSRF `state` and extracts a non-empty authorization `code`.
pub fn parse_oauth_callback_url(raw_url: &str, expected_state: &str) -> Result<String, String> {
    if expected_state.trim().is_empty() {
        return Err("No hay un flujo OAuth pendiente en curso.".to_string());
    }
    let parsed = url::Url::parse(raw_url.trim())
        .map_err(|_| "Callback OAuth malformado.".to_string())?;

    let mut code: Option<String> = None;
    let mut state: Option<String> = None;
    let mut oauth_error: Option<String> = None;

    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            "error" => oauth_error = Some(v.into_owned()),
            _ => {}
        }
    }

    if let Some(err) = oauth_error {
        return Err(format!("Belo canceló o rechazó la autorización ({}).", err));
    }
    if state.as_deref() != Some(expected_state) {
        return Err("Validación de state CSRF fallida en callback OAuth.".to_string());
    }

    code.filter(|c| !c.trim().is_empty())
        .ok_or_else(|| "Belo no devolvió código de autorización.".to_string())
}

fn escape_html(raw: &str) -> String {
    let mut escaped = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            '\'' => escaped.push_str("&#39;"),
            _ => escaped.push(ch),
        }
    }
    escaped
}

/// Validates that a URL is strictly HTTPS and hosted on `belo.app` or `*.belo.app`.
pub fn validate_belo_url(raw: &str) -> Result<url::Url, String> {
    let parsed = url::Url::parse(raw.trim()).map_err(|_| "URL de Belo inválida.".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Solo se permiten enlaces HTTPS oficiales de Belo.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URL rechazada por contener credenciales embebidas.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL sin dominio válido.".to_string())?;
    if host == "belo.app" || host.ends_with(".belo.app") {
        Ok(parsed)
    } else {
        Err(format!(
            "Dominio no autorizado ({}). Solo se permiten enlaces de *.belo.app.",
            host
        ))
    }
}

#[derive(Debug, Clone)]
pub struct BeloSimulatedStore {
    pub balances: Vec<AccountBalance>,
    pub piggy_banks: Vec<PiggyBank>,
    pub contacts: Vec<Contact>,
    pub mcp_traces: Vec<McpTraceEntry>,
    pub audit_log: Vec<AuditEntry>,
    pub executed_idempotency_keys: HashSet<String>,
}

impl Default for BeloSimulatedStore {
    fn default() -> Self {
        let now = Utc::now();
        let balances = vec![
            AccountBalance {
                currency: Currency::Ars,
                simple_label: "Pesos argentinos".to_string(),
                helper_text: "Para gastos diarios, CVU o pasar a dólares".to_string(),
                amount: dec!(485000.00),
                usd_equivalent: Currency::Ars.to_usd(dec!(485000.00)),
            },
            AccountBalance {
                currency: Currency::Usdc,
                simple_label: "Dólares digitales".to_string(),
                helper_text: "Protege tus ahorros de la inflación (USDC)".to_string(),
                amount: dec!(1240.50),
                usd_equivalent: dec!(1240.50),
            },
            AccountBalance {
                currency: Currency::Brl,
                simple_label: "Reales para Pix".to_string(),
                helper_text: "Listos para pagar QR y comercios en Brasil".to_string(),
                amount: dec!(620.00),
                usd_equivalent: Currency::Brl.to_usd(dec!(620.00)),
            },
        ];

        let piggy_banks = vec![
            PiggyBank {
                id: "pb-tranquilidad".to_string(),
                name: "Fondo de tranquilidad".to_string(),
                currency: Currency::Usdc,
                balance: dec!(480.00),
                goal: dec!(1000.00),
                annual_yield_percent: dec!(4.8),
                description: "Reserva en dólares digitales que rinde todos los días.".to_string(),
            },
            PiggyBank {
                id: "pb-brasil".to_string(),
                name: "Viaje a Brasil".to_string(),
                currency: Currency::Usdc,
                balance: dec!(200.00),
                goal: dec!(500.00),
                annual_yield_percent: dec!(4.8),
                description: "Ahorro apartado para pagar con Pix sin recargos.".to_string(),
            },
        ];

        let contacts = vec![
            Contact {
                id: "ct-sofia".to_string(),
                name: "Sofía Méndez".to_string(),
                handle: "@sofia".to_string(),
                rail: PaymentRail::Belotag,
                trusted: true,
            },
            Contact {
                id: "ct-paulista".to_string(),
                name: "Café Paulista".to_string(),
                handle: "cafe.paulista@pix.br".to_string(),
                rail: PaymentRail::Pix,
                trusted: true,
            },
            Contact {
                id: "ct-alquiler".to_string(),
                name: "Alquiler Depto".to_string(),
                handle: "alquiler.depto.belo".to_string(),
                rail: PaymentRail::CvuAlias,
                trusted: true,
            },
        ];

        let mcp_traces = vec![
            McpTraceEntry {
                id: "tr-init-1".to_string(),
                timestamp: now - Duration::minutes(12),
                tool_name: "belo_get_balances".to_string(),
                mode: ConnectionMode::Simulated,
                status: "200 OK".to_string(),
                latency_ms: 42,
                request_summary: "{}".to_string(),
                response_summary: "ARS 485,000.00 | USDC 1,240.50 | BRL 620.00".to_string(),
            },
            McpTraceEntry {
                id: "tr-init-2".to_string(),
                timestamp: now - Duration::minutes(12),
                tool_name: "belo_get_piggy_banks".to_string(),
                mode: ConnectionMode::Simulated,
                status: "200 OK".to_string(),
                latency_ms: 38,
                request_summary: "{}".to_string(),
                response_summary: "2 alcancías activas (4.8% APR)".to_string(),
            },
        ];

        let audit_log = vec![AuditEntry {
            id: "aud-init-1".to_string(),
            idempotency_key: "init-seed-001".to_string(),
            timestamp: now - Duration::hours(3),
            action_title: "Ahorro automático a Fondo de tranquilidad".to_string(),
            status: ProposalStatus::Executed,
            amount_display: "50.00 USDC -> Alcancía".to_string(),
            fee_display: "Sin comisión (0.00%)".to_string(),
            plain_explanation:
                "Separamos 50.00 dólares digitales a tu alcancía «Fondo de tranquilidad» para que generen rendimiento anual estimado del 4.8%."
                    .to_string(),
            rule_summary: "Regla de ahorro automático (20%) + confirmación con código Belo".to_string(),
            approval_method: "Código por correo Belo".to_string(),
        }];

        Self {
            balances,
            piggy_banks,
            contacts,
            mcp_traces,
            audit_log,
            executed_idempotency_keys: HashSet::new(),
        }
    }
}

impl BeloSimulatedStore {
    /// Clean real-account baseline store (`0.00` across ARS/USDC/BRL, no Demo funds or traces).
    pub fn empty_live() -> Self {
        let balances = vec![
            AccountBalance {
                currency: Currency::Ars,
                simple_label: "Pesos argentinos".to_string(),
                helper_text: "Saldo real sincronizado desde tu cuenta de Belo".to_string(),
                amount: dec!(0.00),
                usd_equivalent: dec!(0.00),
            },
            AccountBalance {
                currency: Currency::Usdc,
                simple_label: "Dólares digitales".to_string(),
                helper_text: "Saldo real sincronizado desde tu cuenta de Belo".to_string(),
                amount: dec!(0.00),
                usd_equivalent: dec!(0.00),
            },
            AccountBalance {
                currency: Currency::Brl,
                simple_label: "Reales para Pix".to_string(),
                helper_text: "Saldo real sincronizado desde tu cuenta de Belo".to_string(),
                amount: dec!(0.00),
                usd_equivalent: dec!(0.00),
            },
        ];

        Self {
            balances,
            piggy_banks: Vec::new(),
            contacts: Vec::new(),
            mcp_traces: Vec::new(),
            audit_log: Vec::new(),
            executed_idempotency_keys: HashSet::new(),
        }
    }

    pub fn total_usd_display(&self) -> String {
        let mut total = Decimal::ZERO;
        for b in &self.balances {
            total = total.checked_add(b.usd_equivalent).unwrap_or(total);
        }
        for p in &self.piggy_banks {
            if let Some(u) = p.currency.to_usd_checked(p.balance) {
                total = total.checked_add(u).unwrap_or(total);
            }
        }
        format!("{:.2}", total.round_dp(2))
    }

    pub fn recalculate_equivalents(&mut self) {
        for b in &mut self.balances {
            b.usd_equivalent = b.currency.to_usd(b.amount);
        }
    }

    pub fn create_quote(
        &mut self,
        intent: &ActionIntent,
        mode: ConnectionMode,
    ) -> Result<BeloQuote, String> {
        let quote = build_pure_quote(intent)?;

        self.record_trace(
            "belo_create_quote",
            mode,
            "200 OK",
            64,
            format!(
                "{} {} -> {} via {}",
                intent.source_amount.round_dp(2),
                intent.source_currency.code(),
                intent.target_currency.code(),
                intent.rail.label()
            ),
            format!(
                "quoteId={} | recibe {} {} | fee {}%",
                quote.quote_id,
                quote.target_amount.round_dp(2),
                intent.target_currency.code(),
                quote.fee_percent
            ),
        );

        Ok(quote)
    }

    pub fn execute_approved(
        &mut self,
        proposal: &ActionProposal,
        rules: &mut RuleSet,
        mode: ConnectionMode,
    ) -> Result<(), String> {
        let intent = &proposal.intent;
        let quote = &proposal.quote;

        if Utc::now() > quote.expires_at {
            return Err("La cotización de 15 minutos venció. Pide una cotización nueva al copiloto.".to_string());
        }

        if self.executed_idempotency_keys.contains(&intent.idempotency_key) {
            return Err("Operación duplicada bloqueada por idempotencia.".to_string());
        }

        let total_debit = quote
            .source_amount
            .checked_add(quote.fee_amount_source)
            .ok_or_else(|| "Desbordamiento numérico al calcular débito total.".to_string())?;
        let source_bal = self
            .balances
            .iter_mut()
            .find(|b| b.currency == intent.source_currency)
            .ok_or_else(|| format!("No existe cuenta en {}", intent.source_currency.code()))?;

        if source_bal.amount < total_debit {
            return Err("Saldo insuficiente al confirmar la operación.".to_string());
        }
        source_bal.amount = source_bal
            .amount
            .checked_sub(total_debit)
            .ok_or_else(|| "Saldo insuficiente al debitar.".to_string())?
            .round_dp(2);

        match intent.kind {
            OperationKind::ConvertCurrency => {
                if let Some(target_bal) = self
                    .balances
                    .iter_mut()
                    .find(|b| b.currency == intent.target_currency)
                {
                    target_bal.amount = target_bal
                        .amount
                        .checked_add(quote.target_amount)
                        .ok_or_else(|| "Desbordamiento al acreditar cuenta destino.".to_string())?
                        .round_dp(2);
                } else {
                    self.balances.push(AccountBalance {
                        currency: intent.target_currency,
                        simple_label: intent.target_currency.simple_name().to_string(),
                        helper_text: "Cuenta habilitada".to_string(),
                        amount: quote.target_amount.round_dp(2),
                        usd_equivalent: intent.target_currency.to_usd(quote.target_amount),
                    });
                }
            }
            OperationKind::FundPiggyBank => {
                let target_id = intent.piggy_bank_id.as_deref().unwrap_or("pb-tranquilidad");
                if let Some(pb) = self.piggy_banks.iter_mut().find(|p| p.id == target_id) {
                    pb.balance = pb
                        .balance
                        .checked_add(quote.target_amount)
                        .ok_or_else(|| "Desbordamiento en alcancía.".to_string())?
                        .round_dp(2);
                } else if let Some(first_pb) = self.piggy_banks.first_mut() {
                    first_pb.balance = first_pb
                        .balance
                        .checked_add(quote.target_amount)
                        .ok_or_else(|| "Desbordamiento en alcancía.".to_string())?
                        .round_dp(2);
                }
            }
            OperationKind::TransferBelotag
            | OperationKind::TransferCvu
            | OperationKind::WithdrawPix
            | OperationKind::TransferCrypto
            | OperationKind::SimulateSalaryDeposit => {}
        }

        self.recalculate_equivalents();
        rules.daily_spent_usd = rules
            .daily_spent_usd
            .checked_add(quote.usd_equivalent)
            .ok_or_else(|| "Desbordamiento en acumulado diario.".to_string())?
            .round_dp(2);
        self.executed_idempotency_keys
            .insert(intent.idempotency_key.clone());

        self.record_trace(
            "belo_confirm_approval",
            mode,
            "200 OK",
            91,
            format!("quoteId={} otp=******", quote.quote_id),
            format!(
                "Ejecutado: -{} {} | +{} {}",
                total_debit.round_dp(2),
                quote.source_currency.code(),
                quote.target_amount.round_dp(2),
                quote.target_currency.code()
            ),
        );

        let amount_display = if quote.source_currency == quote.target_currency {
            format!(
                "{} {} -> {}",
                quote.source_amount.round_dp(2),
                quote.source_currency.code(),
                intent.recipient_label
            )
        } else {
            format!(
                "{} {} -> {} {}",
                quote.source_amount.round_dp(2),
                quote.source_currency.code(),
                quote.target_amount.round_dp(2),
                quote.target_currency.code()
            )
        };

        let fee_display = if quote.fee_percent == Decimal::ZERO {
            "Sin comisión (0.00%)".to_string()
        } else {
            format!(
                "{} {} ({}%)",
                quote.fee_amount_source.round_dp(2),
                quote.source_currency.code(),
                quote.fee_percent.round_dp(2)
            )
        };

        self.audit_log.insert(
            0,
            AuditEntry {
                id: format!("aud-{}", &Uuid::new_v4().to_string()[..8]),
                idempotency_key: intent.idempotency_key.clone(),
                timestamp: Utc::now(),
                action_title: proposal.plain_title.clone(),
                status: ProposalStatus::Executed,
                amount_display,
                fee_display,
                plain_explanation: proposal.plain_explanation.clone(),
                rule_summary: format!(
                    "Reglas OK (USD {} / límite USD {})",
                    quote.usd_equivalent.round_dp(2),
                    rules.per_tx_limit_usd.round_dp(2)
                ),
                approval_method: "Link Belo + código OTP verificado".to_string(),
            },
        );

        Ok(())
    }

    pub fn record_blocked_or_rejected(
        &mut self,
        proposal: &ActionProposal,
        status: ProposalStatus,
        reason: &str,
    ) {
        let amount_display = format!(
            "{} {} ({})",
            proposal.quote.source_amount.round_dp(2),
            proposal.quote.source_currency.code(),
            proposal.intent.rail.label()
        );
        self.audit_log.insert(
            0,
            AuditEntry {
                id: format!("aud-{}", &Uuid::new_v4().to_string()[..8]),
                idempotency_key: proposal.intent.idempotency_key.clone(),
                timestamp: Utc::now(),
                action_title: proposal.plain_title.clone(),
                status,
                amount_display,
                fee_display: "$0 ejecutado".to_string(),
                plain_explanation: reason.to_string(),
                rule_summary: if status == ProposalStatus::BlockedByPolicy {
                    "Detenido automáticamente por el escudo de reglas".to_string()
                } else {
                    "Cancelado manualmente por la persona".to_string()
                },
                approval_method: "Sin ejecución (0 fondos movidos)".to_string(),
            },
        );
    }

    pub fn record_trace(
        &mut self,
        tool_name: &str,
        mode: ConnectionMode,
        status: &str,
        latency_ms: u64,
        request_summary: String,
        response_summary: String,
    ) {
        self.mcp_traces.insert(
            0,
            McpTraceEntry {
                id: format!("tr-{}", &Uuid::new_v4().to_string()[..8]),
                timestamp: Utc::now(),
                tool_name: tool_name.to_string(),
                mode,
                status: status.to_string(),
                latency_ms,
                request_summary,
                response_summary,
            },
        );
        if self.mcp_traces.len() > 30 {
            self.mcp_traces.truncate(30);
        }
    }
}

/// Pure quote builder shared between `BeloSimulatedStore` and MCP dry-run policy simulation.
pub fn build_pure_quote(intent: &ActionIntent) -> Result<BeloQuote, String> {
    let (rate_display, rate_label, target_amount) = compute_conversion(
        intent.source_currency,
        intent.target_currency,
        intent.source_amount,
    )?;

    let fee_percent = match intent.rail {
        PaymentRail::InternalSwap => dec!(0.35),
        PaymentRail::Pix => dec!(0.50),
        PaymentRail::Crypto => dec!(0.40),
        PaymentRail::PiggyBank | PaymentRail::Belotag | PaymentRail::CvuAlias => dec!(0.00),
    };

    let fee_amount_source = intent
        .source_amount
        .checked_mul(fee_percent)
        .and_then(|v| v.checked_div(dec!(100)))
        .ok_or_else(|| "El monto supera la capacidad numérica segura para calcular comisión.".to_string())?
        .round_dp(2);
    let usd_equivalent = intent
        .source_currency
        .to_usd_checked(intent.source_amount)
        .ok_or_else(|| "El monto supera la conversión máxima segura a USD.".to_string())?;
    let quote_id = format!("q-{}", &Uuid::new_v4().to_string()[..8]);

    Ok(BeloQuote {
        quote_id: quote_id.clone(),
        source_currency: intent.source_currency,
        target_currency: intent.target_currency,
        source_amount: intent.source_amount,
        target_amount,
        usd_equivalent,
        exchange_rate_display: rate_display,
        rate_label,
        fee_amount_source,
        fee_percent,
        approval_url: format!("https://app.belo.app/approve/{}", quote_id),
        expires_at: Utc::now() + Duration::minutes(15),
        demo_otp_code: DEMO_OTP_CODE.to_string(),
    })
}

pub fn compute_conversion(
    src: Currency,
    dst: Currency,
    amount: Decimal,
) -> Result<(Decimal, String, Decimal), String> {
    if src == dst {
        return Ok((
            dec!(1.0),
            format!("1 {} = 1 {}", src.code(), dst.code()),
            amount.round_dp(2),
        ));
    }
    let usd_val = match src {
        Currency::Usdc | Currency::Usdt => Some(amount),
        Currency::Ars => amount.checked_div(dec!(1180)),
        Currency::Brl => amount.checked_div(dec!(5.75)),
        Currency::Btc => amount.checked_mul(dec!(92000)),
        Currency::Eth => amount.checked_mul(dec!(3100)),
    }
    .ok_or_else(|| "El monto supera el rango de conversión segura.".to_string())?;

    let target = match dst {
        Currency::Usdc | Currency::Usdt => Some(usd_val),
        Currency::Ars => usd_val.checked_mul(dec!(1180)),
        Currency::Brl => usd_val.checked_mul(dec!(5.75)),
        Currency::Btc => usd_val.checked_div(dec!(92000)),
        Currency::Eth => usd_val.checked_div(dec!(3100)),
    }
    .ok_or_else(|| "El monto supera el rango de conversión segura en destino.".to_string())?;

    let rate = if amount > Decimal::ZERO {
        target
            .checked_div(amount)
            .ok_or_else(|| "No se pudo calcular la tasa exacta.".to_string())?
            .round_dp(6)
    } else {
        Decimal::ZERO
    };
    let label = match (src, dst) {
        (Currency::Ars, Currency::Usdc) | (Currency::Ars, Currency::Usdt) => {
            "1 dólar digital = 1,180 ARS".to_string()
        }
        (Currency::Usdc, Currency::Ars) | (Currency::Usdt, Currency::Ars) => {
            "1 dólar digital = 1,180 ARS".to_string()
        }
        (Currency::Usdc, Currency::Brl) | (Currency::Usdt, Currency::Brl) => {
            "1 dólar digital = 5.75 BRL".to_string()
        }
        (Currency::Brl, Currency::Usdc) | (Currency::Brl, Currency::Usdt) => {
            "1 dólar digital = 5.75 BRL".to_string()
        }
        _ => format!("1 {} = {} {}", src.code(), rate.normalize(), dst.code()),
    };
    Ok((rate, label, target.round_dp(2)))
}

#[derive(Debug, Deserialize)]
struct ProtectedResourceMetadata {
    #[allow(dead_code)]
    resource: Option<String>,
    authorization_servers: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct OAuthMetadata {
    authorization_endpoint: String,
    token_endpoint: String,
    registration_endpoint: Option<String>,
}

#[derive(Debug, Deserialize)]
struct DcrResponse {
    client_id: String,
}

#[derive(Debug, Deserialize)]
struct OAuthErrorPayload {
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
}

#[derive(Debug, Serialize)]
struct DcrRequest<'a> {
    client_name: &'a str,
    redirect_uris: Vec<&'a str>,
    grant_types: Vec<&'a str>,
    response_types: Vec<&'a str>,
    token_endpoint_auth_method: &'a str,
}

fn sanitize_error_snippet(raw: &str, max_chars: usize) -> String {
    let normalized = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    normalized.chars().take(max_chars).collect()
}

fn format_error_chain(err: &dyn std::error::Error) -> String {
    let mut parts = vec![err.to_string()];
    let mut current = err.source();
    let mut depth = 0;
    while let Some(src) = current {
        let msg = src.to_string();
        if !msg.is_empty() && parts.last().map(|p| p.as_str()) != Some(msg.as_str()) {
            parts.push(msg);
        }
        current = src.source();
        depth += 1;
        if depth >= 4 {
            break;
        }
    }
    sanitize_error_snippet(&parts.join(" -> "), 260)
}

/// Pending authorization-code parameters extracted for foreground token exchange.
pub struct PendingTokenExchange {
    pub http: reqwest::Client,
    pub token_endpoint: String,
    pub client_id: String,
    pub redirect_uri: String,
    pub verifier: String,
    pub auth_code: String,
}

/// Prepared OAuth PKCE metadata produced off-lock before committing to AppState.
pub struct PreparedOAuthFlow {
    pub client_id: Option<String>,
    pub redirect_uri: String,
    pub pkce_verifier: String,
    pub oauth_state: String,
    pub token_endpoint: String,
    pub authorization_url: String,
    pub granted_scopes: Vec<String>,
    pub note: String,
}

/// Persisted OAuth + mode session written atomically inside private app data dir.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedMcpSession {
    pub mode: ConnectionMode,
    pub client_id: Option<String>,
    pub registered_redirect_uri: Option<String>,
    pub token_endpoint: Option<String>,
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    pub granted_scopes: Vec<String>,
}

impl std::fmt::Debug for PersistedMcpSession {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PersistedMcpSession")
            .field("mode", &self.mode)
            .field("client_id", &self.client_id)
            .field("registered_redirect_uri", &self.registered_redirect_uri)
            .field("token_endpoint", &self.token_endpoint)
            .field(
                "access_token",
                &self.access_token.as_ref().map(|_| "[REDACTED]"),
            )
            .field(
                "refresh_token",
                &self.refresh_token.as_ref().map(|_| "[REDACTED]"),
            )
            .field("granted_scopes", &self.granted_scopes)
            .finish()
    }
}

pub(crate) fn write_private_json_file<T: Serialize>(
    dir: &Path,
    filename: &str,
    value: &T,
) -> Result<(), String> {
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("No se pudo preparar directorio privado: {}", e))?;
    let payload = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Error serializando configuración privada: {}", e))?;
    let tmp_path = dir.join(format!("{}.tmp", filename));
    let final_path = dir.join(filename);
    std::fs::write(&tmp_path, payload.as_bytes())
        .map_err(|e| format!("Error guardando archivo privado: {}", e))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o600));
    }

    std::fs::rename(&tmp_path, &final_path)
        .map_err(|e| format!("Error finalizando guardado privado: {}", e))?;
    Ok(())
}

pub(crate) fn read_private_json_file<T: serde::de::DeserializeOwned>(
    dir: &Path,
    filename: &str,
) -> Option<T> {
    let raw = std::fs::read_to_string(dir.join(filename)).ok()?;
    serde_json::from_str::<T>(&raw).ok()
}

pub(crate) fn delete_private_file(dir: &Path, filename: &str) {
    let _ = std::fs::remove_file(dir.join(filename));
}

pub fn save_persisted_session(dir: &Path, session: &PersistedMcpSession) -> Result<(), String> {
    write_private_json_file(dir, SESSION_FILENAME, session)
}

pub fn load_persisted_session(dir: &Path) -> Option<PersistedMcpSession> {
    read_private_json_file(dir, SESSION_FILENAME)
}

pub fn clear_persisted_session(dir: &Path) {
    delete_private_file(dir, SESSION_FILENAME);
}

/// Real read-only synchronization payload returned from Belo MCP.
#[derive(Debug, Clone)]
pub struct LiveAccountSyncOutput {
    pub balances: Vec<AccountBalance>,
    pub piggy_banks: Vec<PiggyBank>,
    pub audit_log: Vec<AuditEntry>,
    pub traces: Vec<McpTraceEntry>,
}

/// Live client for Belo's official HTTP + OAuth MCP server (`https://b2b.belo.app/mcp`).
/// Access tokens, refresh tokens, state and PKCE verifiers never leave Rust and are redacted in Debug.
#[derive(Clone)]
pub struct BeloMcpLiveClient {
    http: reqwest::Client,
    mcp_url: String,
    client_id: Option<String>,
    registered_redirect_uri: Option<String>,
    access_token: Option<String>,
    refresh_token: Option<String>,
    pkce_verifier: Option<String>,
    oauth_state: Option<String>,
    pending_auth_code: Option<String>,
    token_endpoint: Option<String>,
    last_auth_url: Option<String>,
    granted_scopes: Vec<String>,
    mcp_session_id: Option<String>,
    discovered_tools: Vec<String>,
    last_synced_at: Option<String>,
    last_note: String,
}

impl std::fmt::Debug for BeloMcpLiveClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("BeloMcpLiveClient")
            .field("mcp_url", &self.mcp_url)
            .field("client_id", &self.client_id)
            .field("registered_redirect_uri", &self.registered_redirect_uri)
            .field(
                "access_token",
                &self.access_token.as_ref().map(|_| "[REDACTED]"),
            )
            .field(
                "refresh_token",
                &self.refresh_token.as_ref().map(|_| "[REDACTED]"),
            )
            .field(
                "pkce_verifier",
                &self.pkce_verifier.as_ref().map(|_| "[REDACTED]"),
            )
            .field(
                "oauth_state",
                &self.oauth_state.as_ref().map(|_| "[REDACTED]"),
            )
            .field(
                "pending_auth_code",
                &self.pending_auth_code.as_ref().map(|_| "[REDACTED]"),
            )
            .field("token_endpoint", &self.token_endpoint)
            .field("last_auth_url", &self.last_auth_url)
            .field("granted_scopes", &self.granted_scopes)
            .field("mcp_session_id", &self.mcp_session_id)
            .field("discovered_tools", &self.discovered_tools)
            .field("last_synced_at", &self.last_synced_at)
            .field("last_note", &self.last_note)
            .finish()
    }
}

impl Default for BeloMcpLiveClient {
    fn default() -> Self {
        let http = reqwest::Client::builder()
            .user_agent(concat!("belo-copilot/", env!("CARGO_PKG_VERSION")))
            .pool_max_idle_per_host(0)
            .connect_timeout(std::time::Duration::from_secs(10))
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            http,
            mcp_url: BELO_MCP_URL.to_string(),
            client_id: None,
            registered_redirect_uri: None,
            access_token: None,
            refresh_token: None,
            pkce_verifier: None,
            oauth_state: None,
            pending_auth_code: None,
            token_endpoint: None,
            last_auth_url: None,
            granted_scopes: vec![
                "account:read".to_string(),
                "vaults:read".to_string(),
                "transactions:read".to_string(),
            ],
            mcp_session_id: None,
            discovered_tools: Vec::new(),
            last_synced_at: None,
            last_note: "Listo para iniciar OAuth PKCE con registro dinámico contra Belo (bifrost.belo.app)."
                .to_string(),
        }
    }
}

impl BeloMcpLiveClient {
    pub fn http_client(&self) -> reqwest::Client {
        self.http.clone()
    }

    pub fn client_id(&self) -> Option<String> {
        self.client_id.clone()
    }

    pub fn registered_redirect_uri(&self) -> Option<String> {
        self.registered_redirect_uri.clone()
    }

    pub fn is_connected(&self) -> bool {
        self.access_token.is_some()
    }

    pub fn export_session(&self, mode: ConnectionMode) -> PersistedMcpSession {
        PersistedMcpSession {
            mode,
            client_id: self.client_id.clone(),
            registered_redirect_uri: self.registered_redirect_uri.clone(),
            token_endpoint: self.token_endpoint.clone(),
            access_token: self.access_token.clone(),
            refresh_token: self.refresh_token.clone(),
            granted_scopes: self.granted_scopes.clone(),
        }
    }

    pub fn restore_session(&mut self, s: &PersistedMcpSession) {
        self.client_id = s.client_id.clone();
        self.registered_redirect_uri = s.registered_redirect_uri.clone();
        self.token_endpoint = s.token_endpoint.clone();
        self.access_token = s.access_token.clone();
        self.refresh_token = s.refresh_token.clone();
        if !s.granted_scopes.is_empty() {
            self.granted_scopes = s.granted_scopes.clone();
        }
        if self.access_token.is_some() {
            self.last_note =
                "Sesión OAuth restaurada automáticamente. Sincronizando tu cuenta real de Belo..."
                    .to_string();
        }
    }

    pub fn disconnect(&mut self) -> OAuthStatus {
        self.access_token = None;
        self.refresh_token = None;
        self.pkce_verifier = None;
        self.oauth_state = None;
        self.pending_auth_code = None;
        self.last_auth_url = None;
        self.mcp_session_id = None;
        self.discovered_tools.clear();
        self.last_synced_at = None;
        self.last_note =
            "Sesión de Belo MCP cerrada en este dispositivo. Conecta cuando quieras operar en real."
                .to_string();
        self.status()
    }

    pub fn status(&self) -> OAuthStatus {
        OAuthStatus {
            mcp_url: self.mcp_url.clone(),
            connected: self.access_token.is_some(),
            client_id_registered: self.client_id.is_some(),
            pending_exchange: self.pending_auth_code.is_some(),
            granted_scopes: self.granted_scopes.clone(),
            authorization_url: self.last_auth_url.clone(),
            last_synced_at: self.last_synced_at.clone(),
            discovered_tools: self.discovered_tools.clone(),
            note: self.last_note.clone(),
        }
    }

    pub fn apply_prepared_oauth(&mut self, flow: PreparedOAuthFlow) -> OAuthStatus {
        if let Some(cid) = flow.client_id {
            self.client_id = Some(cid);
        }
        self.registered_redirect_uri = Some(flow.redirect_uri);
        self.pkce_verifier = Some(flow.pkce_verifier);
        self.oauth_state = Some(flow.oauth_state);
        self.pending_auth_code = None;
        self.token_endpoint = Some(flow.token_endpoint);
        self.granted_scopes = flow.granted_scopes;
        self.last_auth_url = Some(flow.authorization_url);
        self.last_note = flow.note;
        self.status()
    }

    #[allow(dead_code)]
    pub fn set_pending_auth_code(&mut self, code: String) {
        self.pending_auth_code = Some(code);
        self.last_note =
            "Autorización recibida de Belo. Finalizando sesión segura en la app...".to_string();
    }

    pub fn take_pending_exchange_params(&mut self) -> Result<Option<PendingTokenExchange>, String> {
        let Some(auth_code) = self.pending_auth_code.take() else {
            return Ok(None);
        };
        let (http, token_endpoint, client_id, redirect_uri, verifier, _state) =
            self.pending_oauth_params()?;
        Ok(Some(PendingTokenExchange {
            http,
            token_endpoint,
            client_id,
            redirect_uri,
            verifier,
            auth_code,
        }))
    }

    pub fn set_authenticated(
        &mut self,
        access_token: String,
        refresh_token: Option<String>,
    ) -> OAuthStatus {
        self.pending_auth_code = None;
        self.access_token = Some(access_token);
        if refresh_token.is_some() {
            self.refresh_token = refresh_token;
        }
        self.last_note =
            "Cuenta de Belo conectada por OAuth 2.1. Ya puedes consultar y cotizar contra Belo MCP."
                .to_string();
        self.status()
    }

    pub fn set_oauth_note(&mut self, note: String) {
        self.last_note = note;
    }

    pub fn pending_oauth_params(
        &self,
    ) -> Result<(reqwest::Client, String, String, String, String, String), String> {
        let token_ep = self
            .token_endpoint
            .clone()
            .ok_or_else(|| "Primero inicia la conexión OAuth con Belo.".to_string())?;
        let verifier = self
            .pkce_verifier
            .clone()
            .ok_or_else(|| "Falta el verificador PKCE de la sesión OAuth.".to_string())?;
        let state = self
            .oauth_state
            .clone()
            .ok_or_else(|| "Falta el state de seguridad OAuth.".to_string())?;
        let cid = self
            .client_id
            .clone()
            .ok_or_else(|| "Falta el client_id OAuth registrado en Belo.".to_string())?;
        let redirect_uri = self
            .registered_redirect_uri
            .clone()
            .unwrap_or_else(|| BELO_REDIRECT_URI.to_string());
        Ok((
            self.http.clone(),
            token_ep,
            cid,
            redirect_uri,
            verifier,
            state,
        ))
    }

    /// Binds an RFC 8252 loopback HTTP listener on `127.0.0.1` for OAuth callbacks (desktop & Android).
    pub async fn bind_loopback_listener() -> Result<(TcpListener, String), String> {
        let listener = match TcpListener::bind("127.0.0.1:43821").await {
            Ok(l) => l,
            Err(_) => TcpListener::bind("127.0.0.1:0")
                .await
                .map_err(|e| format!("No se pudo abrir el puerto OAuth local: {}", e))?,
        };
        let port = listener
            .local_addr()
            .map_err(|e| format!("No se pudo leer el puerto OAuth local: {}", e))?
            .port();
        Ok((listener, format!("http://127.0.0.1:{}/oauth/callback", port)))
    }

    /// Runs OAuth 2.1 Protected Resource + Bifrost Discovery + DCR + PKCE generation without holding any Mutex lock.
    pub async fn discover_and_prepare_oauth(
        http: reqwest::Client,
        existing_client_id: Option<String>,
        existing_redirect_uri: Option<String>,
        redirect_uri: String,
        allow_operate: bool,
    ) -> Result<PreparedOAuthFlow, String> {
        let mut verifier_bytes = [0u8; 32];
        let mut state_bytes = [0u8; 24];
        rand::thread_rng().fill_bytes(&mut verifier_bytes);
        rand::thread_rng().fill_bytes(&mut state_bytes);
        let verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);
        let oauth_state = URL_SAFE_NO_PAD.encode(state_bytes);
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));

        let read_scopes =
            "offline_access account:read contacts:read deposits:read transactions:read vaults:read pix:read transfers:read";
        let scope = if allow_operate {
            format!(
                "{} swaps:execute transfers:initiate pix:write vaults:write",
                read_scopes
            )
        } else {
            read_scopes.to_string()
        };
        let granted_scopes: Vec<String> = scope.split_whitespace().map(str::to_string).collect();

        let mut registered_client_id = if existing_redirect_uri.as_deref() == Some(redirect_uri.as_str()) {
            existing_client_id
        } else {
            None
        };

        // Step 1: Discover Authorization Server from Belo's Protected Resource metadata
        let mut auth_server_base = BELO_BIFROST_FALLBACK.to_string();
        let prm_url = "https://b2b.belo.app/.well-known/oauth-protected-resource";
        if let Ok(prm_resp) = http.get(prm_url).send().await {
            if prm_resp.status().is_success() {
                if let Ok(prm) = prm_resp.json::<ProtectedResourceMetadata>().await {
                    if let Some(first) = prm.authorization_servers.and_then(|v| v.into_iter().next())
                    {
                        if validate_belo_url(&first).is_ok() {
                            auth_server_base = first.trim_end_matches('/').to_string();
                        }
                    }
                }
            }
        }

        // Step 2: Fetch OAuth Authorization Server metadata from Bifrost
        let well_known_url = format!("{}/.well-known/oauth-authorization-server", auth_server_base);
        let meta_resp = http
            .get(&well_known_url)
            .send()
            .await
            .map_err(|e| format!("No se pudo contactar a Belo OAuth ({}): {}", auth_server_base, e))?;

        if meta_resp.status() == StatusCode::TOO_MANY_REQUESTS {
            return Err(
                "Belo respondió 429 (muchos intentos en la misma red). Espera 60 segundos o usa Modo Demo."
                    .to_string(),
            );
        }
        if !meta_resp.status().is_success() {
            return Err(format!(
                "Belo OAuth respondió HTTP {} al descubrir configuración.",
                meta_resp.status()
            ));
        }
        let meta: OAuthMetadata = meta_resp
            .json()
            .await
            .map_err(|e| format!("Metadatos OAuth de Belo inválidos: {}", e))?;

        // Step 3: Register OAuth public client dynamically (DCR) for this exact loopback redirect URI
        if registered_client_id.is_none() {
            let reg_ep = meta
                .registration_endpoint
                .unwrap_or_else(|| format!("{}/oauth/register", auth_server_base));
            validate_belo_url(&reg_ep)?;

            let req_body = DcrRequest {
                client_name: BELO_CLIENT_NAME,
                redirect_uris: vec![redirect_uri.as_str()],
                grant_types: vec!["authorization_code", "refresh_token"],
                response_types: vec!["code"],
                token_endpoint_auth_method: "none",
            };
            let reg_resp = http
                .post(&reg_ep)
                .json(&req_body)
                .send()
                .await
                .map_err(|e| format!("Error registrando la app en Belo OAuth: {}", e))?;

            if reg_resp.status() == StatusCode::TOO_MANY_REQUESTS {
                return Err(
                    "Belo respondió 429 en el registro OAuth. Espera 60 segundos o usa Modo Demo."
                        .to_string(),
                );
            }
            if !reg_resp.status().is_success() {
                let status = reg_resp.status();
                let body = reg_resp.text().await.unwrap_or_default();
                let detail = serde_json::from_str::<OAuthErrorPayload>(&body)
                    .ok()
                    .and_then(|p| p.error_description.or(p.error))
                    .unwrap_or_else(|| sanitize_error_snippet(&body, 160));
                if detail.is_empty() {
                    return Err(format!("Belo rechazó el registro OAuth (HTTP {}).", status));
                }
                return Err(format!(
                    "Belo rechazó el registro OAuth (HTTP {}): {}",
                    status, detail
                ));
            }

            let dcr: DcrResponse = reg_resp
                .json()
                .await
                .map_err(|e| format!("Respuesta de registro OAuth inválida: {}", e))?;
            if dcr.client_id.trim().is_empty() {
                return Err("Belo no devolvió un client_id válido en el registro OAuth.".to_string());
            }
            registered_client_id = Some(dcr.client_id);
        }

        let client_id = registered_client_id
            .clone()
            .ok_or_else(|| "No se pudo obtener un client_id válido de Belo OAuth.".to_string())?;

        let mut auth_url = validate_belo_url(&meta.authorization_endpoint)?;
        auth_url
            .query_pairs_mut()
            .append_pair("response_type", "code")
            .append_pair("client_id", &client_id)
            .append_pair("redirect_uri", &redirect_uri)
            .append_pair("code_challenge", &challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("state", &oauth_state)
            .append_pair("resource", BELO_RESOURCE_URL)
            .append_pair("scope", &scope);

        let token_endpoint = if validate_belo_url(&meta.token_endpoint).is_ok() {
            meta.token_endpoint
        } else {
            format!("{}/oauth/token", auth_server_base)
        };

        Ok(PreparedOAuthFlow {
            client_id: Some(client_id),
            redirect_uri,
            pkce_verifier: verifier,
            oauth_state,
            token_endpoint,
            authorization_url: auth_url.to_string(),
            granted_scopes,
            note: "Registro dinámico OAuth 2.1 listo en bifrost.belo.app (callback local 127.0.0.1). Toca «Abrir login Belo» y acepta los permisos en tu navegador."
                .to_string(),
        })
    }

    /// Exchanges a validated OAuth authorization code for Belo access and refresh tokens.
    pub async fn exchange_authorization_code(
        http: reqwest::Client,
        token_endpoint: &str,
        client_id: &str,
        redirect_uri: &str,
        verifier: &str,
        auth_code: &str,
    ) -> Result<(String, Option<String>), String> {
        validate_belo_url(token_endpoint)?;

        let delays_ms = [0u64, 600, 1400];
        let mut last_transport_err: Option<reqwest::Error> = None;
        let mut resp_opt = None;

        for (idx, delay) in delays_ms.iter().enumerate() {
            if *delay > 0 {
                tokio::time::sleep(std::time::Duration::from_millis(*delay)).await;
            }
            match http
                .post(token_endpoint)
                .form(&[
                    ("grant_type", "authorization_code"),
                    ("code", auth_code),
                    ("redirect_uri", redirect_uri),
                    ("client_id", client_id),
                    ("code_verifier", verifier),
                    ("resource", BELO_RESOURCE_URL),
                ])
                .send()
                .await
            {
                Ok(r) => {
                    resp_opt = Some(r);
                    break;
                }
                Err(e) => {
                    last_transport_err = Some(e);
                    if idx + 1 == delays_ms.len() {
                        break;
                    }
                }
            }
        }

        let token_resp = match resp_opt {
            Some(r) => r,
            None => {
                let err_detail = last_transport_err
                    .as_ref()
                    .map(|e| format_error_chain(e))
                    .unwrap_or_else(|| "Error desconocido de red".to_string());
                return Err(format!(
                    "Error intercambiando token OAuth en Belo: {}",
                    err_detail
                ));
            }
        };

        if !token_resp.status().is_success() {
            let status = token_resp.status();
            let body = token_resp.text().await.unwrap_or_default();
            let snippet = sanitize_error_snippet(&body, 160);
            if snippet.is_empty() {
                return Err(format!("Belo rechazó el intercambio de token (HTTP {}).", status));
            }
            return Err(format!(
                "Belo rechazó el intercambio de token (HTTP {}): {}",
                status, snippet
            ));
        }

        let token_json: TokenResponse = token_resp
            .json()
            .await
            .map_err(|e| format!("Respuesta de token inválida: {}", e))?;
        Ok((token_json.access_token, token_json.refresh_token))
    }

    /// Captures the OAuth authorization code on Android loopback without making background HTTP requests,
    /// then redirects Chrome back to `belocopilot://oauth/done` so foreground token exchange can proceed.
    #[cfg(mobile)]
    pub async fn await_loopback_code(
        listener: TcpListener,
        expected_state: String,
    ) -> Result<String, String> {
        tokio::time::timeout(std::time::Duration::from_secs(300), async move {
            loop {
                let (mut socket, _) = listener
                    .accept()
                    .await
                    .map_err(|e| format!("Error recibiendo callback OAuth: {}", e))?;

                let mut buf = [0u8; 8192];
                let n = socket
                    .read(&mut buf)
                    .await
                    .map_err(|e| format!("Error leyendo respuesta del navegador: {}", e))?;
                if n == 0 {
                    continue;
                }

                let req_text = String::from_utf8_lossy(&buf[..n]);
                let first_line = req_text.lines().next().unwrap_or("");
                let req_path = first_line.split_whitespace().nth(1).unwrap_or("/");
                if !req_path.starts_with("/oauth/callback") {
                    let _ = socket
                        .write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
                        .await;
                    let _ = socket.shutdown().await;
                    continue;
                }

                let full_callback_url = format!("http://127.0.0.1{}", req_path);
                let code_res = parse_oauth_callback_url(&full_callback_url, &expected_state);

                let (html_status, html_body) = match &code_res {
                    Ok(_) => (
                        "200 OK",
                        "<!doctype html><html lang='es'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Autorización recibida</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0A10;color:#F8FAFC;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}.card{max-width:360px;background:#14121D;border:1px solid #2A2538;border-radius:16px;padding:28px 22px}h2{margin:0 0 10px;font-size:20px}p{margin:0 0 20px;color:#A1A1AA;font-size:14px;line-height:1.5}a.btn{display:inline-block;background:#8B5CF6;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:12px;font-size:14px}</style></head><body><div class='card'><h2>¡Autorización recibida!</h2><p>Volviendo a belo Copilot para completar la conexión segura...</p><a class='btn' href='belocopilot://oauth/done'>Volver a belo Copilot</a></div><script>setTimeout(function(){window.location.href='belocopilot://oauth/done';},120);</script></body></html>".to_string(),
                    ),
                    Err(err_msg) => (
                        "400 Bad Request",
                        format!(
                            "<!doctype html><html lang='es'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Error en acceso Belo</title><style>body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0A10;color:#F8FAFC;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}}.card{{max-width:380px;background:#14121D;border:1px solid #45232A;border-radius:16px;padding:28px 22px}}h2{{margin:0 0 10px;font-size:19px}}p{{margin:0;color:#CBD5E1;font-size:14px;line-height:1.5}}</style></head><body><div class='card'><h2>No se completó el acceso en Belo</h2><p>{}</p></div></body></html>",
                            escape_html(err_msg)
                        ),
                    ),
                };

                let http_resp = format!(
                    "HTTP/1.1 {}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    html_status,
                    html_body.len(),
                    html_body
                );
                let _ = socket.write_all(http_resp.as_bytes()).await;
                let _ = socket.shutdown().await;

                return code_res;
            }
        })
        .await
        .map_err(|_| "Tiempo de espera OAuth agotado (5 minutos).".to_string())?
    }

    /// Listens once on loopback `127.0.0.1` for desktop OAuth callbacks and exchanges the code.
    #[cfg(not(mobile))]
    pub async fn await_loopback_and_exchange(
        listener: TcpListener,
        http: reqwest::Client,
        token_endpoint: String,
        client_id: String,
        redirect_uri: String,
        verifier: String,
        expected_state: String,
    ) -> Result<(String, Option<String>), String> {
        tokio::time::timeout(std::time::Duration::from_secs(300), async move {
            loop {
                let (mut socket, _) = listener
                    .accept()
                    .await
                    .map_err(|e| format!("Error recibiendo callback OAuth: {}", e))?;

                let mut buf = [0u8; 8192];
                let n = socket
                    .read(&mut buf)
                    .await
                    .map_err(|e| format!("Error leyendo respuesta del navegador: {}", e))?;
                if n == 0 {
                    continue;
                }

                let req_text = String::from_utf8_lossy(&buf[..n]);
                let first_line = req_text.lines().next().unwrap_or("");
                let req_path = first_line.split_whitespace().nth(1).unwrap_or("/");
                if !req_path.starts_with("/oauth/callback") {
                    let _ = socket
                        .write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
                        .await;
                    let _ = socket.shutdown().await;
                    continue;
                }

                let full_callback_url = format!("http://127.0.0.1{}", req_path);
                let exchange_res = match parse_oauth_callback_url(&full_callback_url, &expected_state) {
                    Ok(auth_code) => {
                        Self::exchange_authorization_code(
                            http,
                            &token_endpoint,
                            &client_id,
                            &redirect_uri,
                            &verifier,
                            &auth_code,
                        )
                        .await
                    }
                    Err(err) => Err(err),
                };

                let success_body = "<!doctype html><html lang='es'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>belo Copilot conectado</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0A10;color:#F8FAFC;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}.card{max-width:420px;background:#14121D;border:1px solid #2A2538;border-radius:16px;padding:28px 22px}h2{margin:0 0 10px;font-size:20px}p{margin:0;color:#A1A1AA;font-size:14px;line-height:1.5}</style></head><body><div class='card'><h2>¡Cuenta de Belo conectada!</h2><p>Ya puedes cerrar esta pestaña y volver a belo Copilot.</p></div></body></html>".to_string();

                let (html_status, html_body) = match &exchange_res {
                    Ok(_) => ("200 OK", success_body),
                    Err(err_msg) => (
                        "400 Bad Request",
                        format!(
                            "<!doctype html><html lang='es'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Error en acceso Belo</title><style>body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0A10;color:#F8FAFC;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}}.card{{max-width:380px;background:#14121D;border:1px solid #45232A;border-radius:16px;padding:28px 22px}}h2{{margin:0 0 10px;font-size:19px}}p{{margin:0;color:#CBD5E1;font-size:14px;line-height:1.5}}</style></head><body><div class='card'><h2>No se completó el acceso en Belo</h2><p>{}</p></div></body></html>",
                            escape_html(err_msg)
                        ),
                    ),
                };

                let http_resp = format!(
                    "HTTP/1.1 {}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    html_status,
                    html_body.len(),
                    html_body
                );
                let _ = socket.write_all(http_resp.as_bytes()).await;
                let _ = socket.shutdown().await;

                return exchange_res;
            }
        })
        .await
        .map_err(|_| "Tiempo de espera OAuth agotado (5 minutos).".to_string())?
    }

    async fn refresh_access_token(&mut self) -> Result<(), String> {
        let refresh = self.refresh_token.clone().ok_or_else(|| {
            "Tu sesión de Belo venció y no hay refresh_token. Conecta de nuevo.".to_string()
        })?;
        let token_endpoint = self
            .token_endpoint
            .clone()
            .unwrap_or_else(|| format!("{}/oauth/token", BELO_BIFROST_FALLBACK));
        validate_belo_url(&token_endpoint)?;
        let client_id = self
            .client_id
            .clone()
            .ok_or_else(|| "Falta client_id OAuth para renovar el acceso.".to_string())?;

        let delays_ms = [0u64, 600, 1400];
        let mut last_err: Option<reqwest::Error> = None;
        let mut resp_opt = None;

        for (idx, delay) in delays_ms.iter().enumerate() {
            if *delay > 0 {
                tokio::time::sleep(std::time::Duration::from_millis(*delay)).await;
            }
            match self
                .http
                .post(&token_endpoint)
                .form(&[
                    ("grant_type", "refresh_token"),
                    ("refresh_token", refresh.as_str()),
                    ("client_id", client_id.as_str()),
                    ("resource", BELO_RESOURCE_URL),
                ])
                .send()
                .await
            {
                Ok(r) => {
                    resp_opt = Some(r);
                    break;
                }
                Err(e) => {
                    last_err = Some(e);
                    if idx + 1 == delays_ms.len() {
                        break;
                    }
                }
            }
        }

        let resp = match resp_opt {
            Some(r) => r,
            None => {
                let detail = last_err
                    .as_ref()
                    .map(|e| format_error_chain(e))
                    .unwrap_or_else(|| "Error de red".to_string());
                return Err(format!("No se pudo renovar la sesión de Belo: {}", detail));
            }
        };

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!(
                "Belo rechazó la renovación de sesión (HTTP {}): {}",
                status,
                sanitize_error_snippet(&body, 140)
            ));
        }

        let parsed: TokenResponse = resp
            .json()
            .await
            .map_err(|e| format!("Respuesta inválida al renovar sesión Belo: {}", e))?;
        self.access_token = Some(parsed.access_token);
        if parsed.refresh_token.is_some() {
            self.refresh_token = parsed.refresh_token;
        }
        Ok(())
    }

    async fn post_mcp_raw(&mut self, payload: &serde_json::Value) -> Result<(u64, serde_json::Value), String> {
        let token = self.access_token.clone().ok_or_else(|| {
            "Conecta tu cuenta de Belo por OAuth primero para sincronizar tu cuenta real."
                .to_string()
        })?;

        let started = Instant::now();
        let mut backoff_ms = 600u64;

        for attempt in 0..3 {
            let mut req = self
                .http
                .post(&self.mcp_url)
                .bearer_auth(&token)
                .header("Accept", "application/json, text/event-stream")
                .header("Content-Type", "application/json");
            if let Some(sid) = self.mcp_session_id.as_deref() {
                req = req.header("Mcp-Session-Id", sid);
            }

            let resp = req
                .json(payload)
                .send()
                .await
                .map_err(|e| format!("Error de red con Belo MCP: {}", format_error_chain(&e)))?;

            if resp.status() == StatusCode::TOO_MANY_REQUESTS && attempt < 2 {
                tokio::time::sleep(std::time::Duration::from_millis(backoff_ms)).await;
                backoff_ms *= 2;
                continue;
            }

            if resp.status() == StatusCode::UNAUTHORIZED {
                return Err("HTTP_401_UNAUTHORIZED".to_string());
            }

            if let Some(new_sid) = resp
                .headers()
                .get("mcp-session-id")
                .and_then(|v| v.to_str().ok())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                self.mcp_session_id = Some(new_sid.to_string());
            }

            let status = resp.status();
            let content_type = resp
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("application/json")
                .to_string();
            let body = resp
                .text()
                .await
                .map_err(|e| format!("Error leyendo respuesta de Belo MCP: {}", e))?;
            let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);

            if !status.is_success() {
                let detail = sanitize_error_snippet(&body, 160);
                return Err(format!(
                    "Belo MCP respondió HTTP {}{}",
                    status,
                    if detail.is_empty() {
                        String::new()
                    } else {
                        format!(": {}", detail)
                    }
                ));
            }

            if body.trim().is_empty() {
                return Ok((latency_ms, serde_json::json!({})));
            }

            let val = parse_mcp_rpc_response(&content_type, &body)?;
            return Ok((latency_ms, val));
        }

        Err("Límite de pedidos (429) alcanzado en Belo MCP. Reintenta en un minuto.".to_string())
    }

    async fn post_mcp_with_refresh(
        &mut self,
        payload: &serde_json::Value,
    ) -> Result<(u64, serde_json::Value), String> {
        match self.post_mcp_raw(payload).await {
            Ok(res) => Ok(res),
            Err(err) if err == "HTTP_401_UNAUTHORIZED" => {
                if self.refresh_token.is_none() {
                    return Err("Tu sesión de Belo venció (HTTP 401). Conecta nuevamente.".to_string());
                }
                self.refresh_access_token().await?;
                self.mcp_session_id = None;
                self.post_mcp_raw(payload)
                    .await
                    .map_err(|e| {
                        if e == "HTTP_401_UNAUTHORIZED" {
                            "Belo rechazó el token tras renovarlo (HTTP 401). Conecta de nuevo.".to_string()
                        } else {
                            e
                        }
                    })
            }
            Err(err) => Err(err),
        }
    }

    /// Initializes Streamable HTTP session with Belo MCP, lists available read tools,
    /// and reads real account balances, vaults/yields and recent activity.
    pub async fn sync_account_snapshot(&mut self) -> Result<LiveAccountSyncOutput, String> {
        if self.access_token.is_none() {
            return Err("Conecta tu cuenta de Belo por OAuth primero.".to_string());
        }

        let mut traces = Vec::new();

        // 1. Initialize MCP Streamable HTTP session (idempotent; captures Mcp-Session-Id header)
        let init_payload = serde_json::json!({
            "jsonrpc": "2.0",
            "id": Uuid::new_v4().to_string(),
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-03-26",
                "capabilities": {},
                "clientInfo": {
                    "name": "belo-copilot",
                    "version": env!("CARGO_PKG_VERSION"),
                }
            }
        });
        let _ = self.post_mcp_with_refresh(&init_payload).await?;

        let initialized_notif = serde_json::json!({
            "jsonrpc": "2.0",
            "method": "notifications/initialized",
            "params": {}
        });
        let _ = self.post_mcp_raw(&initialized_notif).await;

        // 2. Discover available tools from Belo MCP
        let list_payload = serde_json::json!({
            "jsonrpc": "2.0",
            "id": Uuid::new_v4().to_string(),
            "method": "tools/list",
            "params": {}
        });
        let (list_latency, list_rpc) = self.post_mcp_with_refresh(&list_payload).await?;
        let tools_arr = list_rpc
            .get("result")
            .and_then(|r| r.get("tools"))
            .or_else(|| list_rpc.get("tools"))
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        let tool_names: Vec<String> = tools_arr
            .iter()
            .filter_map(|t| t.get("name").and_then(|v| v.as_str()).map(str::to_string))
            .collect();
        self.discovered_tools = tool_names.clone();

        traces.push(McpTraceEntry {
            id: format!("tr-live-{}", &Uuid::new_v4().to_string()[..8]),
            timestamp: Utc::now(),
            tool_name: "mcp_tools_list".to_string(),
            mode: ConnectionMode::BeloMcpLive,
            status: "200 OK".to_string(),
            latency_ms: list_latency,
            request_summary: "method=tools/list".to_string(),
            response_summary: if tool_names.is_empty() {
                "0 herramientas listadas".to_string()
            } else {
                format!("{} herramientas: {}", tool_names.len(), tool_names.join(", "))
            },
        });

        // 3. Call zero-arg read-only tools matching balances, vaults/yields, and activity
        let mut balances = BeloSimulatedStore::empty_live().balances;
        if let Some(bal_tool) = pick_read_tool(&tools_arr, &["balance", "saldo", "wallet", "account"]) {
            let call_payload = serde_json::json!({
                "jsonrpc": "2.0",
                "id": Uuid::new_v4().to_string(),
                "method": "tools/call",
                "params": {
                    "name": bal_tool,
                    "arguments": {}
                }
            });
            match self.post_mcp_with_refresh(&call_payload).await {
                Ok((lat, rpc)) => {
                    match extract_mcp_tool_payload(&rpc) {
                        Ok(payload) => {
                            balances = parse_live_balances(&payload);
                            let summary = balances
                                .iter()
                                .map(|b| format!("{} {}", b.currency.code(), b.amount.round_dp(2)))
                                .collect::<Vec<_>>()
                                .join(" | ");
                            traces.push(McpTraceEntry {
                                id: format!("tr-live-{}", &Uuid::new_v4().to_string()[..8]),
                                timestamp: Utc::now(),
                                tool_name: bal_tool,
                                mode: ConnectionMode::BeloMcpLive,
                                status: "200 OK".to_string(),
                                latency_ms: lat,
                                request_summary: "{}".to_string(),
                                response_summary: summary,
                            });
                        }
                        Err(err) => {
                            traces.push(McpTraceEntry {
                                id: format!("tr-live-{}", &Uuid::new_v4().to_string()[..8]),
                                timestamp: Utc::now(),
                                tool_name: bal_tool,
                                mode: ConnectionMode::BeloMcpLive,
                                status: "ERROR".to_string(),
                                latency_ms: lat,
                                request_summary: "{}".to_string(),
                                response_summary: err,
                            });
                        }
                    }
                }
                Err(err) => return Err(err),
            }
        }

        let mut piggy_banks = Vec::new();
        if let Some(vault_tool) = pick_read_tool(&tools_arr, &["vault", "piggy", "alcanc", "yield"]) {
            let call_payload = serde_json::json!({
                "jsonrpc": "2.0",
                "id": Uuid::new_v4().to_string(),
                "method": "tools/call",
                "params": {
                    "name": vault_tool,
                    "arguments": {}
                }
            });
            if let Ok((lat, rpc)) = self.post_mcp_with_refresh(&call_payload).await {
                if let Ok(payload) = extract_mcp_tool_payload(&rpc) {
                    piggy_banks = parse_live_vaults(&payload);
                    traces.push(McpTraceEntry {
                        id: format!("tr-live-{}", &Uuid::new_v4().to_string()[..8]),
                        timestamp: Utc::now(),
                        tool_name: vault_tool,
                        mode: ConnectionMode::BeloMcpLive,
                        status: "200 OK".to_string(),
                        latency_ms: lat,
                        request_summary: "{}".to_string(),
                        response_summary: format!("{} alcancías / rendimientos", piggy_banks.len()),
                    });
                }
            }
        }

        let mut audit_log = Vec::new();
        if let Some(act_tool) = pick_read_tool(&tools_arr, &["activity", "transaction", "movement", "history"]) {
            let call_payload = serde_json::json!({
                "jsonrpc": "2.0",
                "id": Uuid::new_v4().to_string(),
                "method": "tools/call",
                "params": {
                    "name": act_tool,
                    "arguments": {}
                }
            });
            if let Ok((lat, rpc)) = self.post_mcp_with_refresh(&call_payload).await {
                if let Ok(payload) = extract_mcp_tool_payload(&rpc) {
                    audit_log = parse_live_activity(&payload);
                    traces.push(McpTraceEntry {
                        id: format!("tr-live-{}", &Uuid::new_v4().to_string()[..8]),
                        timestamp: Utc::now(),
                        tool_name: act_tool,
                        mode: ConnectionMode::BeloMcpLive,
                        status: "200 OK".to_string(),
                        latency_ms: lat,
                        request_summary: "{}".to_string(),
                        response_summary: format!("{} movimientos reales", audit_log.len()),
                    });
                }
            }
        }

        if let Some(rate_tool) = pick_read_tool(&tools_arr, &["rate", "price", "fx", "ticker", "quote"]) {
            let call_payload = serde_json::json!({
                "jsonrpc": "2.0",
                "id": Uuid::new_v4().to_string(),
                "method": "tools/call",
                "params": {
                    "name": rate_tool,
                    "arguments": {}
                }
            });
            if let Ok((lat, rpc)) = self.post_mcp_with_refresh(&call_payload).await {
                if let Ok(payload) = extract_mcp_tool_payload(&rpc) {
                    let preview = sanitize_error_snippet(&payload.to_string(), 110);
                    traces.push(McpTraceEntry {
                        id: format!("tr-live-{}", &Uuid::new_v4().to_string()[..8]),
                        timestamp: Utc::now(),
                        tool_name: rate_tool,
                        mode: ConnectionMode::BeloMcpLive,
                        status: "200 OK".to_string(),
                        latency_ms: lat,
                        request_summary: "{}".to_string(),
                        response_summary: preview,
                    });
                }
            }
        }

        let synced_iso = Utc::now().to_rfc3339();
        let total_usd: Decimal = balances
            .iter()
            .fold(Decimal::ZERO, |acc, b| acc.checked_add(b.usd_equivalent).unwrap_or(acc));
        self.last_synced_at = Some(synced_iso);
        self.last_note = format!(
            "Cuenta real de Belo sincronizada (patrimonio USD {:.2} · {} herramientas MCP descubiertas).",
            total_usd.round_dp(2),
            self.discovered_tools.len()
        );

        Ok(LiveAccountSyncOutput {
            balances,
            piggy_banks,
            audit_log,
            traces,
        })
    }

    #[allow(dead_code)]
    pub async fn call_tool(
        &mut self,
        tool_name: &str,
        arguments: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        let payload = serde_json::json!({
            "jsonrpc": "2.0",
            "id": Uuid::new_v4().to_string(),
            "method": "tools/call",
            "params": {
                "name": tool_name,
                "arguments": arguments,
            }
        });
        let (_, val) = self.post_mcp_with_refresh(&payload).await?;
        Ok(val)
    }

    /// Queries Belo's public live FX/crypto rates (`https://api.belo.app/public/price`) — works with $0 funded.
    pub async fn fetch_live_market_rates(
        http: &reqwest::Client,
    ) -> Result<(LiveMarketRates, McpTraceEntry), String> {
        let valid_url = validate_belo_url(BELO_PUBLIC_PRICE_URL)?;
        let started = Instant::now();
        let resp = http
            .get(valid_url)
            .header(reqwest::header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|e| format!("No se pudo consultar cotizaciones en Belo: {}", e))?;
        let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        let status = resp.status();
        let body = resp
            .text()
            .await
            .map_err(|e| format!("Error leyendo cotizaciones de Belo: {}", e))?;

        if !status.is_success() {
            let detail = sanitize_error_snippet(&body, 140);
            return Err(format!(
                "Belo respondió HTTP {} al consultar cotizaciones{}",
                status,
                if detail.is_empty() {
                    String::new()
                } else {
                    format!(": {}", detail)
                }
            ));
        }

        let rates = parse_belo_public_prices(&body)?;
        let response_summary = rates
            .iter()
            .map(|r| format!("{} ask={}", r.pair_code, r.ask))
            .collect::<Vec<_>>()
            .join(" | ");

        let market = LiveMarketRates {
            fetched_at: Utc::now(),
            source_label: "Belo en vivo (api.belo.app)".to_string(),
            is_live: true,
            rates,
        };
        let trace = McpTraceEntry {
            id: format!("tr-fx-{}", &Uuid::new_v4().to_string()[..8]),
            timestamp: market.fetched_at,
            tool_name: "belo_live_fx_rates".to_string(),
            mode: ConnectionMode::BeloMcpLive,
            status: "200 OK".to_string(),
            latency_ms,
            request_summary: "GET api.belo.app/public/price".to_string(),
            response_summary,
        };

        Ok((market, trace))
    }
}

/// Parses curated Belo live FX/crypto pairs from `api.belo.app/public/price` using exact `Decimal` math.
pub fn parse_belo_public_prices(raw_json: &str) -> Result<Vec<MarketRateItem>, String> {
    let parsed: serde_json::Value = serde_json::from_str(raw_json.trim())
        .map_err(|_| "Respuesta de cotizaciones de Belo no es JSON válido.".to_string())?;
    let items = parsed
        .as_array()
        .ok_or_else(|| "Formato inesperado en cotizaciones de Belo.".to_string())?;

    let mut by_pair: HashMap<String, (Decimal, Decimal, Decimal)> = HashMap::new();
    for item in items {
        let Some(obj) = item.as_object() else { continue };
        let Some(pair) = obj
            .get("pairCode")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_uppercase())
        else {
            continue;
        };
        let Some(bid) = obj.get("bid").and_then(parse_decimal_value) else {
            continue;
        };
        let Some(ask) = obj.get("ask").and_then(parse_decimal_value) else {
            continue;
        };
        if bid <= Decimal::ZERO || ask <= Decimal::ZERO {
            continue;
        }
        let spread = obj
            .get("spread")
            .and_then(parse_decimal_value)
            .unwrap_or(Decimal::ZERO)
            .max(Decimal::ZERO)
            .round_dp(2);
        by_pair.insert(pair, (bid.round_dp(2), ask.round_dp(2), spread));
    }

    let specs: &[(&[&str], &str, &str)] = &[
        (&["USDC/ARS", "USDT/ARS"], "Dólar digital", "ARS"),
        (&["BRL/ARS"], "Real Pix", "ARS"),
        (&["BTC/USDC", "BTC/USDT"], "Bitcoin", "USD"),
        (&["ETH/USDC", "ETH/USDT"], "Ethereum", "USD"),
    ];

    let mut out = Vec::new();
    for (candidates, label, quote_currency) in specs {
        if let Some((pair_code, (bid, ask, spread_percent))) = candidates
            .iter()
            .find_map(|p| by_pair.get(*p).map(|vals| (*p, *vals)))
        {
            out.push(MarketRateItem {
                pair_code: pair_code.to_string(),
                label: (*label).to_string(),
                quote_currency: (*quote_currency).to_string(),
                bid,
                ask,
                spread_percent,
            });
        }
    }

    if out.is_empty() {
        return Err("No se encontraron pares válidos en las cotizaciones de Belo.".to_string());
    }
    Ok(out)
}

/// Formats Belo market rates cleanly in natural Spanish for chat and BuildSol TTS voice output.
pub fn format_market_rates_spanish(market: &LiveMarketRates) -> String {
    if market.rates.is_empty() {
        return "Todavía no tengo cotizaciones cargadas. Toca Actualizar para consultar Belo en vivo."
            .to_string();
    }
    let parts: Vec<String> = market
        .rates
        .iter()
        .map(|r| {
            let spoken_name = match r.label.as_str() {
                "Dólar digital" => "dólar digital",
                "Real Pix" => "real Pix",
                other => other,
            };
            if r.quote_currency == "ARS" {
                format!(
                    "{} a {} pesos compra y {} pesos venta",
                    spoken_name,
                    r.ask.round_dp(0),
                    r.bid.round_dp(0)
                )
            } else {
                format!("{} a {} dólares", spoken_name, r.ask.round_dp(0))
            }
        })
        .collect();
    let prefix = if market.is_live {
        "Cotización real de Belo en vivo"
    } else {
        "Cotización de referencia en Modo Demo"
    };
    format!("{}: {}.", prefix, parts.join("; "))
}

/// Parses an MCP Streamable HTTP body supporting both `application/json` and SSE (`text/event-stream`).
pub fn parse_mcp_rpc_response(content_type: &str, body: &str) -> Result<serde_json::Value, String> {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return Err("Respuesta vacía de Belo MCP.".to_string());
    }

    let is_sse = content_type.to_lowercase().contains("text/event-stream")
        || trimmed.starts_with("event:")
        || trimmed.starts_with("data:");

    let rpc = if !is_sse {
        serde_json::from_str::<serde_json::Value>(trimmed)
            .map_err(|e| format!("Respuesta JSON inválida de Belo MCP: {}", e))?
    } else {
        let mut last_json: Option<serde_json::Value> = None;
        let mut event_lines: Vec<&str> = Vec::new();
        for line in trimmed.lines().chain(std::iter::once("")) {
            let l = line.trim_end_matches('\r');
            if l.is_empty() {
                if !event_lines.is_empty() {
                    let joined = event_lines.join("\n");
                    if joined != "[DONE]" {
                        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&joined) {
                            last_json = Some(parsed);
                        }
                    }
                    event_lines.clear();
                }
            } else if let Some(rest) = l.strip_prefix("data:") {
                event_lines.push(rest.trim_start());
            }
        }
        last_json.ok_or_else(|| "Stream SSE vacío o sin carga JSON desde Belo MCP.".to_string())?
    };

    if let Some(err_obj) = rpc.get("error").filter(|v| !v.is_null()) {
        let msg = err_obj
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("Error desconocido de Belo MCP");
        return Err(format!("Belo MCP devolvió error: {}", sanitize_error_snippet(msg, 180)));
    }

    Ok(rpc)
}

fn extract_mcp_tool_payload(rpc_result: &serde_json::Value) -> Result<serde_json::Value, String> {
    let res = rpc_result.get("result").unwrap_or(rpc_result);
    if res.get("isError").and_then(|v| v.as_bool()) == Some(true) {
        let err_msg = res
            .get("content")
            .and_then(|c| c.as_array())
            .and_then(|arr| {
                arr.iter()
                    .find_map(|item| item.get("text").and_then(|t| t.as_str()))
            })
            .unwrap_or("La herramienta de Belo MCP reportó un error.");
        return Err(sanitize_error_snippet(err_msg, 180));
    }

    if let Some(sc) = res.get("structuredContent").filter(|v| !v.is_null()) {
        return Ok(sc.clone());
    }

    if let Some(items) = res.get("content").and_then(|c| c.as_array()) {
        for item in items {
            if let Some(txt) = item.get("text").and_then(|t| t.as_str()) {
                let t_trimmed = txt.trim();
                if t_trimmed.starts_with('{') || t_trimmed.starts_with('[') {
                    if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(t_trimmed) {
                        return Ok(parsed);
                    }
                }
            }
        }
        let plain = items
            .iter()
            .filter_map(|i| i.get("text").and_then(|t| t.as_str()))
            .collect::<Vec<_>>()
            .join(" ");
        if !plain.trim().is_empty() {
            return Ok(serde_json::json!({ "rawText": plain.trim() }));
        }
    }

    Ok(res.clone())
}

fn pick_read_tool(tools: &[serde_json::Value], keywords: &[&str]) -> Option<String> {
    let write_words = [
        "create", "execute", "initiate", "send", "transfer", "swap", "withdraw", "freeze",
        "approve", "write", "update", "delete", "pay", "deposit",
    ];
    for tool in tools {
        let Some(name) = tool.get("name").and_then(|v| v.as_str()) else {
            continue;
        };
        let lower = name.to_lowercase();
        if write_words.iter().any(|w| lower.contains(w)) {
            continue;
        }
        if !keywords.iter().any(|k| lower.contains(k)) {
            continue;
        }
        let has_required = tool
            .get("inputSchema")
            .and_then(|s| s.get("required"))
            .and_then(|r| r.as_array())
            .map(|arr| !arr.is_empty())
            .unwrap_or(false);
        if !has_required {
            return Some(name.to_string());
        }
    }
    None
}

fn parse_decimal_value(v: &serde_json::Value) -> Option<Decimal> {
    match v {
        serde_json::Value::String(s) => s.trim().replace(',', ".").parse::<Decimal>().ok(),
        serde_json::Value::Number(n) => n.to_string().parse::<Decimal>().ok(),
        _ => None,
    }
}

fn collect_balance_entries(val: &serde_json::Value, out: &mut HashMap<Currency, Decimal>, depth: usize) {
    if depth > 6 {
        return;
    }
    match val {
        serde_json::Value::Array(arr) => {
            for item in arr {
                collect_balance_entries(item, out, depth + 1);
            }
        }
        serde_json::Value::Object(map) => {
            let cur = ["currency", "asset", "code", "currencyCode", "symbol"]
                .iter()
                .find_map(|k| map.get(*k).and_then(|v| v.as_str()))
                .and_then(Currency::from_str_loose);
            let amt = ["available", "balance", "amount", "free", "total", "quantity", "value"]
                .iter()
                .find_map(|k| map.get(*k).and_then(parse_decimal_value));

            if let (Some(c), Some(a)) = (cur, amt) {
                let rounded = a.max(Decimal::ZERO).round_dp(2);
                let prev = out.get(&c).copied().unwrap_or(Decimal::ZERO);
                out.insert(c, prev.checked_add(rounded).unwrap_or(prev));
                return;
            }

            for (k, v) in map {
                if let Some(direct_cur) = Currency::from_str_loose(k) {
                    if let Some(a) = parse_decimal_value(v) {
                        let rounded = a.max(Decimal::ZERO).round_dp(2);
                        let prev = out.get(&direct_cur).copied().unwrap_or(Decimal::ZERO);
                        out.insert(direct_cur, prev.checked_add(rounded).unwrap_or(prev));
                        continue;
                    }
                }
                collect_balance_entries(v, out, depth + 1);
            }
        }
        _ => {}
    }
}

/// Parses Belo live balance JSON shapes (array, map, nested) while keeping ARS/USDC/BRL `0.00` baselines.
pub fn parse_live_balances(payload: &serde_json::Value) -> Vec<AccountBalance> {
    let mut totals: HashMap<Currency, Decimal> = HashMap::new();
    collect_balance_entries(payload, &mut totals, 0);

    let mut out = Vec::new();
    for cur in [Currency::Ars, Currency::Usdc, Currency::Brl] {
        let amt = totals.get(&cur).copied().unwrap_or(Decimal::ZERO).round_dp(2);
        let helper = match cur {
            Currency::Ars => "Saldo real sincronizado desde Belo",
            Currency::Usdc => "Saldo real en dólares digitales",
            Currency::Brl => "Saldo real disponible para Pix",
            _ => "Saldo real Belo",
        };
        out.push(AccountBalance {
            currency: cur,
            simple_label: cur.simple_name().to_string(),
            helper_text: helper.to_string(),
            amount: amt,
            usd_equivalent: cur.to_usd(amt),
        });
    }

    for extra_cur in [Currency::Usdt, Currency::Btc, Currency::Eth] {
        if let Some(&amt) = totals.get(&extra_cur) {
            if amt > Decimal::ZERO {
                out.push(AccountBalance {
                    currency: extra_cur,
                    simple_label: extra_cur.simple_name().to_string(),
                    helper_text: "Saldo real sincronizado desde Belo".to_string(),
                    amount: amt.round_dp(2),
                    usd_equivalent: extra_cur.to_usd(amt),
                });
            }
        }
    }

    out
}

fn find_first_array(val: &serde_json::Value, keys: &[&str], depth: usize) -> Option<Vec<serde_json::Value>> {
    if depth > 4 {
        return None;
    }
    match val {
        serde_json::Value::Array(arr) => Some(arr.clone()),
        serde_json::Value::Object(map) => {
            for k in keys {
                if let Some(serde_json::Value::Array(arr)) = map.get(*k) {
                    return Some(arr.clone());
                }
            }
            for nested_key in ["data", "result", "items"] {
                if let Some(nested) = map.get(nested_key) {
                    if let Some(found) = find_first_array(nested, keys, depth + 1) {
                        return Some(found);
                    }
                }
            }
            None
        }
        _ => None,
    }
}

/// Parses real vaults/yields from Belo MCP into `PiggyBank` items (empty when user has none).
pub fn parse_live_vaults(payload: &serde_json::Value) -> Vec<PiggyBank> {
    let Some(items) = find_first_array(payload, &["vaults", "piggyBanks", "yields", "items", "data"], 0) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (idx, item) in items.iter().enumerate() {
        let Some(obj) = item.as_object() else { continue };
        let id = obj
            .get("id")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| format!("vault-{}", idx + 1));
        let name = obj
            .get("name")
            .or_else(|| obj.get("label"))
            .or_else(|| obj.get("title"))
            .and_then(|v| v.as_str())
            .unwrap_or("Alcancía Belo")
            .to_string();
        let currency = ["currency", "asset", "currencyCode"]
            .iter()
            .find_map(|k| obj.get(*k).and_then(|v| v.as_str()))
            .and_then(Currency::from_str_loose)
            .unwrap_or(Currency::Usdc);
        let balance = ["balance", "amount", "total", "available"]
            .iter()
            .find_map(|k| obj.get(*k).and_then(parse_decimal_value))
            .unwrap_or(Decimal::ZERO)
            .max(Decimal::ZERO)
            .round_dp(2);
        let goal = obj
            .get("goal")
            .or_else(|| obj.get("target"))
            .and_then(parse_decimal_value)
            .filter(|g| *g > Decimal::ZERO)
            .unwrap_or_else(|| balance.max(dec!(100.00)))
            .round_dp(2);
        let apr = ["apr", "apy", "annualYieldPercent", "yield"]
            .iter()
            .find_map(|k| obj.get(*k).and_then(parse_decimal_value))
            .unwrap_or(dec!(0.0))
            .round_dp(2);
        let description = obj
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("Reserva real sincronizada desde tu cuenta Belo.")
            .to_string();

        out.push(PiggyBank {
            id,
            name,
            currency,
            balance,
            goal,
            annual_yield_percent: apr,
            description,
        });
    }
    out
}

/// Parses recent real transactions/activity from Belo MCP (empty when account has 0 movements).
pub fn parse_live_activity(payload: &serde_json::Value) -> Vec<AuditEntry> {
    let Some(items) = find_first_array(payload, &["transactions", "activity", "movements", "items", "data"], 0) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (idx, item) in items.iter().take(20).enumerate() {
        let Some(obj) = item.as_object() else { continue };
        let id = obj
            .get("id")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| format!("live-tx-{}", idx + 1));
        let title = obj
            .get("title")
            .or_else(|| obj.get("description"))
            .or_else(|| obj.get("type"))
            .and_then(|v| v.as_str())
            .unwrap_or("Movimiento en Belo")
            .to_string();
        let currency_code = ["currency", "asset", "currencyCode"]
            .iter()
            .find_map(|k| obj.get(*k).and_then(|v| v.as_str()))
            .unwrap_or("USDC");
        let amount = ["amount", "value", "total"]
            .iter()
            .find_map(|k| obj.get(*k).and_then(parse_decimal_value))
            .unwrap_or(Decimal::ZERO)
            .round_dp(2);
        let ts = obj
            .get("createdAt")
            .or_else(|| obj.get("timestamp"))
            .and_then(|v| v.as_str())
            .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc))
            .unwrap_or_else(Utc::now);

        out.push(AuditEntry {
            id: id.clone(),
            idempotency_key: format!("belo-live-{}", id),
            timestamp: ts,
            action_title: title.clone(),
            status: ProposalStatus::Executed,
            amount_display: format!("{} {}", amount, currency_code),
            fee_display: "Sincronizado de Belo".to_string(),
            plain_explanation: format!("Movimiento real registrado en tu cuenta Belo ({}).", title),
            rule_summary: "Cuenta real Belo MCP".to_string(),
            approval_method: "Registro oficial de Belo".to_string(),
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn live_client_debug_redacts_secrets() {
        let client = BeloMcpLiveClient {
            access_token: Some("super-secret-bearer-token-999".to_string()),
            refresh_token: Some("super-secret-refresh-token-777".to_string()),
            pkce_verifier: Some("secret-pkce-verifier-xyz".to_string()),
            oauth_state: Some("secret-oauth-state-abc".to_string()),
            ..Default::default()
        };
        let formatted = format!("{:?}", client);
        assert!(!formatted.contains("super-secret-bearer-token-999"));
        assert!(!formatted.contains("super-secret-refresh-token-777"));
        assert!(!formatted.contains("secret-pkce-verifier-xyz"));
        assert!(!formatted.contains("secret-oauth-state-abc"));
        assert!(formatted.contains("[REDACTED]"));
    }

    #[test]
    fn validate_belo_url_enforces_https_and_domain_allowlist() {
        assert!(validate_belo_url("https://app.belo.app/approve/q-123").is_ok());
        assert!(validate_belo_url("https://bifrost.belo.app/oauth/authorize").is_ok());
        assert!(validate_belo_url("https://b2b.belo.app/mcp").is_ok());
        assert!(validate_belo_url("http://app.belo.app/approve/q-123").is_err());
        assert!(validate_belo_url("https://evil.com/phish").is_err());
        assert!(validate_belo_url("https://belo.app.evil.com/oauth").is_err());
        assert!(validate_belo_url("https://belo.app@evil.com/oauth").is_err());
        assert!(validate_belo_url("javascript:alert(1)").is_err());
    }

    #[test]
    fn parse_oauth_callback_supports_mobile_deep_link_and_desktop_loopback() {
        let code_mobile = parse_oauth_callback_url(
            "belocopilot://oauth/callback?code=auth_mobile_123&state=csrf_xyz",
            "csrf_xyz",
        )
        .expect("mobile deep link callback should parse");
        assert_eq!(code_mobile, "auth_mobile_123");

        let code_desktop = parse_oauth_callback_url(
            "http://127.0.0.1:43821/oauth/callback?code=auth_win_456&state=csrf_xyz",
            "csrf_xyz",
        )
        .expect("desktop loopback callback should parse");
        assert_eq!(code_desktop, "auth_win_456");
    }

    #[test]
    fn parse_oauth_callback_rejects_mismatched_csrf_state_and_oauth_errors() {
        assert!(parse_oauth_callback_url(
            "belocopilot://oauth/callback?code=abc&state=wrong_state",
            "expected_state",
        )
        .is_err());
        assert!(parse_oauth_callback_url(
            "belocopilot://oauth/callback?error=access_denied&state=expected_state",
            "expected_state",
        )
        .is_err());
        assert!(parse_oauth_callback_url(
            "belocopilot://oauth/callback?state=expected_state",
            "expected_state",
        )
        .is_err());
    }

    #[test]
    fn bind_loopback_listener_returns_rfc8252_http_loopback_uri() {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime should start");
        let (listener, uri) = rt
            .block_on(BeloMcpLiveClient::bind_loopback_listener())
            .expect("loopback listener should bind");
        assert!(uri.starts_with("http://127.0.0.1:"));
        assert!(uri.ends_with("/oauth/callback"));
        drop(listener);
    }

    #[test]
    fn oauth_pending_auth_code_is_redacted_in_debug_and_sets_pending_flag() {
        let mut client = BeloMcpLiveClient::default();
        assert!(!client.status().pending_exchange);
        client.set_pending_auth_code("secret_auth_code_xyz".to_string());
        assert!(client.status().pending_exchange);
        let dbg = format!("{:?}", client);
        assert!(!dbg.contains("secret_auth_code_xyz"));
        assert!(dbg.contains("[REDACTED]"));
    }

    #[test]
    fn parse_mcp_sse_and_balance_payloads_handle_zero_and_real_accounts() {
        let sse = "event: message\ndata: {\"jsonrpc\":\"2.0\",\"id\":\"1\",\"result\":{\"content\":[{\"type\":\"text\",\"text\":\"{\\\"balances\\\":[]}\"}]}}\n\n";
        let rpc = parse_mcp_rpc_response("text/event-stream", sse).expect("SSE parses");
        let payload = extract_mcp_tool_payload(&rpc).expect("tool payload extracts");
        let zero_bals = parse_live_balances(&payload);
        assert_eq!(zero_bals.len(), 3);
        assert!(zero_bals.iter().all(|b| b.amount == dec!(0.00)));

        let real_json = serde_json::json!({
            "balances": [
                { "currency": "ARS", "available": "1500.50" },
                { "currency": "USDC", "available": 0 }
            ]
        });
        let real_bals = parse_live_balances(&real_json);
        let ars = real_bals.iter().find(|b| b.currency == Currency::Ars).unwrap();
        let usdc = real_bals.iter().find(|b| b.currency == Currency::Usdc).unwrap();
        assert_eq!(ars.amount, dec!(1500.50));
        assert_eq!(usdc.amount, dec!(0.00));
    }

    #[test]
    fn persisted_session_roundtrip_and_redaction() {
        let temp_dir = std::env::temp_dir().join(format!("belo_sess_test_{}", Uuid::new_v4()));
        let mut client = BeloMcpLiveClient::default();
        client.set_authenticated(
            "secret_access_tok_123".to_string(),
            Some("secret_refresh_tok_456".to_string()),
        );
        let exported = client.export_session(ConnectionMode::BeloMcpLive);
        let dbg = format!("{:?}", exported);
        assert!(!dbg.contains("secret_access_tok_123"));
        assert!(!dbg.contains("secret_refresh_tok_456"));
        assert!(dbg.contains("[REDACTED]"));

        save_persisted_session(&temp_dir, &exported).expect("save session");
        let loaded = load_persisted_session(&temp_dir).expect("load session");
        assert_eq!(loaded.mode, ConnectionMode::BeloMcpLive);
        assert_eq!(loaded.access_token.as_deref(), Some("secret_access_tok_123"));
        assert_eq!(loaded.refresh_token.as_deref(), Some("secret_refresh_tok_456"));

        clear_persisted_session(&temp_dir);
        assert!(load_persisted_session(&temp_dir).is_none());
        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn parse_belo_public_prices_extracts_exact_decimal_rates() {
        let sample = r#"[
            {"ask":"1753.93946874","bid":"1728.68327969","pairCode":"USDC/ARS","spread":"1.4399"},
            {"ask":"321.51162790","bid":"306.19469026","pairCode":"BRL/ARS","spread":"4.7640"},
            {"ask":"60138.935","bid":"58948.0551","pairCode":"BTC/USDC","spread":"1.9802"},
            {"ask":"1669.8128","bid":"1636.7373","pairCode":"ETH/USDC","spread":"1.9807"}
        ]"#;
        let rates = parse_belo_public_prices(sample).expect("parses Belo public rates");
        assert_eq!(rates.len(), 4);
        assert_eq!(rates[0].pair_code, "USDC/ARS");
        assert_eq!(rates[0].ask, dec!(1753.94));
        assert_eq!(rates[0].bid, dec!(1728.68));
        assert_eq!(rates[1].pair_code, "BRL/ARS");
        assert_eq!(rates[2].pair_code, "BTC/USDC");
        assert_eq!(rates[3].pair_code, "ETH/USDC");

        let market = LiveMarketRates {
            fetched_at: Utc::now(),
            source_label: "Belo en vivo (api.belo.app)".to_string(),
            is_live: true,
            rates,
        };
        let spoken = format_market_rates_spanish(&market);
        assert!(spoken.contains("1754 pesos"));
        assert!(spoken.contains("322 pesos"));
        assert!(parse_belo_public_prices("[]").is_err());
    }
}
