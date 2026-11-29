use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use rust_decimal_macros::dec;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Currency {
    Ars,
    Usdc,
    Usdt,
    Brl,
    Btc,
    Eth,
}

impl Currency {
    pub fn code(&self) -> &'static str {
        match self {
            Currency::Ars => "ARS",
            Currency::Usdc => "USDC",
            Currency::Usdt => "USDT",
            Currency::Brl => "BRL",
            Currency::Btc => "BTC",
            Currency::Eth => "ETH",
        }
    }

    pub fn simple_name(&self) -> &'static str {
        match self {
            Currency::Ars => "Pesos argentinos",
            Currency::Usdc => "Dólares digitales (USDC)",
            Currency::Usdt => "Dólares digitales (USDT)",
            Currency::Brl => "Reales para Pix",
            Currency::Btc => "Bitcoin",
            Currency::Eth => "Ethereum",
        }
    }

    #[allow(dead_code)]
    pub fn approx_usd_rate(&self) -> Decimal {
        match self {
            Currency::Usdc | Currency::Usdt => dec!(1.0),
            Currency::Ars => dec!(0.0008474576), // 1 USD ~ 1,180 ARS
            Currency::Brl => dec!(0.1739130435), // 1 USD ~ 5.75 BRL
            Currency::Btc => dec!(92000.0),
            Currency::Eth => dec!(3100.0),
        }
    }

    /// Checked conversion to USD equivalent to prevent arithmetic overflow panics.
    pub fn to_usd_checked(self, amount: Decimal) -> Option<Decimal> {
        let converted = match self {
            Currency::Usdc | Currency::Usdt => Some(amount),
            Currency::Ars => amount.checked_div(dec!(1180)),
            Currency::Brl => amount.checked_div(dec!(5.75)),
            Currency::Btc => amount.checked_mul(dec!(92000)),
            Currency::Eth => amount.checked_mul(dec!(3100)),
        }?;
        Some(converted.round_dp(2))
    }

    pub fn to_usd(self, amount: Decimal) -> Decimal {
        self.to_usd_checked(amount).unwrap_or(Decimal::MAX)
    }

    #[allow(dead_code)]
    pub fn from_str_loose(raw: &str) -> Option<Self> {
        match raw.trim().to_uppercase().as_str() {
            "ARS" => Some(Currency::Ars),
            "USDC" => Some(Currency::Usdc),
            "USDT" => Some(Currency::Usdt),
            "BRL" => Some(Currency::Brl),
            "BTC" => Some(Currency::Btc),
            "ETH" => Some(Currency::Eth),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PaymentRail {
    InternalSwap,
    PiggyBank,
    Belotag,
    CvuAlias,
    Pix,
    Crypto,
}

impl PaymentRail {
    pub fn label(&self) -> &'static str {
        match self {
            PaymentRail::InternalSwap => "Cambio interno Belo",
            PaymentRail::PiggyBank => "Alcancía con rendimiento",
            PaymentRail::Belotag => "Transferencia @belotag",
            PaymentRail::CvuAlias => "CVU / CBU / Alias",
            PaymentRail::Pix => "Retiro por Pix (Brasil)",
            PaymentRail::Crypto => "Red Cripto on-chain",
        }
    }

    pub fn is_external(&self) -> bool {
        matches!(
            self,
            PaymentRail::Belotag
                | PaymentRail::CvuAlias
                | PaymentRail::Pix
                | PaymentRail::Crypto
        )
    }

    pub fn from_str_loose(raw: &str) -> Option<Self> {
        let norm = raw.trim().to_lowercase();
        match norm.as_str() {
            "internalswap" | "internal_swap" | "swap" | "cambio" | "cambios" => {
                Some(PaymentRail::InternalSwap)
            }
            "piggybank" | "piggy_bank" | "piggy" | "alcancia" | "alcancía" => {
                Some(PaymentRail::PiggyBank)
            }
            "belotag" | "@belotag" | "tag" => Some(PaymentRail::Belotag),
            "cvualias" | "cvu_alias" | "cvu" | "cbu" | "alias" => Some(PaymentRail::CvuAlias),
            "pix" | "brasil" => Some(PaymentRail::Pix),
            "crypto" | "cripto" | "onchain" | "on-chain" => Some(PaymentRail::Crypto),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConnectionMode {
    Simulated,
    BeloMcpLive,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountBalance {
    pub currency: Currency,
    pub simple_label: String,
    pub helper_text: String,
    #[serde(with = "rust_decimal::serde::str")]
    pub amount: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub usd_equivalent: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PiggyBank {
    pub id: String,
    pub name: String,
    pub currency: Currency,
    #[serde(with = "rust_decimal::serde::str")]
    pub balance: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub goal: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub annual_yield_percent: Decimal,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Contact {
    pub id: String,
    pub name: String,
    pub handle: String,
    pub rail: PaymentRail,
    pub trusted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleSet {
    #[serde(with = "rust_decimal::serde::str")]
    pub per_tx_limit_usd: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub daily_limit_usd: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub daily_spent_usd: Decimal,
    pub always_require_approval: bool,
    pub auto_save_on_income: bool,
    pub auto_save_percent: u8,
    #[serde(with = "rust_decimal::serde::str")]
    pub max_fee_percent: Decimal,
    pub trusted_contacts_only: bool,
    pub panic_frozen: bool,
    pub allowed_rails: Vec<PaymentRail>,
    pub allowed_currencies: Vec<Currency>,
}

impl Default for RuleSet {
    fn default() -> Self {
        Self {
            per_tx_limit_usd: dec!(150.00),
            daily_limit_usd: dec!(300.00),
            daily_spent_usd: dec!(0.00),
            always_require_approval: true,
            auto_save_on_income: true,
            auto_save_percent: 20,
            max_fee_percent: dec!(1.50),
            trusted_contacts_only: false,
            panic_frozen: false,
            // Crypto rail is OFF by default for beginner safety; unlocked in Apartado Pro
            allowed_rails: vec![
                PaymentRail::InternalSwap,
                PaymentRail::PiggyBank,
                PaymentRail::Belotag,
                PaymentRail::CvuAlias,
                PaymentRail::Pix,
            ],
            allowed_currencies: vec![Currency::Ars, Currency::Usdc, Currency::Brl],
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleUpdateRequest {
    pub per_tx_limit_usd: Option<String>,
    pub daily_limit_usd: Option<String>,
    pub always_require_approval: Option<bool>,
    pub auto_save_on_income: Option<bool>,
    pub auto_save_percent: Option<u8>,
    pub max_fee_percent: Option<String>,
    pub trusted_contacts_only: Option<bool>,
    pub panic_frozen: Option<bool>,
    pub allowed_rails: Option<Vec<PaymentRail>>,
    pub allowed_currencies: Option<Vec<Currency>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StructuredActionRequest {
    pub kind: OperationKind,
    pub source_currency: Currency,
    pub target_currency: Currency,
    pub amount: String,
    pub recipient_label: String,
    pub piggy_bank_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OperationKind {
    ConvertCurrency,
    FundPiggyBank,
    TransferBelotag,
    TransferCvu,
    WithdrawPix,
    TransferCrypto,
    SimulateSalaryDeposit,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionIntent {
    pub idempotency_key: String,
    pub kind: OperationKind,
    pub rail: PaymentRail,
    pub source_currency: Currency,
    pub target_currency: Currency,
    #[serde(with = "rust_decimal::serde::str")]
    pub source_amount: Decimal,
    pub recipient_label: String,
    pub piggy_bank_id: Option<String>,
    pub original_prompt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BeloQuote {
    pub quote_id: String,
    pub source_currency: Currency,
    pub target_currency: Currency,
    #[serde(with = "rust_decimal::serde::str")]
    pub source_amount: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub target_amount: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub usd_equivalent: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub exchange_rate_display: Decimal,
    pub rate_label: String,
    #[serde(with = "rust_decimal::serde::str")]
    pub fee_amount_source: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub fee_percent: Decimal,
    pub approval_url: String,
    pub expires_at: DateTime<Utc>,
    pub demo_otp_code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyCheckItem {
    pub code: String,
    pub label: String,
    pub passed: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PolicyVerdict {
    NeedsHumanApproval,
    Blocked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProposalStatus {
    AwaitingHumanApproval,
    BlockedByPolicy,
    Executed,
    RejectedByUser,
    Expired,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionProposal {
    pub id: String,
    pub intent: ActionIntent,
    pub quote: BeloQuote,
    pub verdict: PolicyVerdict,
    pub status: ProposalStatus,
    pub checks: Vec<PolicyCheckItem>,
    pub blocked_reason: Option<String>,
    pub plain_title: String,
    pub plain_explanation: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpTraceEntry {
    pub id: String,
    pub timestamp: DateTime<Utc>,
    pub tool_name: String,
    pub mode: ConnectionMode,
    pub status: String,
    pub latency_ms: u64,
    pub request_summary: String,
    pub response_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEntry {
    pub id: String,
    pub idempotency_key: String,
    pub timestamp: DateTime<Utc>,
    pub action_title: String,
    pub status: ProposalStatus,
    pub amount_display: String,
    pub fee_display: String,
    pub plain_explanation: String,
    pub rule_summary: String,
    pub approval_method: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RoutineFrequency {
    Daily,
    Weekdays,
    Weekly,
}

impl RoutineFrequency {
    pub fn short_label(&self) -> &'static str {
        match self {
            RoutineFrequency::Daily => "Todos los días",
            RoutineFrequency::Weekdays => "Lun–Vie",
            RoutineFrequency::Weekly => "Semanal",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledRoutine {
    pub id: String,
    pub label: String,
    pub kind: OperationKind,
    pub source_currency: Currency,
    pub target_currency: Currency,
    #[serde(with = "rust_decimal::serde::str")]
    pub amount: Decimal,
    pub recipient_label: String,
    pub piggy_bank_id: Option<String>,
    pub frequency: RoutineFrequency,
    pub time_hhmm: String,
    pub enabled: bool,
    pub require_push_confirmation: bool,
    pub last_triggered_date: Option<String>,
    pub skipped_date: Option<String>,
    pub next_run_label: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateRoutineRequest {
    pub label: String,
    pub kind: OperationKind,
    pub source_currency: Currency,
    pub target_currency: Currency,
    pub amount: String,
    pub recipient_label: String,
    pub piggy_bank_id: Option<String>,
    pub frequency: RoutineFrequency,
    pub time_hhmm: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineTriggerResult {
    pub routine_id: String,
    pub notification_title: String,
    pub notification_body: String,
    pub blocked: bool,
    pub snapshot: DashboardSnapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthStatus {
    pub mcp_url: String,
    pub connected: bool,
    pub client_id_registered: bool,
    pub pending_exchange: bool,
    pub granted_scopes: Vec<String>,
    pub authorization_url: Option<String>,
    pub last_synced_at: Option<String>,
    pub discovered_tools: Vec<String>,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketRateItem {
    pub pair_code: String,
    pub label: String,
    pub quote_currency: String,
    #[serde(with = "rust_decimal::serde::str")]
    pub bid: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub ask: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub spread_percent: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveMarketRates {
    pub fetched_at: DateTime<Utc>,
    pub source_label: String,
    pub is_live: bool,
    pub rates: Vec<MarketRateItem>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LocalMcpScope {
    ReadOnly,
    ProposeOnly,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMcpStatus {
    pub running: bool,
    pub endpoint_url: String,
    pub scope: LocalMcpScope,
    pub token_preview: String,
    pub tool_count: usize,
    pub resource_count: usize,
    pub prompt_count: usize,
    pub requests_served: u64,
    pub last_client_name: Option<String>,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMcpCredentials {
    pub endpoint_url: String,
    pub bearer_token: String,
    pub claude_config_json: String,
    pub curl_example: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssistantLlmProvider {
    RustOnly,
    Gemini,
    OpenAiCompatible,
}

impl AssistantLlmProvider {
    pub fn display_name(&self) -> &'static str {
        match self {
            AssistantLlmProvider::RustOnly => "Modo sin conexión",
            AssistantLlmProvider::Gemini => "Proveedor Google AI",
            AssistantLlmProvider::OpenAiCompatible => "Proveedor compatible OpenAI",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantLlmConfigView {
    pub provider: AssistantLlmProvider,
    pub model: String,
    pub fallback_models: Vec<String>,
    pub base_url: String,
    pub configured: bool,
    pub api_key_preview: Option<String>,
    pub provider_label: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAssistantLlmConfigRequest {
    pub provider: AssistantLlmProvider,
    pub model: String,
    #[serde(default)]
    pub fallback_models: Option<Vec<String>>,
    pub base_url: String,
    pub api_key: Option<String>,
    #[serde(default)]
    pub clear_api_key: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantHistoryMessage {
    pub role: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AssistantActionRecord {
    pub tool: String,
    pub label: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum VoiceUiEffect {
    None,
    SetViewMode { mode: String },
    SetTheme { dark: bool },
    ToggleTheme,
    OpenConnectDialog,
    OpenApprovalDialog,
    OpenRoutineDialog,
    OpenMoveMoneyDialog { tab: String },
    CloseDialogs,
    HighlightProposal,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantTurnResult {
    pub reply_text: String,
    pub category: String,
    pub engine_used: String,
    pub provider_label: String,
    pub actions_taken: Vec<AssistantActionRecord>,
    pub ui_effect: VoiceUiEffect,
    pub snapshot: DashboardSnapshot,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineForecastItem {
    pub routine_id: String,
    pub label: String,
    pub frequency: RoutineFrequency,
    pub scheduled_runs: u32,
    pub per_run_amount: String,
    pub source_currency: Currency,
    pub projected_usd: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutinesForecastSummary {
    pub horizon_days: u32,
    pub available_liquid_usd: String,
    pub total_projected_usd: String,
    pub covered: bool,
    pub shortfall_usd: String,
    pub daily_limit_usd: String,
    pub routines: Vec<RoutineForecastItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardSnapshot {
    pub mode: ConnectionMode,
    pub total_usd_display: String,
    pub balances: Vec<AccountBalance>,
    pub piggy_banks: Vec<PiggyBank>,
    pub contacts: Vec<Contact>,
    pub rules: RuleSet,
    pub active_proposal: Option<ActionProposal>,
    pub routines: Vec<ScheduledRoutine>,
    pub audit_log: Vec<AuditEntry>,
    pub mcp_traces: Vec<McpTraceEntry>,
    pub oauth_status: OAuthStatus,
    pub live_rates: Option<LiveMarketRates>,
    pub local_mcp_status: LocalMcpStatus,
    pub assistant_llm: AssistantLlmConfigView,
}
