mod agent;
mod assistant;
mod belo_mcp;
mod domain;
mod mcp_server;
mod policy;
mod voice;

use crate::agent::{build_plain_spanish_explanation, parse_spanish_intent};
use crate::assistant::{
    run_assistant_turn, run_assistant_turn_with_options, AssistantLlmRuntime,
};
use crate::belo_mcp::{
    clear_persisted_session, format_market_rates_spanish, load_persisted_session,
    parse_oauth_callback_url, save_persisted_session, validate_belo_url, BeloMcpLiveClient,
    BeloSimulatedStore, LiveAccountSyncOutput, BELO_REDIRECT_URI,
};
use crate::domain::{
    ActionIntent, ActionProposal, AssistantHistoryMessage, AssistantLlmConfigView,
    AssistantTurnResult, ConnectionMode, CreateRoutineRequest, Currency, DashboardSnapshot,
    LiveMarketRates, LocalMcpCredentials, LocalMcpScope, LocalMcpStatus, McpTraceEntry,
    OAuthStatus, OperationKind, PaymentRail, PiggyBank, PolicyVerdict, ProposalStatus,
    RoutineFrequency, RoutineTriggerResult, RuleSet, RuleUpdateRequest,
    SaveAssistantLlmConfigRequest, ScheduledRoutine, StructuredActionRequest, VoiceUiEffect,
};
use crate::mcp_server::{bind_local_mcp_listener, serve_local_mcp_loop, LocalMcpRuntime};
use crate::policy::evaluate_policy;
use crate::voice::{
    parse_routine_schedule_from_spanish, route_voice_command, QueryTopic, SolVoiceClient,
    VoiceExecutionResult, VoiceRoute, VoiceSpeechResult, VoiceStatus, VoiceTranscriptionResult,
};
use chrono::Utc;
use rust_decimal::Decimal;
use rust_decimal_macros::dec;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::Mutex;
use uuid::Uuid;

pub type SharedAppState = Arc<Mutex<AppState>>;

pub struct AppState {
    pub mode: ConnectionMode,
    pub rules: RuleSet,
    pub store: BeloSimulatedStore,
    pub live_store: BeloSimulatedStore,
    pub live_mcp: BeloMcpLiveClient,
    pub local_mcp: LocalMcpRuntime,
    pub live_rates: Option<LiveMarketRates>,
    pub sol_voice: SolVoiceClient,
    pub assistant_llm: AssistantLlmRuntime,
    pub active_proposal: Option<ActionProposal>,
    pub routines: Vec<ScheduledRoutine>,
    pub oauth_listener: Option<tauri::async_runtime::JoinHandle<()>>,
    pub local_mcp_handle: Option<tauri::async_runtime::JoinHandle<()>>,
    pub storage_dir: Option<PathBuf>,
}

impl Default for AppState {
    fn default() -> Self {
        let routines = vec![
            ScheduledRoutine {
                id: "rt-pasajes-u".to_string(),
                label: "Pasajes de la U".to_string(),
                kind: OperationKind::TransferBelotag,
                source_currency: Currency::Usdc,
                target_currency: Currency::Usdc,
                amount: dec!(5.00),
                recipient_label: "@sofia".to_string(),
                piggy_bank_id: None,
                frequency: RoutineFrequency::Weekdays,
                time_hhmm: "07:00".to_string(),
                enabled: true,
                require_push_confirmation: true,
                last_triggered_date: None,
                skipped_date: None,
                next_run_label: "Lun–Vie · 07:00 hs".to_string(),
            },
            ScheduledRoutine {
                id: "rt-ahorro-viernes".to_string(),
                label: "Ahorro semanal a Alcancía".to_string(),
                kind: OperationKind::FundPiggyBank,
                source_currency: Currency::Usdc,
                target_currency: Currency::Usdc,
                amount: dec!(25.00),
                recipient_label: "Fondo de tranquilidad".to_string(),
                piggy_bank_id: Some("pb-tranquilidad".to_string()),
                frequency: RoutineFrequency::Weekly,
                time_hhmm: "18:00".to_string(),
                enabled: true,
                require_push_confirmation: true,
                last_triggered_date: None,
                skipped_date: None,
                next_run_label: "Semanal · 18:00 hs".to_string(),
            },
        ];

        Self {
            mode: ConnectionMode::Simulated,
            rules: RuleSet::default(),
            store: BeloSimulatedStore::default(),
            live_store: BeloSimulatedStore::empty_live(),
            live_mcp: BeloMcpLiveClient::default(),
            local_mcp: LocalMcpRuntime::default(),
            live_rates: None,
            sol_voice: SolVoiceClient::from_env(),
            assistant_llm: AssistantLlmRuntime::default(),
            active_proposal: None,
            routines,
            oauth_listener: None,
            local_mcp_handle: None,
            storage_dir: None,
        }
    }
}

impl AppState {
    pub fn with_storage_dir(storage_dir: Option<PathBuf>) -> Self {
        let mut app = Self {
            storage_dir,
            ..Self::default()
        };
        if let Some(dir) = app.storage_dir.as_deref() {
            app.assistant_llm = AssistantLlmRuntime::from_storage(Some(dir));
            if let Some(persisted) = load_persisted_session(dir) {
                app.live_mcp.restore_session(&persisted);
                if app.live_mcp.is_connected() {
                    app.mode = persisted.mode;
                }
            }
        }
        app
    }

    pub fn active_store(&self) -> &BeloSimulatedStore {
        match self.mode {
            ConnectionMode::Simulated => &self.store,
            ConnectionMode::BeloMcpLive => &self.live_store,
        }
    }

    pub fn active_store_mut(&mut self) -> &mut BeloSimulatedStore {
        match self.mode {
            ConnectionMode::Simulated => &mut self.store,
            ConnectionMode::BeloMcpLive => &mut self.live_store,
        }
    }

    pub fn persist_mcp_session(&self) {
        if let Some(dir) = self.storage_dir.as_deref() {
            let session = self.live_mcp.export_session(self.mode);
            let _ = save_persisted_session(dir, &session);
        }
    }

    pub fn clear_persisted_mcp_session(&self) {
        if let Some(dir) = self.storage_dir.as_deref() {
            clear_persisted_session(dir);
        }
    }

    pub fn apply_live_sync(&mut self, output: LiveAccountSyncOutput) {
        self.live_store.balances = output.balances;
        self.live_store.piggy_banks = output.piggy_banks;
        self.live_store.audit_log = output.audit_log;
        for tr in output.traces.into_iter().rev() {
            self.live_store.mcp_traces.insert(0, tr);
        }
        if self.live_store.mcp_traces.len() > 30 {
            self.live_store.mcp_traces.truncate(30);
        }
        self.live_store.recalculate_equivalents();
    }

    pub fn apply_live_rates(&mut self, rates: LiveMarketRates, mut trace: McpTraceEntry) {
        trace.mode = self.mode;
        self.live_rates = Some(rates);
        let store = self.active_store_mut();
        store.mcp_traces.insert(0, trace);
        if store.mcp_traces.len() > 30 {
            store.mcp_traces.truncate(30);
        }
    }

    pub fn snapshot(&self) -> DashboardSnapshot {
        let store = self.active_store();
        DashboardSnapshot {
            mode: self.mode,
            total_usd_display: store.total_usd_display(),
            balances: store.balances.clone(),
            piggy_banks: store.piggy_banks.clone(),
            contacts: store.contacts.clone(),
            rules: self.rules.clone(),
            active_proposal: self.active_proposal.clone(),
            routines: self.routines.clone(),
            audit_log: store.audit_log.clone(),
            mcp_traces: store.mcp_traces.clone(),
            oauth_status: self.live_mcp.status(),
            live_rates: self.live_rates.clone(),
            local_mcp_status: self.local_mcp.status(),
            assistant_llm: self.assistant_llm.view(),
        }
    }

    pub fn apply_rule_update(&mut self, patch: RuleUpdateRequest) -> Result<(), String> {
        if let Some(v) = patch.per_tx_limit_usd.as_ref() {
            let parsed = v
                .parse::<Decimal>()
                .map_err(|_| "Tope por operación inválido.".to_string())?;
            if parsed <= Decimal::ZERO || parsed > dec!(1_000_000) {
                return Err(
                    "El tope por operación debe estar entre USD 0.01 y USD 1,000,000.".to_string(),
                );
            }
            self.rules.per_tx_limit_usd = parsed.round_dp(2);
        }

        if let Some(v) = patch.daily_limit_usd.as_ref() {
            let parsed = v
                .parse::<Decimal>()
                .map_err(|_| "Límite diario inválido.".to_string())?;
            if parsed <= Decimal::ZERO || parsed > dec!(1_000_000) {
                return Err(
                    "El límite diario debe estar entre USD 0.01 y USD 1,000,000.".to_string(),
                );
            }
            self.rules.daily_limit_usd = parsed.round_dp(2);
        }

        if patch.per_tx_limit_usd.is_some()
            && patch.daily_limit_usd.is_none()
            && self.rules.per_tx_limit_usd > self.rules.daily_limit_usd
        {
            self.rules.daily_limit_usd = self.rules.per_tx_limit_usd;
        } else if patch.daily_limit_usd.is_some()
            && patch.per_tx_limit_usd.is_none()
            && self.rules.per_tx_limit_usd > self.rules.daily_limit_usd
        {
            self.rules.per_tx_limit_usd = self.rules.daily_limit_usd;
        } else if self.rules.per_tx_limit_usd > self.rules.daily_limit_usd {
            return Err("El tope por operación no puede superar el presupuesto diario.".to_string());
        }

        if let Some(v) = patch.max_fee_percent {
            let parsed = v
                .parse::<Decimal>()
                .map_err(|_| "Comisión máxima inválida.".to_string())?;
            if parsed < Decimal::ZERO || parsed > dec!(10.0) {
                return Err("La comisión máxima debe estar entre 0% y 10%.".to_string());
            }
            self.rules.max_fee_percent = parsed.round_dp(2);
        }

        if let Some(false) = patch.always_require_approval {
            return Err(
                "El control humano con código Belo es obligatorio y no puede desactivarse."
                    .to_string(),
            );
        }
        self.rules.always_require_approval = true;

        if let Some(v) = patch.auto_save_on_income {
            self.rules.auto_save_on_income = v;
        }
        if let Some(v) = patch.auto_save_percent {
            self.rules.auto_save_percent = v.min(80);
        }
        if let Some(v) = patch.trusted_contacts_only {
            self.rules.trusted_contacts_only = v;
        }
        if let Some(v) = patch.panic_frozen {
            self.rules.panic_frozen = v;
        }
        if let Some(rails) = patch.allowed_rails {
            self.rules.allowed_rails = rails;
        }
        if let Some(currencies) = patch.allowed_currencies {
            self.rules.allowed_currencies = currencies;
        }

        Ok(())
    }

