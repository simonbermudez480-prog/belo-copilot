export type Currency = "ARS" | "USDC" | "USDT" | "BRL" | "BTC" | "ETH";

export type PaymentRail =
  | "internalSwap"
  | "piggyBank"
  | "belotag"
  | "cvuAlias"
  | "pix"
  | "crypto";

export type ConnectionMode = "simulated" | "beloMcpLive";

export type OperationKind =
  | "convertCurrency"
  | "fundPiggyBank"
  | "transferBelotag"
  | "transferCvu"
  | "withdrawPix"
  | "transferCrypto"
  | "simulateSalaryDeposit";

export type PolicyVerdict = "needsHumanApproval" | "blocked";

export type ProposalStatus =
  | "awaitingHumanApproval"
  | "blockedByPolicy"
  | "executed"
  | "rejectedByUser"
  | "expired";

export interface AccountBalance {
  currency: Currency;
  simpleLabel: string;
  helperText: string;
  amount: string;
  usdEquivalent: string;
}

export interface PiggyBank {
  id: string;
  name: string;
  currency: Currency;
  balance: string;
  goal: string;
  annualYieldPercent: string;
  description: string;
}

export interface Contact {
  id: string;
  name: string;
  handle: string;
  rail: PaymentRail;
  trusted: boolean;
}

export interface RuleSet {
  perTxLimitUsd: string;
  dailyLimitUsd: string;
  dailySpentUsd: string;
  alwaysRequireApproval: boolean;
  autoSaveOnIncome: boolean;
  autoSavePercent: number;
  maxFeePercent: string;
  trustedContactsOnly: boolean;
  panicFrozen: boolean;
  allowedRails: PaymentRail[];
  allowedCurrencies: Currency[];
}

export interface RuleUpdateRequest {
  perTxLimitUsd?: string;
  dailyLimitUsd?: string;
  alwaysRequireApproval?: boolean;
  autoSaveOnIncome?: boolean;
  autoSavePercent?: number;
  maxFeePercent?: string;
  trustedContactsOnly?: boolean;
  panicFrozen?: boolean;
  allowedRails?: PaymentRail[];
  allowedCurrencies?: Currency[];
}

export interface StructuredActionRequest {
  kind: OperationKind;
  sourceCurrency: Currency;
  targetCurrency: Currency;
  amount: string;
  recipientLabel: string;
  piggyBankId?: string | null;
}

export interface ActionIntent {
  idempotencyKey: string;
  kind: OperationKind;
  rail: PaymentRail;
  sourceCurrency: Currency;
  targetCurrency: Currency;
  sourceAmount: string;
  recipientLabel: string;
  piggyBankId?: string | null;
  originalPrompt: string;
}

export interface BeloQuote {
  quoteId: string;
  sourceCurrency: Currency;
  targetCurrency: Currency;
  sourceAmount: string;
  targetAmount: string;
  usdEquivalent: string;
  exchangeRateDisplay: string;
  rateLabel: string;
  feeAmountSource: string;
  feePercent: string;
  approvalUrl: string;
  expiresAt: string;
  demoOtpCode: string;
}

