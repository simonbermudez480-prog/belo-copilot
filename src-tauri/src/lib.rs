mod agent;
mod belo_mcp;
mod domain;
mod policy;

use crate::agent::{build_plain_spanish_explanation, parse_spanish_intent};
use crate::belo_mcp::{validate_belo_url, BeloMcpLiveClient, BeloSimulatedStore};
use crate::domain::{
    ActionIntent, ActionProposal, ConnectionMode, Currency, DashboardSnapshot, OAuthStatus,
    OperationKind, PaymentRail, PolicyVerdict, ProposalStatus, RuleSet, RuleUpdateRequest,
};
use crate::policy::evaluate_policy;
use chrono::Utc;
use rust_decimal::Decimal;
use rust_decimal_macros::dec;
use serde::Serialize;
use std::sync::Arc;
use tauri::State;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::Mutex;
use uuid::Uuid;

pub type SharedAppState = Arc<Mutex<AppState>>;

pub struct AppState {
    pub mode: ConnectionMode,
    pub rules: RuleSet,
    pub store: BeloSimulatedStore,
    pub live_mcp: BeloMcpLiveClient,
    pub active_proposal: Option<ActionProposal>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            mode: ConnectionMode::Simulated,
            rules: RuleSet::default(),
            store: BeloSimulatedStore::default(),
            live_mcp: BeloMcpLiveClient::default(),
            active_proposal: None,
        }
    }
}

