use crate::domain::{
    AccountBalance, ActionIntent, ActionProposal, AuditEntry, BeloQuote, ConnectionMode, Contact,
    Currency, McpTraceEntry, OAuthStatus, OperationKind, PaymentRail, PiggyBank, ProposalStatus,
    RuleSet,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{Duration, Utc};
use rand::RngCore;
use reqwest::StatusCode;
use rust_decimal::Decimal;
use rust_decimal_macros::dec;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use uuid::Uuid;

pub const BELO_MCP_URL: &str = "https://b2b.belo.app/mcp";
pub const BELO_RESOURCE_URL: &str = "https://b2b.belo.app";
pub const BELO_BIFROST_FALLBACK: &str = "https://bifrost.belo.app";
pub const BELO_REDIRECT_URI: &str = "http://127.0.0.1:43821/oauth/callback";
pub const DEMO_OTP_CODE: &str = "482910";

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
                quote_id,
                target_amount.round_dp(2),
                intent.target_currency.code(),
                fee_percent
            ),
        );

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

/// Prepared OAuth PKCE metadata produced off-lock before committing to AppState.
pub struct PreparedOAuthFlow {
    pub client_id: Option<String>,
    pub pkce_verifier: String,
    pub oauth_state: String,
    pub token_endpoint: String,
    pub authorization_url: String,
    pub granted_scopes: Vec<String>,
    pub note: String,
}

/// Live client for Belo's official HTTP + OAuth MCP server (`https://b2b.belo.app/mcp`).
/// Access tokens, refresh tokens, state and PKCE verifiers never leave Rust and are redacted in Debug.
#[derive(Clone)]
pub struct BeloMcpLiveClient {
    http: reqwest::Client,
    mcp_url: String,
    client_id: Option<String>,
    access_token: Option<String>,
    refresh_token: Option<String>,
    pkce_verifier: Option<String>,
    oauth_state: Option<String>,
    token_endpoint: Option<String>,
    last_auth_url: Option<String>,
    granted_scopes: Vec<String>,
    last_note: String,
}

impl std::fmt::Debug for BeloMcpLiveClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("BeloMcpLiveClient")
            .field("mcp_url", &self.mcp_url)
            .field("client_id", &self.client_id)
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
            .field("token_endpoint", &self.token_endpoint)
            .field("last_auth_url", &self.last_auth_url)
            .field("granted_scopes", &self.granted_scopes)
            .field("last_note", &self.last_note)
            .finish()
    }
}