export interface PolicyCheckItem {
  code: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface ActionProposal {
  id: string;
  intent: ActionIntent;
  quote: BeloQuote;
  verdict: PolicyVerdict;
  status: ProposalStatus;
  checks: PolicyCheckItem[];
  blockedReason?: string | null;
  plainTitle: string;
  plainExplanation: string;
  createdAt: string;
}

export interface McpTraceEntry {
  id: string;
  timestamp: string;
  toolName: string;
  mode: ConnectionMode;
  status: string;
  latencyMs: number;
  requestSummary: string;
  responseSummary: string;
}

export interface AuditEntry {
  id: string;
  idempotencyKey: string;
  timestamp: string;
  actionTitle: string;
  status: ProposalStatus;
  amountDisplay: string;
  feeDisplay: string;
  plainExplanation: string;
  ruleSummary: string;
  approvalMethod: string;
}

export type RoutineFrequency = "daily" | "weekdays" | "weekly";

export interface ScheduledRoutine {
  id: string;
  label: string;
  kind: OperationKind;
  sourceCurrency: Currency;
  targetCurrency: Currency;
  amount: string;
  recipientLabel: string;
  piggyBankId?: string | null;
  frequency: RoutineFrequency;
  timeHhmm: string;
  enabled: boolean;
  requirePushConfirmation: boolean;
  lastTriggeredDate?: string | null;
  skippedDate?: string | null;
  nextRunLabel: string;
}

export interface CreateRoutineRequest {
  label: string;
  kind: OperationKind;
  sourceCurrency: Currency;
  targetCurrency: Currency;
  amount: string;
  recipientLabel: string;
  piggyBankId?: string | null;
  frequency: RoutineFrequency;
  timeHhmm: string;
}

export interface RoutineTriggerResult {
  routineId: string;
  notificationTitle: string;
  notificationBody: string;
  blocked: boolean;
  snapshot: DashboardSnapshot;
}

export interface OAuthStatus {
  mcpUrl: string;
  connected: boolean;
  clientIdRegistered: boolean;
  pendingExchange: boolean;
  grantedScopes: string[];
  authorizationUrl?: string | null;
  lastSyncedAt?: string | null;
  discoveredTools: string[];
  note: string;
}

export interface MarketRateItem {
  pairCode: string;
  label: string;
  quoteCurrency: string;
  bid: string;
  ask: string;
  spreadPercent: string;
}

export interface LiveMarketRates {
  fetchedAt: string;
  sourceLabel: string;
  isLive: boolean;
  rates: MarketRateItem[];
}

export type LocalMcpScope = "readOnly" | "proposeOnly";

export interface LocalMcpStatus {
  running: boolean;
  endpointUrl: string;
  scope: LocalMcpScope;
  tokenPreview: string;
  toolCount: number;
  resourceCount: number;
  promptCount: number;
  requestsServed: number;
  lastClientName?: string | null;
  note: string;
}

export interface LocalMcpCredentials {
  endpointUrl: string;
  bearerToken: string;
  claudeConfigJson: string;
  curlExample: string;
}

export type AssistantLlmProvider =
  | "rustOnly"
  | "gemini"
  | "openAiCompatible";

export interface AssistantLlmConfigView {
  provider: AssistantLlmProvider;
  model: string;
  fallbackModels: string[];
  baseUrl: string;
  configured: boolean;
  apiKeyPreview?: string | null;
  providerLabel: string;
}

export interface SaveAssistantLlmConfigRequest {
  provider: AssistantLlmProvider;
  model: string;
  fallbackModels?: string[];
  baseUrl: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
}

export interface AssistantHistoryMessage {
  role: "user" | "assistant";
  text: string;
}

export interface AssistantActionRecord {
  tool: string;
  label: string;
  status: "ok" | "blocked" | "needsApproval" | "info";
}

export interface AssistantTurnResult {
  replyText: string;
  category: string;
  engineUsed: "llmToolCalling" | "rustDeterministic" | "rustFallback";
  providerLabel: string;
  actionsTaken: AssistantActionRecord[];
  uiEffect: VoiceUiEffect;
  snapshot: DashboardSnapshot;
}

export interface DashboardSnapshot {
  mode: ConnectionMode;
  totalUsdDisplay: string;
  balances: AccountBalance[];
  piggyBanks: PiggyBank[];
  contacts: Contact[];
  rules: RuleSet;
  activeProposal?: ActionProposal | null;
  routines: ScheduledRoutine[];
  auditLog: AuditEntry[];
  mcpTraces: McpTraceEntry[];
  oauthStatus: OAuthStatus;
  liveRates?: LiveMarketRates | null;
  localMcpStatus: LocalMcpStatus;
  assistantLlm: AssistantLlmConfigView;
}

export interface VoiceStatus {
  configured: boolean;
  provider: string;
  sttModel: string;
  ttsEnabled: boolean;
  holdShortcut: string;
}

export interface VoiceTranscriptionResult {
  transcript: string;
  language: string;
  model: string;
  latencyMs: number;
}

export interface VoiceSpeechResult {
  audioBase64: string;
  mimeType: string;
  latencyMs: number;
}

export type VoiceUiEffect =
  | { type: "none" }
  | { type: "setViewMode"; mode: "simple" | "pro" }
  | { type: "setTheme"; dark: boolean }
  | { type: "toggleTheme" }
  | { type: "openConnectDialog" }
  | { type: "openApprovalDialog" }
  | { type: "openRoutineDialog" }
  | { type: "openMoveMoneyDialog"; tab: string }
  | { type: "closeDialogs" }
  | { type: "highlightProposal" };

export interface VoiceExecutionResult {
  transcript: string;
  category: string;
  engineUsed: "llmToolCalling" | "rustDeterministic" | "rustFallback";
  providerLabel: string;
  replyText: string;
  actionsTaken: AssistantActionRecord[];
  uiEffect: VoiceUiEffect;
  snapshot: DashboardSnapshot;
}