impl AppState {
    pub fn snapshot(&self) -> DashboardSnapshot {
        DashboardSnapshot {
            mode: self.mode,
            total_usd_display: self.store.total_usd_display(),
            balances: self.store.balances.clone(),
            piggy_banks: self.store.piggy_banks.clone(),
            contacts: self.store.contacts.clone(),
            rules: self.rules.clone(),
            active_proposal: self.active_proposal.clone(),
            audit_log: self.store.audit_log.clone(),
            mcp_traces: self.store.mcp_traces.clone(),
            oauth_status: self.live_mcp.status(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthStatus {
    pub status: String,
    pub runtime: String,
    pub version: String,
}

#[tauri::command]
fn health_check() -> HealthStatus {
    HealthStatus {
        status: "ok".to_string(),
        runtime: "rust-tauri-v2".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
    }
}

#[tauri::command]
async fn get_dashboard_state(state: State<'_, SharedAppState>) -> Result<DashboardSnapshot, String> {
    let guard = state.lock().await;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn update_rules(
    patch: RuleUpdateRequest,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;

    if let Some(v) = patch.per_tx_limit_usd.as_ref() {
        let parsed = v
            .parse::<Decimal>()
            .map_err(|_| "Tope por operación inválido.".to_string())?;
        if parsed <= Decimal::ZERO || parsed > dec!(1_000_000) {
            return Err("El tope por operación debe estar entre USD 0.01 y USD 1,000,000.".to_string());
        }
        guard.rules.per_tx_limit_usd = parsed.round_dp(2);
    }

    if let Some(v) = patch.daily_limit_usd.as_ref() {
        let parsed = v
            .parse::<Decimal>()
            .map_err(|_| "Límite diario inválido.".to_string())?;
        if parsed <= Decimal::ZERO || parsed > dec!(1_000_000) {
            return Err("El límite diario debe estar entre USD 0.01 y USD 1,000,000.".to_string());
        }
        guard.rules.daily_limit_usd = parsed.round_dp(2);
    }

    if patch.per_tx_limit_usd.is_some()
        && patch.daily_limit_usd.is_none()
        && guard.rules.per_tx_limit_usd > guard.rules.daily_limit_usd
    {
        guard.rules.daily_limit_usd = guard.rules.per_tx_limit_usd;
    } else if patch.daily_limit_usd.is_some()
        && patch.per_tx_limit_usd.is_none()
        && guard.rules.per_tx_limit_usd > guard.rules.daily_limit_usd
    {
        guard.rules.per_tx_limit_usd = guard.rules.daily_limit_usd;
    } else if guard.rules.per_tx_limit_usd > guard.rules.daily_limit_usd {
        return Err("El tope por operación no puede superar el presupuesto diario.".to_string());
    }

    if let Some(v) = patch.max_fee_percent {
        let parsed = v
            .parse::<Decimal>()
            .map_err(|_| "Comisión máxima inválida.".to_string())?;
        if parsed < Decimal::ZERO || parsed > dec!(10.0) {
            return Err("La comisión máxima debe estar entre 0% y 10%.".to_string());
        }
        guard.rules.max_fee_percent = parsed.round_dp(2);
    }

    if let Some(false) = patch.always_require_approval {
        return Err(
            "El control humano con código Belo es obligatorio y no puede desactivarse.".to_string(),
        );
    }
    guard.rules.always_require_approval = true;

    if let Some(v) = patch.auto_save_on_income {
        guard.rules.auto_save_on_income = v;
    }
    if let Some(v) = patch.auto_save_percent {
        guard.rules.auto_save_percent = v.min(80);
    }
    if let Some(v) = patch.trusted_contacts_only {
        guard.rules.trusted_contacts_only = v;
    }
    if let Some(v) = patch.panic_frozen {
        guard.rules.panic_frozen = v;
    }
    if let Some(rails) = patch.allowed_rails {
        guard.rules.allowed_rails = rails;
    }
    if let Some(currencies) = patch.allowed_currencies {
        guard.rules.allowed_currencies = currencies;
    }

    Ok(guard.snapshot())
}

#[tauri::command]
async fn toggle_panic_freeze(
    frozen: bool,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.rules.panic_frozen = frozen;
    let mode = guard.mode;
    guard.store.record_trace(
        "belo_policy_guard",
        mode,
        if frozen { "FROZEN" } else { "ACTIVE" },
        4,
        format!("panic_frozen={}", frozen),
        if frozen {
            "Todas las operaciones del agente quedaron congeladas.".to_string()
        } else {
            "Escudo reactivado bajo tus límites.".to_string()
        },
    );
    Ok(guard.snapshot())
}

#[tauri::command]
async fn propose_action(
    prompt: String,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    if prompt.chars().count() > 500 {
        return Err("El pedido supera el máximo de 500 caracteres.".to_string());
    }

    let mut guard = state.lock().await;
    let mode = guard.mode;

    let intent = parse_spanish_intent(&prompt, &guard.store.balances, &guard.store.piggy_banks)?;
    let quote = guard.store.create_quote(&intent, mode)?;

    let eval = evaluate_policy(
        &intent,
        &quote,
        &guard.rules,
        &guard.store.balances,
        &guard.store.contacts,
        &guard.store.executed_idempotency_keys,
    );

    let status = match eval.verdict {
        PolicyVerdict::NeedsHumanApproval => ProposalStatus::AwaitingHumanApproval,
        PolicyVerdict::Blocked => ProposalStatus::BlockedByPolicy,
    };

    let (plain_title, plain_explanation) =
        build_plain_spanish_explanation(&intent, &quote, eval.blocked_reason.as_deref());

    let proposal = ActionProposal {
        id: format!("prop-{}", &Uuid::new_v4().to_string()[..8]),
        intent,
        quote,
        verdict: eval.verdict,
        status,
        checks: eval.checks,
        blocked_reason: eval.blocked_reason.clone(),
        plain_title,
        plain_explanation,
        created_at: Utc::now(),
    };

    if status == ProposalStatus::BlockedByPolicy {
        if let Some(reason) = eval.blocked_reason.as_deref() {
            guard
                .store
                .record_blocked_or_rejected(&proposal, ProposalStatus::BlockedByPolicy, reason);
        }
    }

    guard.active_proposal = Some(proposal);
    Ok(guard.snapshot())
}

#[tauri::command]
async fn approve_proposal(
    proposal_id: String,
    otp_code: String,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    let proposal = guard
        .active_proposal
        .clone()
        .ok_or_else(|| "No hay ninguna operación pendiente para aprobar.".to_string())?;

    if proposal.id != proposal_id {
        return Err("La operación solicitada ya no coincide con la propuesta activa.".to_string());
    }
    if proposal.status != ProposalStatus::AwaitingHumanApproval {
        return Err("Esta propuesta está bloqueada o ya fue procesada.".to_string());
    }

    let cleaned_otp = otp_code.trim();
    if cleaned_otp.len() != 6 || !cleaned_otp.chars().all(|c| c.is_ascii_digit()) {
        return Err("Ingresa el código de 6 dígitos enviado por Belo.".to_string());
    }
    if guard.mode == ConnectionMode::Simulated && cleaned_otp != proposal.quote.demo_otp_code {
        return Err(format!(
            "Código incorrecto. En Modo Demo el código simulado de Belo es {}.",
            proposal.quote.demo_otp_code
        ));
    }

    let mode = guard.mode;
    let mut rules_clone = guard.rules.clone();
    guard
        .store
        .execute_approved(&proposal, &mut rules_clone, mode)?;
    guard.rules = rules_clone;

    let mut updated = proposal;
    updated.status = ProposalStatus::Executed;
    guard.active_proposal = Some(updated);

    Ok(guard.snapshot())
}

#[tauri::command]
async fn reject_proposal(
    proposal_id: String,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    if let Some(prop) = guard.active_proposal.as_ref() {
        if prop.id == proposal_id && prop.status == ProposalStatus::AwaitingHumanApproval {
            let cloned = prop.clone();
            guard.store.record_blocked_or_rejected(
                &cloned,
                ProposalStatus::RejectedByUser,
                "Decidiste descartar esta operación antes de aprobarla en Belo. No se movió plata.",
            );
        }
    }
    guard.active_proposal = None;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn simulate_income_deposit(
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    let deposit_ars = dec!(250000.00);
    if let Some(ars) = guard
        .store
        .balances
        .iter_mut()
        .find(|b| b.currency == Currency::Ars)
    {
        ars.amount = ars
            .amount
            .checked_add(deposit_ars)
            .ok_or_else(|| "Desbordamiento de saldo en pesos.".to_string())?
            .round_dp(2);
    }
    guard.store.recalculate_equivalents();

    let mode = guard.mode;
    guard.store.record_trace(
        "belo_incoming_cvu_event",
        mode,
        "200 OK",
        28,
        "event=deposit_received currency=ARS".to_string(),
        "+250,000.00 ARS acreditados en tu CVU".to_string(),
    );

    if guard.rules.auto_save_on_income {
        let pct = Decimal::from(guard.rules.auto_save_percent);
        let save_ars = deposit_ars
            .checked_mul(pct)
            .and_then(|v| v.checked_div(dec!(100)))
            .ok_or_else(|| "Error calculando porcentaje de ahorro automático.".to_string())?
            .round_dp(2);
        let pb = guard.store.piggy_banks.first().cloned();
        let pb_id = pb.as_ref().map(|p| p.id.clone());
        let pb_name = pb
            .as_ref()
            .map(|p| p.name.clone())
            .unwrap_or_else(|| "Fondo de tranquilidad".to_string());

        let intent = ActionIntent {
            idempotency_key: format!("autosave-{}", &Uuid::new_v4().to_string()[..8]),
            kind: OperationKind::FundPiggyBank,
            rail: PaymentRail::PiggyBank,
            source_currency: Currency::Ars,
            target_currency: Currency::Usdc,
            source_amount: save_ars,
            recipient_label: pb_name,
            piggy_bank_id: pb_id,
            original_prompt: format!("Regla automática: separar {}% del sueldo recibido", pct),
        };

        let quote = guard.store.create_quote(&intent, mode)?;
        let eval = evaluate_policy(
            &intent,
            &quote,
            &guard.rules,
            &guard.store.balances,
            &guard.store.contacts,
            &guard.store.executed_idempotency_keys,
        );
        let status = match eval.verdict {
            PolicyVerdict::NeedsHumanApproval => ProposalStatus::AwaitingHumanApproval,
            PolicyVerdict::Blocked => ProposalStatus::BlockedByPolicy,
        };
        let (plain_title, plain_explanation) =
            build_plain_spanish_explanation(&intent, &quote, eval.blocked_reason.as_deref());

        guard.active_proposal = Some(ActionProposal {
            id: format!("prop-{}", &Uuid::new_v4().to_string()[..8]),
            intent,
            quote,
            verdict: eval.verdict,
            status,
            checks: eval.checks,
            blocked_reason: eval.blocked_reason,
            plain_title,
            plain_explanation,
            created_at: Utc::now(),
        });
    }

    Ok(guard.snapshot())
}

#[tauri::command]
async fn set_connection_mode(
    mode: ConnectionMode,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.mode = mode;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn start_belo_oauth(
    allow_operate: bool,
    state: State<'_, SharedAppState>,
) -> Result<OAuthStatus, String> {
    let (http, existing_client_id) = {
        let guard = state.lock().await;
        (guard.live_mcp.http_client(), guard.live_mcp.client_id())
    };

    let prepared = BeloMcpLiveClient::discover_and_prepare_oauth(
        http.clone(),
        existing_client_id,
        allow_operate,
    )
    .await?;

    let token_ep = prepared.token_endpoint.clone();
    let verifier = prepared.pkce_verifier.clone();
    let expected_state = prepared.oauth_state.clone();
    let registered_cid = prepared
        .client_id
        .clone()
        .unwrap_or_else(|| "belo-copilot-local".to_string());

    let status = {
        let mut guard = state.lock().await;
        let st = guard.live_mcp.apply_prepared_oauth(prepared);
        guard.store.record_trace(
            "oauth_dcr_pkce",
            ConnectionMode::BeloMcpLive,
            "PREPARED",
            112,
            format!("allow_operate={}", allow_operate),
            st.note.clone(),
        );
        st
    };

    // Spawn non-blocking loopback listener for OAuth redirect (port 43821)
    let shared_state = Arc::clone(&*state);
    tauri::async_runtime::spawn(async move {
        match BeloMcpLiveClient::await_loopback_and_exchange(
            http,
            token_ep,
            registered_cid,
            verifier,
            expected_state,
        )
        .await
        {
            Ok((access_token, refresh_token)) => {
                let mut guard = shared_state.lock().await;
                let st = guard.live_mcp.set_authenticated(access_token, refresh_token);
                guard.store.record_trace(
                    "oauth_token_exchange",
                    ConnectionMode::BeloMcpLive,
                    "200 OK",
                    95,
                    "grant_type=authorization_code".to_string(),
                    st.note,
                );
            }
            Err(err) => {
                let mut guard = shared_state.lock().await;
                guard.live_mcp.set_oauth_note(err.clone());
                guard.store.record_trace(
                    "oauth_token_exchange",
                    ConnectionMode::BeloMcpLive,
                    "FAILED",
                    0,
                    "loopback_callback".to_string(),
                    err,
                );
            }
        }
    });

    Ok(status)
}

#[tauri::command]
fn open_belo_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let valid = validate_belo_url(&url)?;
    app.opener()
        .open_url(valid.as_str(), None::<&str>)
        .map_err(|e| format!("No se pudo abrir el navegador: {}", e))
}

#[cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
pub fn run() {
    let shared_state: SharedAppState = Arc::new(Mutex::new(AppState::default()));
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(shared_state)
        .invoke_handler(tauri::generate_handler![
            health_check,
            get_dashboard_state,
            update_rules,
            toggle_panic_freeze,
            propose_action,
            approve_proposal,
            reject_proposal,
            simulate_income_deposit,
            set_connection_mode,
            start_belo_oauth,
            open_belo_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running belo Copilot");
}
