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

export interface OAuthStatus {
  mcpUrl: string;
  connected: boolean;
  clientIdRegistered: boolean;
  grantedScopes: string[];
  authorizationUrl?: string | null;
  note: string;
}

export interface DashboardSnapshot {
  mode: ConnectionMode;
  totalUsdDisplay: string;
  balances: AccountBalance[];
  piggyBanks: PiggyBank[];
  contacts: Contact[];
  rules: RuleSet;
  activeProposal?: ActionProposal | null;
  auditLog: AuditEntry[];
  mcpTraces: McpTraceEntry[];
  oauthStatus: OAuthStatus;
}