impl Default for BeloMcpLiveClient {
    fn default() -> Self {
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            http,
            mcp_url: BELO_MCP_URL.to_string(),
            client_id: None,
            access_token: None,
            refresh_token: None,
            pkce_verifier: None,
            oauth_state: None,
            token_endpoint: None,
            last_auth_url: None,
            granted_scopes: vec![
                "account:read".to_string(),
                "vaults:read".to_string(),
                "transactions:read".to_string(),
            ],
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

    pub fn status(&self) -> OAuthStatus {
        OAuthStatus {
            mcp_url: self.mcp_url.clone(),
            connected: self.access_token.is_some(),
            client_id_registered: self.client_id.is_some(),
            granted_scopes: self.granted_scopes.clone(),
            authorization_url: self.last_auth_url.clone(),
            note: self.last_note.clone(),
        }
    }

    pub fn apply_prepared_oauth(&mut self, flow: PreparedOAuthFlow) -> OAuthStatus {
        if let Some(cid) = flow.client_id {
            self.client_id = Some(cid);
        }
        self.pkce_verifier = Some(flow.pkce_verifier);
        self.oauth_state = Some(flow.oauth_state);
        self.token_endpoint = Some(flow.token_endpoint);
        self.granted_scopes = flow.granted_scopes;
        self.last_auth_url = Some(flow.authorization_url);
        self.last_note = flow.note;
        self.status()
    }

    pub fn set_authenticated(
        &mut self,
        access_token: String,
        refresh_token: Option<String>,
    ) -> OAuthStatus {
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

    /// Runs OAuth 2.1 Protected Resource + Bifrost Discovery + DCR + PKCE generation without holding any Mutex lock.
    pub async fn discover_and_prepare_oauth(
        http: reqwest::Client,
        existing_client_id: Option<String>,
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
            "account:read contacts:read deposits:read transactions:read vaults:read pix:read transfers:read";
        let scope = if allow_operate {
            format!(
                "{} swaps:execute transfers:initiate pix:write vaults:write",
                read_scopes
            )
        } else {
            read_scopes.to_string()
        };
        let granted_scopes: Vec<String> = scope.split_whitespace().map(str::to_string).collect();

        let mut registered_client_id = existing_client_id;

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
        match http.get(&well_known_url).send().await {
            Ok(resp) if resp.status().is_success() => {
                if let Ok(meta) = resp.json::<OAuthMetadata>().await {
                    if let Some(reg_ep) = meta.registration_endpoint {
                        if registered_client_id.is_none() && validate_belo_url(&reg_ep).is_ok() {
                            let req_body = DcrRequest {
                                client_name: "belo Copilot (Windows Tauri)",
                                redirect_uris: vec![BELO_REDIRECT_URI],
                                grant_types: vec!["authorization_code", "refresh_token"],
                                response_types: vec!["code"],
                                token_endpoint_auth_method: "none",
                            };
                            if let Ok(reg_resp) = http.post(&reg_ep).json(&req_body).send().await {
                                if reg_resp.status().is_success() {
                                    if let Ok(dcr) = reg_resp.json::<DcrResponse>().await {
                                        registered_client_id = Some(dcr.client_id);
                                    }
                                }
                            }
                        }
                    }

                    let client_id = registered_client_id
                        .clone()
                        .unwrap_or_else(|| "belo-copilot-local".to_string());
                    let mut auth_url = validate_belo_url(&meta.authorization_endpoint)?;
                    auth_url
                        .query_pairs_mut()
                        .append_pair("response_type", "code")
                        .append_pair("client_id", &client_id)
                        .append_pair("redirect_uri", BELO_REDIRECT_URI)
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

                    return Ok(PreparedOAuthFlow {
                        client_id: registered_client_id,
                        pkce_verifier: verifier,
                        oauth_state,
                        token_endpoint,
                        authorization_url: auth_url.to_string(),
                        granted_scopes,
                        note: "Registro dinámico OAuth 2.1 listo en bifrost.belo.app. Haz clic en «Abrir login Belo» y acepta los permisos en tu navegador."
                            .to_string(),
                    });
                }
            }
            Ok(resp) if resp.status() == StatusCode::TOO_MANY_REQUESTS => {
                return Ok(PreparedOAuthFlow {
                    client_id: registered_client_id,
                    pkce_verifier: verifier,
                    oauth_state,
                    token_endpoint: format!("{}/oauth/token", auth_server_base),
                    authorization_url: format!("{}/oauth/authorize", auth_server_base),
                    granted_scopes,
                    note: "Belo respondió 429 (muchos intentos en la misma red). Espera 60 segundos o usa Modo Demo."
                        .to_string(),
                });
            }
            _ => {}
        }

        let mut fallback = validate_belo_url(&format!("{}/oauth/authorize", auth_server_base))?;
        fallback
            .query_pairs_mut()
            .append_pair("response_type", "code")
            .append_pair("redirect_uri", BELO_REDIRECT_URI)
            .append_pair("code_challenge", &challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("state", &oauth_state)
            .append_pair("resource", BELO_RESOURCE_URL)
            .append_pair("scope", &scope);

        Ok(PreparedOAuthFlow {
            client_id: registered_client_id,
            pkce_verifier: verifier,
            oauth_state,
            token_endpoint: format!("{}/oauth/token", auth_server_base),
            authorization_url: fallback.to_string(),
            granted_scopes,
            note: "No se pudo completar el descubrimiento OAuth ahora (red sin acceso o servidor ocupado). Puedes operar sin bloqueos en Modo Demo."
                .to_string(),
        })
    }

    /// Listens once on loopback `127.0.0.1:43821` for the OAuth callback and exchanges the code for an access token.
    pub async fn await_loopback_and_exchange(
        http: reqwest::Client,
        token_endpoint: String,
        client_id: String,
        verifier: String,
        expected_state: String,
    ) -> Result<(String, Option<String>), String> {
        let listener = TcpListener::bind("127.0.0.1:43821")
            .await
            .map_err(|e| format!("Puerto OAuth local 43821 ocupado: {}", e))?;

        let accept_res =
            tokio::time::timeout(std::time::Duration::from_secs(300), listener.accept())
                .await
                .map_err(|_| "Tiempo de espera OAuth agotado (5 minutos).".to_string())?;
        let (mut socket, _) =
            accept_res.map_err(|e| format!("Error recibiendo callback OAuth: {}", e))?;

        let mut buf = [0u8; 8192];
        let n = socket
            .read(&mut buf)
            .await
            .map_err(|e| format!("Error leyendo respuesta del navegador: {}", e))?;
        let req_text = String::from_utf8_lossy(&buf[..n]);
        let first_line = req_text.lines().next().unwrap_or("");
        let req_path = first_line.split_whitespace().nth(1).unwrap_or("/");

        let parsed = url::Url::parse(&format!("http://127.0.0.1{}", req_path))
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

        let (html_status, html_body) = if let Some(err) = oauth_error {
            (
                "400 Bad Request",
                format!(
                    "<html><body style='font-family:sans-serif;padding:40px'><h2>No se completó el acceso en Belo</h2><p>Detalle: {}</p></body></html>",
                    err
                ),
            )
        } else if state.as_deref() != Some(expected_state.as_str()) {
            (
                "400 Bad Request",
                "<html><body style='font-family:sans-serif;padding:40px'><h2>Estado OAuth inválido</h2><p>Vuelve a iniciar la conexión desde belo Copilot.</p></body></html>".to_string(),
            )
        } else {
            (
                "200 OK",
                "<html><body style='font-family:sans-serif;padding:40px'><h2>¡Cuenta de Belo conectada!</h2><p>Ya puedes cerrar esta pestaña y volver a belo Copilot.</p></body></html>".to_string(),
            )
        };

        let http_resp = format!(
            "HTTP/1.1 {}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            html_status,
            html_body.len(),
            html_body
        );
        let _ = socket.write_all(http_resp.as_bytes()).await;
        let _ = socket.shutdown().await;

        if state.as_deref() != Some(expected_state.as_str()) {
            return Err("Validación de state CSRF fallida en callback OAuth.".to_string());
        }
        let auth_code = code.ok_or_else(|| "Belo no devolvió código de autorización.".to_string())?;

        validate_belo_url(&token_endpoint)?;
        let token_resp = http
            .post(&token_endpoint)
            .form(&[
                ("grant_type", "authorization_code"),
                ("code", auth_code.as_str()),
                ("redirect_uri", BELO_REDIRECT_URI),
                ("client_id", client_id.as_str()),
                ("code_verifier", verifier.as_str()),
                ("resource", BELO_RESOURCE_URL),
            ])
            .send()
            .await
            .map_err(|e| format!("Error intercambiando token OAuth en Belo: {}", e))?;

        if !token_resp.status().is_success() {
            return Err(format!(
                "Belo rechazó el intercambio de token (HTTP {}).",
                token_resp.status()
            ));
        }

        let token_json: TokenResponse = token_resp
            .json()
            .await
            .map_err(|e| format!("Respuesta de token inválida: {}", e))?;
        Ok((token_json.access_token, token_json.refresh_token))
    }

    #[allow(dead_code)]
    pub async fn call_tool(
        &self,
        tool_name: &str,
        arguments: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        let token = self.access_token.as_ref().ok_or_else(|| {
            "Conecta tu cuenta de Belo por OAuth primero para ejecutar herramientas reales."
                .to_string()
        })?;

        let payload = serde_json::json!({
            "jsonrpc": "2.0",
            "id": Uuid::new_v4().to_string(),
            "method": "tools/call",
            "params": {
                "name": tool_name,
                "arguments": arguments,
            }
        });

        let mut backoff_ms = 600u64;
        for attempt in 0..3 {
            let resp = self
                .http
                .post(&self.mcp_url)
                .bearer_auth(token)
                .json(&payload)
                .send()
                .await
                .map_err(|e| format!("Error de red con Belo MCP: {}", e))?;

            if resp.status() == StatusCode::TOO_MANY_REQUESTS && attempt < 2 {
                tokio::time::sleep(std::time::Duration::from_millis(backoff_ms)).await;
                backoff_ms *= 2;
                continue;
            }

            if !resp.status().is_success() {
                return Err(format!("Belo MCP respondió HTTP {}", resp.status()));
            }

            let val: serde_json::Value = resp
                .json()
                .await
                .map_err(|e| format!("Respuesta JSON inválida de Belo MCP: {}", e))?;
            return Ok(val);
        }

        Err("Límite de pedidos (429) alcanzado en Belo MCP. Reintenta en un minuto.".to_string())
    }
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
}