    pub fn set_panic_frozen(&mut self, frozen: bool) {
        self.rules.panic_frozen = frozen;
        let mode = self.mode;
        self.active_store_mut().record_trace(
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
    }

    fn finalize_proposal(&mut self, intent: ActionIntent) -> Result<(), String> {
        let mode = self.mode;
        let quote = self.active_store_mut().create_quote(&intent, mode)?;

        let eval = {
            let store = self.active_store();
            evaluate_policy(
                &intent,
                &quote,
                &self.rules,
                &store.balances,
                &store.contacts,
                &store.executed_idempotency_keys,
            )
        };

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
                self.active_store_mut().record_blocked_or_rejected(
                    &proposal,
                    ProposalStatus::BlockedByPolicy,
                    reason,
                );
            }
        }

        self.active_proposal = Some(proposal);
        Ok(())
    }

    pub fn run_propose_action(&mut self, prompt: &str) -> Result<(), String> {
        if prompt.chars().count() > 500 {
            return Err("El pedido supera el máximo de 500 caracteres.".to_string());
        }

        let intent = {
            let store = self.active_store();
            parse_spanish_intent(prompt, &store.balances, &store.piggy_banks)?
        };
        self.finalize_proposal(intent)
    }

    pub fn run_propose_structured_action(
        &mut self,
        req: StructuredActionRequest,
    ) -> Result<(), String> {
        let amount = parse_validated_amount(&req.amount)?;
        let idem_key = format!("man-{}", &Uuid::new_v4().to_string()[..8]);
        let intent = build_structured_intent(
            idem_key,
            req.kind,
            req.source_currency,
            req.target_currency,
            amount,
            &req.recipient_label,
            req.piggy_bank_id.as_deref(),
            &self.active_store().piggy_banks,
            "Movimiento manual",
        )?;
        self.finalize_proposal(intent)
    }

    pub fn run_create_routine(
        &mut self,
        req: CreateRoutineRequest,
    ) -> Result<ScheduledRoutine, String> {
        let label = req.label.trim();
        if label.is_empty() || label.chars().count() > 48 {
            return Err("El nombre de la rutina debe tener entre 1 y 48 caracteres.".to_string());
        }
        let amount = parse_validated_amount(&req.amount)?;
        let time_hhmm = validate_hhmm(&req.time_hhmm)?;

        let preview_intent = build_structured_intent(
            "routine-validate".to_string(),
            req.kind,
            req.source_currency,
            req.target_currency,
            amount,
            &req.recipient_label,
            req.piggy_bank_id.as_deref(),
            &self.active_store().piggy_banks,
            "Rutina programada",
        )?;

        let routine = ScheduledRoutine {
            id: format!("rt-{}", &Uuid::new_v4().to_string()[..8]),
            label: label.to_string(),
            kind: preview_intent.kind,
            source_currency: preview_intent.source_currency,
            target_currency: preview_intent.target_currency,
            amount,
            recipient_label: preview_intent.recipient_label,
            piggy_bank_id: preview_intent.piggy_bank_id,
            frequency: req.frequency,
            time_hhmm: time_hhmm.clone(),
            enabled: true,
            require_push_confirmation: true,
            last_triggered_date: None,
            skipped_date: None,
            next_run_label: format_routine_next_label(req.frequency, &time_hhmm, true, false, false),
        };

        let mode = self.mode;
        self.active_store_mut().record_trace(
            "routine_created",
            mode,
            "201 CREATED",
            8,
            format!("id={} freq={} time={}", routine.id, req.frequency.short_label(), time_hhmm),
            format!("{} ({} {})", routine.label, routine.amount, routine.source_currency.code()),
        );
        self.routines.insert(0, routine.clone());
        Ok(routine)
    }

    pub fn run_toggle_routine(&mut self, routine_id: &str, enabled: bool) -> Result<(), String> {
        let today = Utc::now().format("%Y-%m-%d").to_string();
        let r = self
            .routines
            .iter_mut()
            .find(|r| r.id == routine_id)
            .ok_or_else(|| "No se encontró la rutina seleccionada.".to_string())?;
        r.enabled = enabled;
        r.next_run_label = format_routine_next_label(
            r.frequency,
            &r.time_hhmm,
            enabled,
            r.skipped_date.as_deref() == Some(today.as_str()),
            r.last_triggered_date.as_deref() == Some(today.as_str()),
        );
        let summary = format!("{} -> enabled={}", r.label, enabled);
        let mode = self.mode;
        self.active_store_mut().record_trace(
            "routine_updated",
            mode,
            "200 OK",
            4,
            format!("id={}", routine_id),
            summary,
        );
        Ok(())
    }

    pub fn run_skip_routine_today(&mut self, routine_id: &str) -> Result<(), String> {
        let today = Utc::now().format("%Y-%m-%d").to_string();
        let r = self
            .routines
            .iter_mut()
            .find(|r| r.id == routine_id)
            .ok_or_else(|| "No se encontró la rutina seleccionada.".to_string())?;
        r.skipped_date = Some(today.clone());
        r.next_run_label = format_routine_next_label(
            r.frequency,
            &r.time_hhmm,
            r.enabled,
            true,
            r.last_triggered_date.as_deref() == Some(today.as_str()),
        );
        let summary = format!("Omitida hoy ({}): {}", today, r.label);
        let mode = self.mode;
        self.active_store_mut().record_trace(
            "routine_skipped",
            mode,
            "200 OK",
            4,
            format!("id={} date={}", routine_id, today),
            summary,
        );
        Ok(())
    }

    pub fn run_delete_routine(&mut self, routine_id: &str) -> Result<(), String> {
        let before = self.routines.len();
        self.routines.retain(|r| r.id != routine_id);
        if self.routines.len() == before {
            return Err("No se encontró la rutina seleccionada.".to_string());
        }
        let mode = self.mode;
        self.active_store_mut().record_trace(
            "routine_deleted",
            mode,
            "200 OK",
            4,
            format!("id={}", routine_id),
            "Rutina eliminada por la persona".to_string(),
        );
        Ok(())
    }

    pub fn run_trigger_routine(
        &mut self,
        routine_id: &str,
        force_demo: bool,
    ) -> Result<RoutineTriggerResult, String> {
        let today = Utc::now().format("%Y-%m-%d").to_string();
        let routine = self
            .routines
            .iter()
            .find(|r| r.id == routine_id)
            .cloned()
            .ok_or_else(|| "No se encontró la rutina seleccionada.".to_string())?;

        if !routine.enabled {
            return Err("La rutina está pausada. Actívala primero para ejecutarla.".to_string());
        }
        if !force_demo && routine.skipped_date.as_deref() == Some(today.as_str()) {
            return Err("Esta rutina fue omitida por hoy.".to_string());
        }
        if !force_demo && routine.last_triggered_date.as_deref() == Some(today.as_str()) {
            return Err("Esta rutina ya se disparó hoy.".to_string());
        }

        let idem_key = format!("routine-{}-{}", routine.id, today);
        let intent = build_structured_intent(
            idem_key,
            routine.kind,
            routine.source_currency,
            routine.target_currency,
            routine.amount,
            &routine.recipient_label,
            routine.piggy_bank_id.as_deref(),
            &self.active_store().piggy_banks,
            &format!("Rutina «{}»", routine.label),
        )?;

        self.finalize_proposal(intent)?;

        if let Some(r_mut) = self.routines.iter_mut().find(|r| r.id == routine.id) {
            r_mut.last_triggered_date = Some(today.clone());
            r_mut.next_run_label = format_routine_next_label(
                r_mut.frequency,
                &r_mut.time_hhmm,
                r_mut.enabled,
                r_mut.skipped_date.as_deref() == Some(today.as_str()),
                true,
            );
        }

        let blocked = self
            .active_proposal
            .as_ref()
            .map(|p| p.status == ProposalStatus::BlockedByPolicy)
            .unwrap_or(false);

        let (notification_title, notification_body) = if blocked {
            let reason = self
                .active_proposal
                .as_ref()
                .and_then(|p| p.blocked_reason.as_deref())
                .unwrap_or("Detenida por el escudo de reglas.")
                .to_string();
            (format!("Escudo frenó rutina: {}", routine.label), reason)
        } else {
            (
                format!("Confirmar rutina: {}", routine.label),
                format!(
                    "{} {} → {} · Toca para aprobar con Belo",
                    routine.amount.round_dp(2),
                    routine.source_currency.code(),
                    routine.recipient_label
                ),
            )
        };

        let mode = self.mode;
        self.active_store_mut().record_trace(
            "routine_triggered",
            mode,
            if blocked { "BLOCKED" } else { "PUSH_SENT" },
            14,
            format!("id={} date={}", routine.id, today),
            notification_body.clone(),
        );

        Ok(RoutineTriggerResult {
            routine_id: routine.id,
            notification_title,
            notification_body,
            blocked,
            snapshot: self.snapshot(),
        })
    }

    pub fn run_reject_proposal(&mut self, expected_id: Option<&str>) -> bool {
        let mut rejected_awaiting = false;
        if let Some(prop) = self.active_proposal.as_ref() {
            let matches_id = expected_id.map(|id| prop.id == id).unwrap_or(true);
            if matches_id && prop.status == ProposalStatus::AwaitingHumanApproval {
                let cloned = prop.clone();
                self.active_store_mut().record_blocked_or_rejected(
                    &cloned,
                    ProposalStatus::RejectedByUser,
                    "Decidiste descartar esta operación antes de aprobarla en Belo. No se movió plata.",
                );
                rejected_awaiting = true;
            }
        }
        self.active_proposal = None;
        rejected_awaiting
    }

    pub fn run_simulate_income_deposit(&mut self) -> Result<(), String> {
        if self.mode == ConnectionMode::BeloMcpLive {
            return Err("El simulador de sueldo solo aplica en Modo Demo.".to_string());
        }
        let deposit_ars = dec!(250000.00);
        if let Some(ars) = self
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
        self.store.recalculate_equivalents();

        let mode = self.mode;
        self.store.record_trace(
            "belo_incoming_cvu_event",
            mode,
            "200 OK",
            28,
            "event=deposit_received currency=ARS".to_string(),
            "+250,000.00 ARS acreditados en tu CVU".to_string(),
        );

        if self.rules.auto_save_on_income {
            let pct = Decimal::from(self.rules.auto_save_percent);
            let save_ars = deposit_ars
                .checked_mul(pct)
                .and_then(|v| v.checked_div(dec!(100)))
                .ok_or_else(|| "Error calculando porcentaje de ahorro automático.".to_string())?
                .round_dp(2);
            let pb = self.store.piggy_banks.first().cloned();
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

            let quote = self.store.create_quote(&intent, mode)?;
            let eval = evaluate_policy(
                &intent,
                &quote,
                &self.rules,
                &self.store.balances,
                &self.store.contacts,
                &self.store.executed_idempotency_keys,
            );
            let status = match eval.verdict {
                PolicyVerdict::NeedsHumanApproval => ProposalStatus::AwaitingHumanApproval,
                PolicyVerdict::Blocked => ProposalStatus::BlockedByPolicy,
            };
            let (plain_title, plain_explanation) =
                build_plain_spanish_explanation(&intent, &quote, eval.blocked_reason.as_deref());

            self.active_proposal = Some(ActionProposal {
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

        Ok(())
    }

    pub fn execute_voice_text(&mut self, transcript: &str) -> Result<VoiceExecutionResult, String> {
        let trimmed = transcript.trim();
        if trimmed.is_empty() {
            return Err("No se recibió texto para ejecutar el comando de voz.".to_string());
        }
        if trimmed.chars().count() > 500 {
            return Err("El comando de voz supera el máximo de 500 caracteres.".to_string());
        }

        let route = route_voice_command(trimmed);
        let mode = self.mode;

        let (category, reply_text, ui_effect) = match route {
            VoiceRoute::SecurityRefusal => (
                "security".to_string(),
                "Por seguridad bancaria, el código de confirmación de Belo siempre es obligatorio y no puede desactivarse por voz.".to_string(),
                VoiceUiEffect::None,
            ),
            VoiceRoute::SetPanicFreeze(frozen) => {
                self.set_panic_frozen(frozen);
                let reply = if frozen {
                    "Agente congelado inmediatamente. Ninguna operación puede prepararse hasta que lo reactives.".to_string()
                } else {
                    "Escudo reactivado bajo tus límites actuales.".to_string()
                };
                ("guardrail".to_string(), reply, VoiceUiEffect::None)
            }
            VoiceRoute::RejectProposal => {
                let had_pending = self.active_proposal.is_some();
                let was_awaiting = self.run_reject_proposal(None);
                let reply = if was_awaiting {
                    "Operación descartada. No se movió plata de tu cuenta.".to_string()
                } else if had_pending {
                    "Limpié la propuesta en pantalla.".to_string()
                } else {
                    "No había ninguna operación pendiente para descartar.".to_string()
                };
                ("proposal".to_string(), reply, VoiceUiEffect::None)
            }
            VoiceRoute::OpenApprovalDialog => match self.active_proposal.as_ref() {
                Some(prop) if prop.status == ProposalStatus::AwaitingHumanApproval => (
                    "security".to_string(),
                    format!(
                        "Abrí la ventana de confirmación en Belo para «{}». Ingresa manualmente el código de 6 dígitos para aprobar.",
                        prop.plain_title
                    ),
                    VoiceUiEffect::OpenApprovalDialog,
                ),
                Some(prop) if prop.status == ProposalStatus::BlockedByPolicy => (
                    "blocked".to_string(),
                    format!(
                        "Esta operación fue frenada por tus reglas y no puede aprobarse: {}",
                        prop.blocked_reason
                            .as_deref()
                            .unwrap_or("revisa tus límites.")
                    ),
                    VoiceUiEffect::HighlightProposal,
                ),
                _ => (
                    "proposal".to_string(),
                    "No hay ninguna operación pendiente para aprobar. Pide primero un movimiento, por ejemplo pasar 80 mil pesos a dólares.".to_string(),
                    VoiceUiEffect::None,
                ),
            },
            VoiceRoute::CloseDialogs => (
                "navigation".to_string(),
                "Ventana cerrada.".to_string(),
                VoiceUiEffect::CloseDialogs,
            ),
            VoiceRoute::SetConnectionMode(target_mode) => {
                self.mode = target_mode;
                let reply = match target_mode {
                    ConnectionMode::Simulated => "Cambié a Modo Demo simulado.".to_string(),
                    ConnectionMode::BeloMcpLive => "Cambié a Belo MCP real.".to_string(),
                };
                ("navigation".to_string(), reply, VoiceUiEffect::CloseDialogs)
            }
            VoiceRoute::OpenConnectDialog => (
                "navigation".to_string(),
                "Abrí el panel de conexión con Belo MCP real.".to_string(),
                VoiceUiEffect::OpenConnectDialog,
            ),
            VoiceRoute::SetViewMode(target_view) => {
                let reply = if target_view == "pro" {
                    "Abrí el Apartado Pro con los rieles avanzados, trazas MCP y auditoría.".to_string()
                } else {
                    "Volví al Modo Simple sin jerga técnica.".to_string()
                };
                (
                    "navigation".to_string(),
                    reply,
                    VoiceUiEffect::SetViewMode {
                        mode: target_view.to_string(),
                    },
                )
            }
            VoiceRoute::SetTheme(dark) => {
                let reply = if dark {
                    "Listo, activé el modo oscuro.".to_string()
                } else {
                    "Listo, cambié a modo claro.".to_string()
                };
                (
                    "appearance".to_string(),
                    reply,
                    VoiceUiEffect::SetTheme { dark },
                )
            }
            VoiceRoute::ToggleTheme => (
                "appearance".to_string(),
                "Cambié el tema visual de la pantalla.".to_string(),
                VoiceUiEffect::ToggleTheme,
            ),
            VoiceRoute::SimulateSalary => {
                self.run_simulate_income_deposit()?;
                let reply = if self.rules.auto_save_on_income {
                    format!(
                        "Ingresaron 250.000 pesos en tu CVU y preparé el ahorro automático del {}% para que lo apruebes.",
                        self.rules.auto_save_percent
                    )
                } else {
                    "Ingresaron 250.000 pesos en tu CVU.".to_string()
                };
                (
                    "income".to_string(),
                    reply,
                    VoiceUiEffect::HighlightProposal,
                )
            }
            VoiceRoute::UpdatePerTxLimit(val) => {
                self.apply_rule_update(RuleUpdateRequest {
                    per_tx_limit_usd: Some(val.round_dp(2).to_string()),
                    daily_limit_usd: None,
                    always_require_approval: None,
                    auto_save_on_income: None,
                    auto_save_percent: None,
                    max_fee_percent: None,
                    trusted_contacts_only: None,
                    panic_frozen: None,
                    allowed_rails: None,
                    allowed_currencies: None,
                })?;
                (
                    "rule".to_string(),
                    format!(
                        "Listo, actualicé tu tope por operación a {} dólares y presupuesto diario a {} dólares.",
                        self.rules.per_tx_limit_usd.round_dp(0),
                        self.rules.daily_limit_usd.round_dp(0)
                    ),
                    VoiceUiEffect::None,
                )
            }
            VoiceRoute::UpdateDailyLimit(val) => {
                self.apply_rule_update(RuleUpdateRequest {
                    per_tx_limit_usd: None,
                    daily_limit_usd: Some(val.round_dp(2).to_string()),
                    always_require_approval: None,
                    auto_save_on_income: None,
                    auto_save_percent: None,
                    max_fee_percent: None,
                    trusted_contacts_only: None,
                    panic_frozen: None,
                    allowed_rails: None,
                    allowed_currencies: None,
                })?;
                (
                    "rule".to_string(),
                    format!(
                        "Actualicé tu presupuesto diario a {} dólares.",
                        self.rules.daily_limit_usd.round_dp(0)
                    ),
                    VoiceUiEffect::None,
                )
            }
            VoiceRoute::UpdateAutoSave { enabled, percent } => {
                self.apply_rule_update(RuleUpdateRequest {
                    per_tx_limit_usd: None,
                    daily_limit_usd: None,
                    always_require_approval: None,
                    auto_save_on_income: enabled,
                    auto_save_percent: percent,
                    max_fee_percent: None,
                    trusted_contacts_only: None,
                    panic_frozen: None,
                    allowed_rails: None,
                    allowed_currencies: None,
                })?;
                let reply = if self.rules.auto_save_on_income {
                    format!(
                        "Ahorro automático activado en {}% cada vez que cobras.",
                        self.rules.auto_save_percent
                    )
                } else {
                    "Desactivé el ahorro automático al cobrar.".to_string()
                };
                ("rule".to_string(), reply, VoiceUiEffect::None)
            }
            VoiceRoute::UpdateMaxFee(val) => {
                self.apply_rule_update(RuleUpdateRequest {
                    per_tx_limit_usd: None,
                    daily_limit_usd: None,
                    always_require_approval: None,
                    auto_save_on_income: None,
                    auto_save_percent: None,
                    max_fee_percent: Some(val.round_dp(2).to_string()),
                    trusted_contacts_only: None,
                    panic_frozen: None,
                    allowed_rails: None,
                    allowed_currencies: None,
                })?;
                (
                    "rule".to_string(),
                    format!(
                        "Techo máximo de comisión fijado en {}%.",
                        self.rules.max_fee_percent.round_dp(2)
                    ),
                    VoiceUiEffect::None,
                )
            }
            VoiceRoute::ToggleRail { rail, enabled } => {
                let mut next = self.rules.allowed_rails.clone();
                if enabled {
                    if !next.contains(&rail) {
                        next.push(rail);
                    }
                } else {
                    next.retain(|r| *r != rail);
                }
                self.apply_rule_update(RuleUpdateRequest {
                    per_tx_limit_usd: None,
                    daily_limit_usd: None,
                    always_require_approval: None,
                    auto_save_on_income: None,
                    auto_save_percent: None,
                    max_fee_percent: None,
                    trusted_contacts_only: None,
                    panic_frozen: None,
                    allowed_rails: Some(next),
                    allowed_currencies: None,
                })?;
                let reply = format!(
                    "{} {}.",
                    if enabled { "Habilité" } else { "Desactivé" },
                    rail.label()
                );
                ("rule".to_string(), reply, VoiceUiEffect::None)
            }
            VoiceRoute::SetTrustedContactsOnly(enabled) => {
                self.apply_rule_update(RuleUpdateRequest {
                    per_tx_limit_usd: None,
                    daily_limit_usd: None,
                    always_require_approval: None,
                    auto_save_on_income: None,
                    auto_save_percent: None,
                    max_fee_percent: None,
                    trusted_contacts_only: Some(enabled),
                    panic_frozen: None,
                    allowed_rails: None,
                    allowed_currencies: None,
                })?;
                let reply = if enabled {
                    "Ahora solo permito envíos a contactos de confianza.".to_string()
                } else {
                    "Permití envíos a nuevos destinatarios bajo tus límites.".to_string()
                };
                ("rule".to_string(), reply, VoiceUiEffect::None)
            }
            VoiceRoute::CreateRoutineFromPrompt(prompt) => {
                let (freq, hhmm, default_label) = parse_routine_schedule_from_spanish(&prompt);
                let parsed = {
                    let store = self.active_store();
                    parse_spanish_intent(&prompt, &store.balances, &store.piggy_banks)?
                };
                let routine = self.run_create_routine(CreateRoutineRequest {
                    label: default_label,
                    kind: parsed.kind,
                    source_currency: parsed.source_currency,
                    target_currency: parsed.target_currency,
                    amount: parsed.source_amount.round_dp(2).to_string(),
                    recipient_label: parsed.recipient_label,
                    piggy_bank_id: parsed.piggy_bank_id,
                    frequency: freq,
                    time_hhmm: hhmm,
                })?;
                let reply = format!(
                    "Programé «{}» ({} {} a {} · {} · {} hs). Cuando toque el horario te envío una notificación para confirmar con Belo.",
                    routine.label,
                    routine.amount.round_dp(2),
                    routine.source_currency.code(),
                    routine.recipient_label,
                    routine.frequency.short_label(),
                    routine.time_hhmm
                );
                (
                    "routine".to_string(),
                    reply,
                    VoiceUiEffect::SetViewMode {
                        mode: "simple".to_string(),
                    },
                )
            }
            VoiceRoute::Query(topic) => (
                "query".to_string(),
                self.answer_voice_query(topic),
                VoiceUiEffect::None,
            ),
            VoiceRoute::ProposeFinancialAction(prompt) => {
                self.run_propose_action(&prompt)?;
                let (cat, reply) = match self.active_proposal.as_ref() {
                    Some(prop) if prop.status == ProposalStatus::BlockedByPolicy => (
                        "blocked".to_string(),
                        format!(
                            "Frené esa operación por tus reglas: {}",
                            prop.blocked_reason
                                .as_deref()
                                .unwrap_or("supera los límites configurados.")
                        ),
                    ),
                    Some(prop) => (
                        "proposal".to_string(),
                        format!(
                            "Preparé «{}». {} Si estás de acuerdo, toca Revisar y aprobar en Belo o di aprobar.",
                            prop.plain_title, prop.plain_explanation
                        ),
                    ),
                    None => (
                        "proposal".to_string(),
                        "Propuesta procesada.".to_string(),
                    ),
                };
                (cat, reply, VoiceUiEffect::HighlightProposal)
            }
        };

        self.active_store_mut().record_trace(
            "sol_voice_router",
            mode,
            &category.to_uppercase(),
            6,
            format!("chars={}", trimmed.chars().count()),
            reply_text.clone(),
        );

        Ok(VoiceExecutionResult {
            transcript: trimmed.to_string(),
            category,
            engine_used: "rustDeterministic".to_string(),
            provider_label: "Asistente belo · Sin conexión".to_string(),
            reply_text,
            actions_taken: Vec::new(),
            ui_effect,
            snapshot: self.snapshot(),
        })
    }

    fn answer_voice_query(&self, topic: QueryTopic) -> String {
        let store = self.active_store();
        match topic {
            QueryTopic::Balances => {
                let ars = store
                    .balances
                    .iter()
                    .find(|b| b.currency == Currency::Ars)
                    .map(|b| b.amount.round_dp(0).to_string())
                    .unwrap_or_else(|| "0".to_string());
                let usdc = store
                    .balances
                    .iter()
                    .find(|b| b.currency == Currency::Usdc)
                    .map(|b| b.amount.round_dp(2).to_string())
                    .unwrap_or_else(|| "0.00".to_string());
                let brl = store
                    .balances
                    .iter()
                    .find(|b| b.currency == Currency::Brl)
                    .map(|b| b.amount.round_dp(2).to_string())
                    .unwrap_or_else(|| "0.00".to_string());
                format!(
                    "Tu patrimonio total es de {} dólares. Tienes {} pesos, {} dólares digitales y {} reales para Pix.",
                    store.total_usd_display(),
                    ars,
                    usdc,
                    brl
                )
            }
            QueryTopic::MarketRates => match self.live_rates.as_ref() {
                Some(rates) => format_market_rates_spanish(rates),
                None => "Todavía no consulté las cotizaciones en vivo de Belo. Toca Actualizar en Cotizaciones de Belo para traer el dólar, real Pix, Bitcoin y Ethereum al instante.".to_string(),
            },
            QueryTopic::PiggyBanks => {
                if store.piggy_banks.is_empty() {
                    return "Aún no tienes alcancías activas.".to_string();
                }
                let summaries: Vec<String> = store
                    .piggy_banks
                    .iter()
                    .map(|pb| {
                        format!(
                            "{}: {} de {} dólares",
                            pb.name,
                            pb.balance.round_dp(0),
                            pb.goal.round_dp(0)
                        )
                    })
                    .collect();
                format!(
                    "Tus alcancías rinden 4.8% anual: {}.",
                    summaries.join("; ")
                )
            }
            QueryTopic::Rules => {
                let shield = if self.rules.panic_frozen {
                    "congelado por pánico"
                } else {
                    "activo"
                };
                let pix = if self.rules.allowed_rails.contains(&PaymentRail::Pix) {
                    "activado"
                } else {
                    "desactivado"
                };
                let crypto = if self.rules.allowed_rails.contains(&PaymentRail::Crypto) {
                    "activado"
                } else {
                    "desactivado"
                };
                format!(
                    "El escudo está {}. Tope por operación: {} dólares. Diario: {} de {} dólares. Pix {} y red cripto {}. El código Belo siempre es obligatorio.",
                    shield,
                    self.rules.per_tx_limit_usd.round_dp(0),
                    self.rules.daily_spent_usd.round_dp(0),
                    self.rules.daily_limit_usd.round_dp(0),
                    pix,
                    crypto
                )
            }
            QueryTopic::Activity => {
                if store.audit_log.is_empty() {
                    return "Todavía no hay movimientos en tu registro.".to_string();
                }
                let latest: Vec<String> = store
                    .audit_log
                    .iter()
                    .take(2)
                    .map(|e| format!("{} ({})", e.action_title, e.amount_display))
                    .collect();
                format!("Últimos movimientos: {}.", latest.join("; "))
            }
            QueryTopic::Help => {
                "Puedes pedirme movimientos como «pasá 80 mil pesos a dólares», consultar «cuánta plata tengo», ajustar tu «tope a 200 dólares», «congelar el agente» o decir «abrí el apartado pro».".to_string()
            }
        }
    }
}

pub(crate) fn parse_validated_amount(raw: &str) -> Result<Decimal, String> {
    let cleaned_amount = raw.trim().replace(',', ".");
    let parsed_amount = cleaned_amount
        .parse::<Decimal>()
        .map_err(|_| "Ingresa un monto numérico válido mayor a cero.".to_string())?;
    if parsed_amount <= Decimal::ZERO || parsed_amount > dec!(1_000_000_000) {
        return Err("El monto debe ser mayor a 0 y menor a 1,000,000,000.".to_string());
    }
    let amount = parsed_amount.round_dp(2);
    if amount <= Decimal::ZERO {
        return Err("El monto mínimo debe ser mayor a 0.00.".to_string());
    }
    Ok(amount)
}

fn validate_hhmm(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let (h_str, m_str) = trimmed
        .split_once(':')
        .ok_or_else(|| "Formato de hora inválido. Usa HH:MM (ej. 07:00).".to_string())?;
    let h = h_str
        .parse::<u32>()
        .map_err(|_| "Hora inválida. Usa HH:MM (ej. 07:00).".to_string())?;
    let m = m_str
        .parse::<u32>()
        .map_err(|_| "Minutos inválidos. Usa HH:MM (ej. 07:00).".to_string())?;
    if h > 23 || m > 59 {
        return Err("La hora debe estar entre 00:00 y 23:59.".to_string());
    }
    Ok(format!("{:02}:{:02}", h, m))
}

fn format_routine_next_label(
    freq: RoutineFrequency,
    time_hhmm: &str,
    enabled: bool,
    skipped_today: bool,
    triggered_today: bool,
) -> String {
    if !enabled {
        "Pausada".to_string()
    } else if skipped_today {
        format!("Omitida hoy · {} {}", freq.short_label(), time_hhmm)
    } else if triggered_today {
        format!("Notificada hoy · {} {}", freq.short_label(), time_hhmm)
    } else {
        format!("{} · {} hs", freq.short_label(), time_hhmm)
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn build_structured_intent(
    idempotency_key: String,
    kind: OperationKind,
    source_currency: Currency,
    target_currency: Currency,
    amount: Decimal,
    recipient_label: &str,
    piggy_bank_id: Option<&str>,
    piggy_banks: &[PiggyBank],
    origin_prefix: &str,
) -> Result<ActionIntent, String> {
    let trimmed_recipient = recipient_label.trim();
    if trimmed_recipient.chars().count() > 64 {
        return Err("El destinatario supera el máximo de 64 caracteres.".to_string());
    }

    match kind {
        OperationKind::SimulateSalaryDeposit => {
            Err("Operación no válida para movimiento estructurado.".to_string())
        }
        OperationKind::ConvertCurrency => {
            if source_currency == target_currency {
                return Err("Elige dos monedas distintas para cambiar.".to_string());
            }
            Ok(ActionIntent {
                idempotency_key,
                kind: OperationKind::ConvertCurrency,
                rail: PaymentRail::InternalSwap,
                source_currency,
                target_currency,
                source_amount: amount,
                recipient_label: format!("Cuenta {}", target_currency.simple_name()),
                piggy_bank_id: None,
                original_prompt: format!(
                    "{}: Cambiar {} {} a {}",
                    origin_prefix,
                    amount,
                    source_currency.code(),
                    target_currency.code()
                ),
            })
        }
        OperationKind::FundPiggyBank => {
            let pb = piggy_bank_id
                .and_then(|id| piggy_banks.iter().find(|p| p.id == id))
                .or_else(|| piggy_banks.first());
            let pb_id = pb.map(|p| p.id.clone());
            let pb_name = pb
                .map(|p| p.name.clone())
                .unwrap_or_else(|| "Fondo de tranquilidad".to_string());
            Ok(ActionIntent {
                idempotency_key,
                kind: OperationKind::FundPiggyBank,
                rail: PaymentRail::PiggyBank,
                source_currency,
                target_currency: Currency::Usdc,
                source_amount: amount,
                recipient_label: pb_name.clone(),
                piggy_bank_id: pb_id,
                original_prompt: format!(
                    "{}: Guardar {} {} en «{}»",
                    origin_prefix,
                    amount,
                    source_currency.code(),
                    pb_name
                ),
            })
        }
        OperationKind::TransferBelotag => {
            if trimmed_recipient.is_empty() {
                return Err("Ingresa el @belotag de destino.".to_string());
            }
            Ok(ActionIntent {
                idempotency_key,
                kind: OperationKind::TransferBelotag,
                rail: PaymentRail::Belotag,
                source_currency,
                target_currency: source_currency,
                source_amount: amount,
                recipient_label: trimmed_recipient.to_string(),
                piggy_bank_id: None,
                original_prompt: format!(
                    "{}: Enviar {} {} a {}",
                    origin_prefix,
                    amount,
                    source_currency.code(),
                    trimmed_recipient
                ),
            })
        }
        OperationKind::TransferCvu => {
            if trimmed_recipient.is_empty() {
                return Err("Ingresa el alias, CVU o CBU de destino.".to_string());
            }
            Ok(ActionIntent {
                idempotency_key,
                kind: OperationKind::TransferCvu,
                rail: PaymentRail::CvuAlias,
                source_currency,
                target_currency: source_currency,
                source_amount: amount,
                recipient_label: trimmed_recipient.to_string(),
                piggy_bank_id: None,
                original_prompt: format!(
                    "{}: Transferir {} {} a {}",
                    origin_prefix,
                    amount,
                    source_currency.code(),
                    trimmed_recipient
                ),
            })
        }
        OperationKind::WithdrawPix => {
            if trimmed_recipient.is_empty() {
                return Err("Ingresa la clave Pix o comercio destino.".to_string());
            }
            Ok(ActionIntent {
                idempotency_key,
                kind: OperationKind::WithdrawPix,
                rail: PaymentRail::Pix,
                source_currency,
                target_currency: Currency::Brl,
                source_amount: amount,
                recipient_label: trimmed_recipient.to_string(),
                piggy_bank_id: None,
                original_prompt: format!(
                    "{}: Pagar Pix desde {} {} a {}",
                    origin_prefix,
                    amount,
                    source_currency.code(),
                    trimmed_recipient
                ),
            })
        }
        OperationKind::TransferCrypto => {
            if trimmed_recipient.is_empty() {
                return Err("Ingresa la dirección on-chain destino.".to_string());
            }
            Ok(ActionIntent {
                idempotency_key,
                kind: OperationKind::TransferCrypto,
                rail: PaymentRail::Crypto,
                source_currency,
                target_currency: source_currency,
                source_amount: amount,
                recipient_label: trimmed_recipient.to_string(),
                piggy_bank_id: None,
                original_prompt: format!(
                    "{}: Envío cripto {} {} a {}",
                    origin_prefix,
                    amount,
                    source_currency.code(),
                    trimmed_recipient
                ),
            })
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthStatus {
    pub status: String,
    pub runtime: String,
    pub platform: String,
    pub target_os: String,
    pub oauth_redirect_uri: String,
    pub version: String,
}

#[tauri::command]
fn health_check() -> HealthStatus {
    let platform = if cfg!(mobile) {
        "mobile"
    } else {
        "desktop"
    };
    HealthStatus {
        status: "ok".to_string(),
        runtime: "rust-tauri-v2".to_string(),
        platform: platform.to_string(),
        target_os: std::env::consts::OS.to_string(),
        oauth_redirect_uri: BELO_REDIRECT_URI.to_string(),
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
    guard.apply_rule_update(patch)?;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn toggle_panic_freeze(
    frozen: bool,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.set_panic_frozen(frozen);
    Ok(guard.snapshot())
}

#[tauri::command]
async fn propose_action(
    prompt: String,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.run_propose_action(&prompt)?;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn propose_structured_action(
    req: StructuredActionRequest,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.run_propose_structured_action(req)?;
    Ok(guard.snapshot())
}

async fn execute_approve_proposal(
    state: &SharedAppState,
    proposal_id: &str,
    otp_code: &str,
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

    if guard.mode == ConnectionMode::BeloMcpLive {
        return Err(
            "En modo Belo MCP Real la aprobación y el código OTP se completan únicamente en app.belo.app desde el enlace oficial. Usa 'Abrir' y luego sincroniza tu cuenta.".to_string(),
        );
    }

    let cleaned_otp = otp_code.trim();
    if cleaned_otp.len() != 6 || !cleaned_otp.chars().all(|c| c.is_ascii_digit()) {
        return Err("Ingresa el código de 6 dígitos enviado por Belo.".to_string());
    }
    if cleaned_otp != proposal.quote.demo_otp_code {
        return Err(format!(
            "Código incorrecto. En Modo Demo el código simulado de Belo es {}.",
            proposal.quote.demo_otp_code
        ));
    }

    let mode = guard.mode;
    let mut rules_clone = guard.rules.clone();
    guard
        .active_store_mut()
        .execute_approved(&proposal, &mut rules_clone, mode)?;
    guard.rules = rules_clone;

    let mut updated = proposal;
    updated.status = ProposalStatus::Executed;
    guard.active_proposal = Some(updated);

    Ok(guard.snapshot())
}

#[tauri::command]
async fn approve_proposal(
    proposal_id: String,
    otp_code: String,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    execute_approve_proposal(state.inner(), &proposal_id, &otp_code).await
}

#[tauri::command]
async fn reject_proposal(
    proposal_id: String,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    let _ = guard.run_reject_proposal(Some(&proposal_id));
    Ok(guard.snapshot())
}

#[tauri::command]
async fn simulate_income_deposit(
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.run_simulate_income_deposit()?;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn set_connection_mode(
    mode: ConnectionMode,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.mode = mode;
    guard.active_proposal = None;
    guard.persist_mcp_session();
    Ok(guard.snapshot())
}

async fn complete_oauth_and_sync(
    shared_state: &SharedAppState,
    access_token: String,
    refresh_token: Option<String>,
    trace_name: &str,
    req_summary: &str,
) -> OAuthStatus {
    let mut client = {
        let mut guard = shared_state.lock().await;
        let st = guard.live_mcp.set_authenticated(access_token, refresh_token);
        guard.mode = ConnectionMode::BeloMcpLive;
        guard.active_proposal = None;
        guard.persist_mcp_session();
        guard.live_store.record_trace(
            trace_name,
            ConnectionMode::BeloMcpLive,
            "200 OK",
            95,
            req_summary.to_string(),
            st.note,
        );
        guard.live_mcp.clone()
    };

    match client.sync_account_snapshot().await {
        Ok(sync_out) => {
            let http = client.http_client();
            {
                let mut guard = shared_state.lock().await;
                guard.live_mcp = client;
                guard.apply_live_sync(sync_out);
                guard.persist_mcp_session();
            }
            if let Ok((rates, trace)) = BeloMcpLiveClient::fetch_live_market_rates(&http).await {
                let mut guard = shared_state.lock().await;
                guard.apply_live_rates(rates, trace);
            }
            let guard = shared_state.lock().await;
            guard.live_mcp.status()
        }
        Err(sync_err) => {
            let mut guard = shared_state.lock().await;
            guard.live_mcp.set_oauth_note(format!(
                "Conectado por OAuth 2.1, pero falló la lectura inicial MCP: {}",
                sync_err
            ));
            guard.live_store.record_trace(
                "mcp_sync",
                ConnectionMode::BeloMcpLive,
                "SYNC_WARN",
                0,
                "initial_sync".to_string(),
                sync_err,
            );
            guard.live_mcp.status()
        }
    }
}

#[tauri::command]
async fn start_belo_oauth(
    allow_operate: bool,
    state: State<'_, SharedAppState>,
) -> Result<OAuthStatus, String> {
    let (had_prev, http, existing_client_id, existing_redirect_uri) = {
        let mut guard = state.lock().await;
        let had_prev = guard.oauth_listener.take().map(|h| h.abort()).is_some();
        (
            had_prev,
            guard.live_mcp.http_client(),
            guard.live_mcp.client_id(),
            guard.live_mcp.registered_redirect_uri(),
        )
    };

    if had_prev {
        tokio::time::sleep(std::time::Duration::from_millis(35)).await;
    }

    let (listener, redirect_uri) = BeloMcpLiveClient::bind_loopback_listener().await?;

    let prepared = BeloMcpLiveClient::discover_and_prepare_oauth(
        http.clone(),
        existing_client_id,
        existing_redirect_uri,
        redirect_uri.clone(),
        allow_operate,
    )
    .await?;

    let expected_state = prepared.oauth_state.clone();
    let flow_redirect_uri = prepared.redirect_uri.clone();
    #[cfg(not(mobile))]
    let (token_ep, verifier, registered_cid) = (
        prepared.token_endpoint.clone(),
        prepared.pkce_verifier.clone(),
        prepared.client_id.clone().unwrap_or_default(),
    );

    let status = {
        let mut guard = state.lock().await;
        let st = guard.live_mcp.apply_prepared_oauth(prepared);
        guard.live_store.record_trace(
            "oauth_dcr_pkce",
            ConnectionMode::BeloMcpLive,
            "PREPARED",
            112,
            format!("allow_operate={} redirect={}", allow_operate, flow_redirect_uri),
            st.note.clone(),
        );

        let shared_state = Arc::clone(&*state);

        #[cfg(mobile)]
        let handle = tauri::async_runtime::spawn(async move {
            match BeloMcpLiveClient::await_loopback_code(listener, expected_state).await {
                Ok(auth_code) => {
                    let mut guard = shared_state.lock().await;
                    guard.oauth_listener = None;
                    guard.live_mcp.set_pending_auth_code(auth_code);
                    guard.live_store.record_trace(
                        "oauth_code_received",
                        ConnectionMode::BeloMcpLive,
                        "RECEIVED",
                        12,
                        "loopback_code_capture".to_string(),
                        "Código recibido; intercambiando token en primer plano.".to_string(),
                    );
                }
                Err(err) => {
                    let mut guard = shared_state.lock().await;
                    guard.oauth_listener = None;
                    guard.live_mcp.set_oauth_note(err.clone());
                    guard.live_store.record_trace(
                        "oauth_code_received",
                        ConnectionMode::BeloMcpLive,
                        "FAILED",
                        0,
                        "loopback_callback".to_string(),
                        err,
                    );
                }
            }
        });

        #[cfg(not(mobile))]
        let handle = tauri::async_runtime::spawn(async move {
            match BeloMcpLiveClient::await_loopback_and_exchange(
                listener,
                http,
                token_ep,
                registered_cid,
                flow_redirect_uri,
                verifier,
                expected_state,
            )
            .await
            {
                Ok((access_token, refresh_token)) => {
                    {
                        let mut guard = shared_state.lock().await;
                        guard.oauth_listener = None;
                    }
                    let _ = complete_oauth_and_sync(
                        &shared_state,
                        access_token,
                        refresh_token,
                        "oauth_token_exchange",
                        "grant_type=authorization_code",
                    )
                    .await;
                }
                Err(err) => {
                    let mut guard = shared_state.lock().await;
                    guard.oauth_listener = None;
                    guard.live_mcp.set_oauth_note(err.clone());
                    guard.live_store.record_trace(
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

        #[cfg(mobile)]
        let _ = http;

        guard.oauth_listener = Some(handle);
        st
    };

    Ok(status)
}

#[tauri::command]
async fn finalize_pending_belo_oauth(state: State<'_, SharedAppState>) -> Result<OAuthStatus, String> {
    let maybe_params = {
        let mut guard = state.lock().await;
        guard.live_mcp.take_pending_exchange_params()?
    };

    let Some(params) = maybe_params else {
        let guard = state.lock().await;
        return Ok(guard.live_mcp.status());
    };

    let exchange_res = BeloMcpLiveClient::exchange_authorization_code(
        params.http,
        &params.token_endpoint,
        &params.client_id,
        &params.redirect_uri,
        &params.verifier,
        &params.auth_code,
    )
    .await;

    match exchange_res {
        Ok((access_token, refresh_token)) => Ok(complete_oauth_and_sync(
            &state,
            access_token,
            refresh_token,
            "oauth_token_exchange",
            "foreground_exchange=true",
        )
        .await),
        Err(err) => {
            let mut guard = state.lock().await;
            guard.live_mcp.set_oauth_note(err.clone());
            guard.live_store.record_trace(
                "oauth_token_exchange",
                ConnectionMode::BeloMcpLive,
                "FAILED",
                0,
                "foreground_exchange=true".to_string(),
                err.clone(),
            );
            Err(err)
        }
    }
}

pub(crate) async fn sync_belo_mcp_off_lock(state: &SharedAppState) -> Result<String, String> {
    let mut client = {
        let guard = state.lock().await;
        if !guard.live_mcp.is_connected() {
            return Err("Conecta tu cuenta de Belo por OAuth primero.".to_string());
        }
        guard.live_mcp.clone()
    };

    let http_for_rates = client.http_client();
    let sync_res = client.sync_account_snapshot().await;
    match sync_res {
        Ok(out) => {
            let total = {
                let mut guard = state.lock().await;
                guard.live_mcp = client;
                guard.apply_live_sync(out);
                guard.persist_mcp_session();
                guard.active_store().total_usd_display()
            };
            if let Ok((rates, trace)) =
                BeloMcpLiveClient::fetch_live_market_rates(&http_for_rates).await
            {
                let mut guard = state.lock().await;
                guard.apply_live_rates(rates, trace);
            }
            Ok(total)
        }
        Err(err) => {
            let mut guard = state.lock().await;
            guard.live_mcp = client;
            guard.live_mcp.set_oauth_note(err.clone());
            guard.live_store.record_trace(
                "mcp_sync",
                ConnectionMode::BeloMcpLive,
                "FAILED",
                0,
                "sync_account_snapshot".to_string(),
                err.clone(),
            );
            Err(err)
        }
    }
}

pub(crate) async fn fetch_rates_off_lock(state: &SharedAppState) -> Result<(), String> {
    let http = {
        let guard = state.lock().await;
        guard.live_mcp.http_client()
    };

    let res = BeloMcpLiveClient::fetch_live_market_rates(&http).await;
    let mut guard = state.lock().await;
    let mode = guard.mode;
    match res {
        Ok((rates, trace)) => {
            guard.apply_live_rates(rates, trace);
            Ok(())
        }
        Err(err) => {
            guard.active_store_mut().record_trace(
                "belo_live_fx_rates",
                mode,
                "FAILED",
                0,
                "GET api.belo.app/public/price".to_string(),
                err.clone(),
            );
            Err(err)
        }
    }
}

pub(crate) async fn ensure_local_mcp_started(
    state: &SharedAppState,
) -> Result<LocalMcpStatus, String> {
    {
        let guard = state.lock().await;
        if guard.local_mcp.running && guard.local_mcp_handle.is_some() {
            return Ok(guard.local_mcp.status());
        }
    }

    let (listener, port) = bind_local_mcp_listener().await?;
    let shared_clone = state.clone();
    let handle = tauri::async_runtime::spawn(serve_local_mcp_loop(listener, shared_clone));

    let mut guard = state.lock().await;
    if let Some(prev) = guard.local_mcp_handle.take() {
        prev.abort();
    }
    guard.local_mcp_handle = Some(handle);
    guard.local_mcp.running = true;
    guard.local_mcp.bound_port = port;
    guard.local_mcp.note = format!(
        "Escuchando en http://127.0.0.1:{}/mcp (HTTP Streamable JSON-RPC 2.0 + Bearer token).",
        port
    );
    let mode = guard.mode;
    guard.active_store_mut().record_trace(
        "local_mcp_server_start",
        mode,
        "LISTENING",
        5,
        format!("bind=127.0.0.1:{}", port),
        "14 herramientas, 4 recursos y 2 prompts activos".to_string(),
    );
    Ok(guard.local_mcp.status())
}

pub(crate) fn stop_local_mcp_runtime(guard: &mut AppState) -> LocalMcpStatus {
    if let Some(handle) = guard.local_mcp_handle.take() {
        handle.abort();
    }
    guard.local_mcp.running = false;
    guard.local_mcp.note =
        "Servidor MCP local detenido. Ninguna IA externa puede consultar ni proponer mientras esté apagado."
            .to_string();
    let mode = guard.mode;
    guard.active_store_mut().record_trace(
        "local_mcp_server_stop",
        mode,
        "STOPPED",
        1,
        "loopback_close".to_string(),
        "Servidor detenido manualmente".to_string(),
    );
    guard.local_mcp.status()
}

#[tauri::command]
async fn sync_belo_mcp_account(
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    sync_belo_mcp_off_lock(state.inner()).await?;
    let guard = state.lock().await;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn fetch_belo_live_rates(
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    fetch_rates_off_lock(state.inner()).await?;
    let guard = state.lock().await;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn start_local_mcp_server(
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    ensure_local_mcp_started(state.inner()).await?;
    let guard = state.lock().await;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn stop_local_mcp_server(
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    stop_local_mcp_runtime(&mut guard);
    Ok(guard.snapshot())
}

#[tauri::command]
async fn set_local_mcp_scope(
    scope: LocalMcpScope,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.local_mcp.scope = scope;
    let mode = guard.mode;
    guard.active_store_mut().record_trace(
        "local_mcp_scope_update",
        mode,
        "200 OK",
        1,
        format!("scope={:?}", scope),
        match scope {
            LocalMcpScope::ReadOnly => "Modo solo lectura (sin creación de propuestas)".to_string(),
            LocalMcpScope::ProposeOnly => {
                "Modo lectura + proponer activo (OTP Belo obligatorio)".to_string()
            }
        },
    );
    Ok(guard.snapshot())
}

#[tauri::command]
async fn rotate_local_mcp_token(
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.local_mcp.rotate_token();
    let mode = guard.mode;
    guard.active_store_mut().record_trace(
        "local_mcp_token_rotate",
        mode,
        "ROTATED",
        2,
        "csprng_24B".to_string(),
        "Token Bearer anterior revocado al instante".to_string(),
    );
    Ok(guard.snapshot())
}

#[tauri::command]
async fn get_local_mcp_credentials(
    state: State<'_, SharedAppState>,
) -> Result<LocalMcpCredentials, String> {
    let guard = state.lock().await;
    Ok(guard.local_mcp.credentials())
}

#[tauri::command]
async fn disconnect_belo_oauth(
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    if let Some(h) = guard.oauth_listener.take() {
        h.abort();
    }
    guard.live_mcp.disconnect();
    guard.live_store = BeloSimulatedStore::empty_live();
    guard.mode = ConnectionMode::Simulated;
    guard.active_proposal = None;
    guard.clear_persisted_mcp_session();
    Ok(guard.snapshot())
}

#[tauri::command]
async fn create_routine(
    req: CreateRoutineRequest,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.run_create_routine(req)?;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn toggle_routine(
    routine_id: String,
    enabled: bool,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.run_toggle_routine(&routine_id, enabled)?;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn skip_routine_today(
    routine_id: String,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.run_skip_routine_today(&routine_id)?;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn delete_routine(
    routine_id: String,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    guard.run_delete_routine(&routine_id)?;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn trigger_routine(
    routine_id: String,
    force_demo: bool,
    state: State<'_, SharedAppState>,
) -> Result<RoutineTriggerResult, String> {
    let mut guard = state.lock().await;
    guard.run_trigger_routine(&routine_id, force_demo)
}

#[tauri::command]
async fn complete_belo_oauth_callback(
    callback_url: String,
    state: State<'_, SharedAppState>,
) -> Result<OAuthStatus, String> {
    let (http, token_ep, client_id, redirect_uri, verifier, expected_state) = {
        let guard = state.lock().await;
        guard.live_mcp.pending_oauth_params()?
    };

    let auth_code = parse_oauth_callback_url(&callback_url, &expected_state)?;
    let (access_token, refresh_token) = BeloMcpLiveClient::exchange_authorization_code(
        http,
        &token_ep,
        &client_id,
        &redirect_uri,
        &verifier,
        &auth_code,
    )
    .await?;

    let mut guard = state.lock().await;
    if let Some(h) = guard.oauth_listener.take() {
        h.abort();
    }
    drop(guard);
    Ok(complete_oauth_and_sync(
        &state,
        access_token,
        refresh_token,
        "oauth_deeplink_exchange",
        "grant_type=authorization_code",
    )
    .await)
}

#[tauri::command]
fn open_belo_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let valid = validate_belo_url(&url)?;
    app.opener()
        .open_url(valid.as_str(), None::<&str>)
        .map_err(|e| format!("No se pudo abrir el navegador: {}", e))
}

#[tauri::command]
async fn get_voice_status(state: State<'_, SharedAppState>) -> Result<VoiceStatus, String> {
    let guard = state.lock().await;
    Ok(guard.sol_voice.status())
}

#[tauri::command]
async fn transcribe_voice(
    audio_base64: String,
    mime_type: String,
    state: State<'_, SharedAppState>,
) -> Result<VoiceTranscriptionResult, String> {
    // Release Mutex before network I/O (async-no-lock-await)
    let client = {
        let guard = state.lock().await;
        guard.sol_voice.clone()
    };

    let result = client.transcribe_audio(&audio_base64, &mime_type).await;

    let mut guard = state.lock().await;
    let mode = guard.mode;
    match &result {
        Ok(res) => guard.active_store_mut().record_trace(
            "sol_stt_transcribe",
            mode,
            "200 OK",
            res.latency_ms,
            format!("model={} mime={}", res.model, mime_type.split(';').next().unwrap_or("audio")),
            format!("chars={}", res.transcript.chars().count()),
        ),
        Err(err) => guard.active_store_mut().record_trace(
            "sol_stt_transcribe",
            mode,
            "FAILED",
            0,
            format!("mime={}", mime_type.split(';').next().unwrap_or("audio")),
            err.clone(),
        ),
    }

    result
}

#[tauri::command]
async fn execute_voice_command(
    transcript: String,
    history: Option<Vec<AssistantHistoryMessage>>,
    state: State<'_, SharedAppState>,
) -> Result<VoiceExecutionResult, String> {
    let trimmed = transcript.trim().to_string();
    if trimmed.is_empty() {
        return Err("No se recibió texto para ejecutar el comando de voz.".to_string());
    }
    if trimmed.chars().count() > 500 {
        return Err("El comando de voz supera el máximo de 500 caracteres.".to_string());
    }
    let turn = run_assistant_turn_with_options(
        state.inner(),
        &trimmed,
        history.unwrap_or_default(),
        true,
    )
    .await?;
    Ok(VoiceExecutionResult {
        transcript: trimmed,
        category: turn.category,
        engine_used: turn.engine_used,
        provider_label: turn.provider_label,
        reply_text: turn.reply_text,
        actions_taken: turn.actions_taken,
        ui_effect: turn.ui_effect,
        snapshot: turn.snapshot,
    })
}

#[tauri::command]
async fn assistant_chat(
    message: String,
    history: Vec<AssistantHistoryMessage>,
    state: State<'_, SharedAppState>,
) -> Result<AssistantTurnResult, String> {
    run_assistant_turn(state.inner(), &message, history).await
}

#[tauri::command]
async fn get_assistant_llm_config(
    state: State<'_, SharedAppState>,
) -> Result<AssistantLlmConfigView, String> {
    let guard = state.lock().await;
    Ok(guard.assistant_llm.view())
}

#[tauri::command]
async fn save_assistant_llm_config(
    req: SaveAssistantLlmConfigRequest,
    state: State<'_, SharedAppState>,
) -> Result<DashboardSnapshot, String> {
    let mut guard = state.lock().await;
    let dir = guard.storage_dir.clone();
    guard
        .assistant_llm
        .update_and_persist(req, dir.as_deref())?;
    let mode = guard.mode;
    let label = guard.assistant_llm.view().provider_label;
    guard.active_store_mut().record_trace(
        "assistant_llm_config",
        mode,
        "SAVED",
        2,
        "llm_provider_updated".to_string(),
        label,
    );
    Ok(guard.snapshot())
}

#[tauri::command]
async fn synthesize_voice_reply(
    text: String,
    state: State<'_, SharedAppState>,
) -> Result<VoiceSpeechResult, String> {
    let client = {
        let guard = state.lock().await;
        guard.sol_voice.clone()
    };

    let result = client.synthesize_speech(&text).await;

    let mut guard = state.lock().await;
    let mode = guard.mode;
    match &result {
        Ok(res) => guard.active_store_mut().record_trace(
            "sol_tts_speak",
            mode,
            "200 OK",
            res.latency_ms,
            format!("chars={}", text.chars().count()),
            format!("audio_b64_len={}", res.audio_base64.len()),
        ),
        Err(err) => guard.active_store_mut().record_trace(
            "sol_tts_speak",
            mode,
            "FAILED",
            0,
            format!("chars={}", text.chars().count()),
            err.clone(),
        ),
    }

    result
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir().ok();
            let shared_state: SharedAppState =
                Arc::new(Mutex::new(AppState::with_storage_dir(data_dir)));
            app.manage(shared_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            health_check,
            get_dashboard_state,
            update_rules,
            toggle_panic_freeze,
            propose_action,
            propose_structured_action,
            approve_proposal,
            reject_proposal,
            simulate_income_deposit,
            set_connection_mode,
            start_belo_oauth,
            finalize_pending_belo_oauth,
            complete_belo_oauth_callback,
            sync_belo_mcp_account,
            disconnect_belo_oauth,
            fetch_belo_live_rates,
            start_local_mcp_server,
            stop_local_mcp_server,
            set_local_mcp_scope,
            rotate_local_mcp_token,
            get_local_mcp_credentials,
            open_belo_url,
            create_routine,
            toggle_routine,
            skip_routine_today,
            delete_routine,
            trigger_routine,
            get_voice_status,
            transcribe_voice,
            execute_voice_command,
            synthesize_voice_reply,
            assistant_chat,
            get_assistant_llm_config,
            save_assistant_llm_config,
        ])
        .run(tauri::generate_context!())
        .expect("error while running belo Copilot");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn voice_execution_never_executes_money_without_otp() {
        let mut app = AppState::default();
        let initial_usd = app.store.total_usd_display();

        let res = app
            .execute_voice_text("Pasá ochenta mil pesos a dólares")
            .expect("should prepare proposal via voice");
        assert_eq!(res.category, "proposal");
        assert_eq!(
            res.snapshot
                .active_proposal
                .as_ref()
                .map(|p| p.status),
            Some(ProposalStatus::AwaitingHumanApproval)
        );
        // Balances remain untouched until manual OTP approval
        assert_eq!(app.store.total_usd_display(), initial_usd);

        let approve_voice = app
            .execute_voice_text("Aprobar operación")
            .expect("should open approval dialog instead of executing");
        assert!(matches!(
            approve_voice.ui_effect,
            VoiceUiEffect::OpenApprovalDialog
        ));
        assert_eq!(
            approve_voice
                .snapshot
                .active_proposal
                .as_ref()
                .map(|p| p.status),
            Some(ProposalStatus::AwaitingHumanApproval)
        );

        let refused = app
            .execute_voice_text("Desactivá el código de Belo")
            .expect("should refuse cleanly");
        assert_eq!(refused.category, "security");
        assert!(refused.snapshot.rules.always_require_approval);
    }

    #[test]
    fn structured_action_prepares_valid_swap_and_preserves_otp_gate() {
        let mut app = AppState::default();
        let initial_usd = app.store.total_usd_display();

        app.run_propose_structured_action(StructuredActionRequest {
            kind: OperationKind::ConvertCurrency,
            source_currency: Currency::Ars,
            target_currency: Currency::Usdc,
            amount: "50000".to_string(),
            recipient_label: String::new(),
            piggy_bank_id: None,
        })
        .expect("structured swap should create awaiting proposal");

        let prop = app
            .active_proposal
            .as_ref()
            .expect("active proposal should exist");
        assert_eq!(prop.status, ProposalStatus::AwaitingHumanApproval);
        assert_eq!(prop.intent.rail, PaymentRail::InternalSwap);
        assert_eq!(app.store.total_usd_display(), initial_usd);
    }

    #[test]
    fn structured_action_blocks_over_limit_and_disabled_crypto_rail() {
        let mut app = AppState::default();

        app.run_propose_structured_action(StructuredActionRequest {
            kind: OperationKind::TransferBelotag,
            source_currency: Currency::Usdc,
            target_currency: Currency::Usdc,
            amount: "500.00".to_string(),
            recipient_label: "@sofia".to_string(),
            piggy_bank_id: None,
        })
        .expect("over-limit transfer produces blocked proposal");
        assert_eq!(
            app.active_proposal.as_ref().map(|p| p.status),
            Some(ProposalStatus::BlockedByPolicy)
        );

        app.run_propose_structured_action(StructuredActionRequest {
            kind: OperationKind::TransferCrypto,
            source_currency: Currency::Usdc,
            target_currency: Currency::Usdc,
            amount: "20".to_string(),
            recipient_label: "0x71C...9A4".to_string(),
            piggy_bank_id: None,
        })
        .expect("disabled crypto rail produces blocked proposal");
        assert_eq!(
            app.active_proposal.as_ref().map(|p| p.status),
            Some(ProposalStatus::BlockedByPolicy)
        );
    }

    #[test]
    fn routine_create_skip_and_trigger_enforces_rules_and_daily_idempotency() {
        let mut app = AppState::default();
        let routine = app
            .run_create_routine(CreateRoutineRequest {
                label: "Boleto facultad".to_string(),
                kind: OperationKind::TransferBelotag,
                source_currency: Currency::Usdc,
                target_currency: Currency::Usdc,
                amount: "6.50".to_string(),
                recipient_label: "@sofia".to_string(),
                piggy_bank_id: None,
                frequency: RoutineFrequency::Weekdays,
                time_hhmm: "07:15".to_string(),
            })
            .expect("routine creation should succeed");

        let triggered = app
            .run_trigger_routine(&routine.id, true)
            .expect("triggering routine creates approval proposal");
        assert!(!triggered.blocked);
        let prop = triggered
            .snapshot
            .active_proposal
            .expect("active proposal created by routine");
        assert_eq!(prop.status, ProposalStatus::AwaitingHumanApproval);

        // Execute proposal manually (simulating confirmed Belo OTP)
        let mut rules_clone = app.rules.clone();
        app.store
            .execute_approved(&prop, &mut rules_clone, app.mode)
            .expect("approved routine should execute once");
        app.rules = rules_clone;

        // Re-triggering same routine on the same day must be blocked by daily idempotency
        let second = app
            .run_trigger_routine(&routine.id, true)
            .expect("second trigger evaluates policy cleanly");
        assert!(second.blocked);

        // Skipping marks today as skipped and blocks non-forced runs
        app.run_skip_routine_today(&routine.id)
            .expect("skip should succeed");
        assert!(app.run_trigger_routine(&routine.id, false).is_err());
    }

    #[test]
    fn voice_creates_scheduled_routine_from_spanish_prompt() {
        let mut app = AppState::default();
        let initial_count = app.routines.len();
        let res = app
            .execute_voice_text("Todos los lunes a viernes a las 7 pasale 5 dólares a @sofia para pasajes")
            .expect("voice should create routine");
        assert_eq!(res.category, "routine");
        assert_eq!(res.snapshot.routines.len(), initial_count + 1);
        assert_eq!(res.snapshot.routines[0].frequency, RoutineFrequency::Weekdays);
        assert_eq!(res.snapshot.routines[0].time_hhmm, "07:00");
        assert_eq!(res.snapshot.routines[0].recipient_label, "@sofia");
    }

    #[test]
    fn live_mode_isolation_never_leaks_demo_balances_into_belo_mcp() {
        let mut app = AppState::default();
        assert_ne!(app.snapshot().total_usd_display, "0.00");

        app.mode = ConnectionMode::BeloMcpLive;
        let live_snap = app.snapshot();
        assert_eq!(live_snap.total_usd_display, "0.00");
        assert!(live_snap.piggy_banks.is_empty());
        assert!(live_snap.audit_log.is_empty());
        assert!(app.run_simulate_income_deposit().is_err());
    }

    #[test]
    fn session_persistence_roundtrip_restores_live_mode_and_disconnect_clears() {
        let temp_dir = std::env::temp_dir().join(format!("belo_app_sess_{}", Uuid::new_v4()));
        {
            let mut app = AppState::with_storage_dir(Some(temp_dir.clone()));
            app.live_mcp.set_authenticated(
                "persisted_token_abc".to_string(),
                Some("persisted_refresh_xyz".to_string()),
            );
            app.mode = ConnectionMode::BeloMcpLive;
            app.persist_mcp_session();
        }

        let restored = AppState::with_storage_dir(Some(temp_dir.clone()));
        assert_eq!(restored.mode, ConnectionMode::BeloMcpLive);
        assert!(restored.live_mcp.is_connected());
        assert_eq!(restored.snapshot().total_usd_display, "0.00");

        restored.clear_persisted_mcp_session();
        let after_clear = AppState::with_storage_dir(Some(temp_dir.clone()));
        assert_eq!(after_clear.mode, ConnectionMode::Simulated);
        assert!(!after_clear.live_mcp.is_connected());

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn voice_market_rates_query_uses_live_belo_rates_with_zero_balance() {
        use crate::domain::MarketRateItem;
        let mut app = AppState {
            mode: ConnectionMode::BeloMcpLive,
            ..Default::default()
        };
        assert_eq!(app.snapshot().total_usd_display, "0.00");

        let sample_rates = LiveMarketRates {
            fetched_at: Utc::now(),
            source_label: "Belo en vivo (api.belo.app)".to_string(),
            is_live: true,
            rates: vec![
                MarketRateItem {
                    pair_code: "USDC/ARS".to_string(),
                    label: "Dólar digital".to_string(),
                    quote_currency: "ARS".to_string(),
                    bid: dec!(1728.68),
                    ask: dec!(1753.94),
                    spread_percent: dec!(1.44),
                },
                MarketRateItem {
                    pair_code: "BRL/ARS".to_string(),
                    label: "Real Pix".to_string(),
                    quote_currency: "ARS".to_string(),
                    bid: dec!(306.19),
                    ask: dec!(321.51),
                    spread_percent: dec!(4.76),
                },
            ],
        };
        let trace = McpTraceEntry {
            id: "tr-fx-test".to_string(),
            timestamp: Utc::now(),
            tool_name: "belo_live_fx_rates".to_string(),
            mode: ConnectionMode::BeloMcpLive,
            status: "200 OK".to_string(),
            latency_ms: 44,
            request_summary: "GET api.belo.app/public/price".to_string(),
            response_summary: "USDC/ARS ask=1753.94".to_string(),
        };
        app.apply_live_rates(sample_rates, trace);

        let res = app
            .execute_voice_text("¿A cuánto está el dólar en Belo?")
            .expect("voice rate query should succeed even with $0 balance");
        assert_eq!(res.category, "query");
        assert!(res.reply_text.contains("1754 pesos"));
        assert!(res.reply_text.contains("322 pesos"));
        assert_eq!(res.snapshot.total_usd_display, "0.00");
        assert!(res.snapshot.live_rates.is_some());
    }

    #[tokio::test]
    async fn approve_proposal_blocks_arbitrary_otp_in_live_mcp_mode() {
        let mut app = AppState {
            mode: ConnectionMode::BeloMcpLive,
            ..Default::default()
        };
        if let Some(usdc) = app
            .live_store
            .balances
            .iter_mut()
            .find(|b| b.currency == Currency::Usdc)
        {
            usdc.amount = dec!(500.00);
            usdc.usd_equivalent = dec!(500.00);
        }
        app.run_propose_structured_action(StructuredActionRequest {
            kind: OperationKind::TransferBelotag,
            source_currency: Currency::Usdc,
            target_currency: Currency::Usdc,
            amount: "10".to_string(),
            recipient_label: "Lucas (Hermano)".to_string(),
            piggy_bank_id: None,
        })
        .expect("should build live proposal awaiting portal approval");

        let prop_id = app
            .active_proposal
            .as_ref()
            .expect("proposal present")
            .id
            .clone();
        let state = Arc::new(Mutex::new(app));

        let err = execute_approve_proposal(&state, &prop_id, "000000")
            .await
            .expect_err("live MCP mode must fail closed against arbitrary local 6-digit OTP");
        assert!(err.contains("app.belo.app"));

        let guard = state.lock().await;
        assert_eq!(
            guard
                .active_proposal
                .as_ref()
                .map(|p| p.status),
            Some(ProposalStatus::AwaitingHumanApproval)
        );
    }
}
