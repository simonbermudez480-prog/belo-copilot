import type {
  AccountBalance,
  ActionIntent,
  ActionProposal,
  AssistantActionRecord,
  AssistantHistoryMessage,
  AssistantLlmConfigView,
  AssistantTurnResult,
  AuditEntry,
  BeloQuote,
  ConnectionMode,
  Contact,
  CreateRoutineRequest,
  Currency,
  DashboardSnapshot,
  LiveMarketRates,
  LocalMcpCredentials,
  LocalMcpScope,
  LocalMcpStatus,
  McpTraceEntry,
  OAuthStatus,
  OperationKind,
  PaymentRail,
  PiggyBank,
  PolicyCheckItem,
  PolicyVerdict,
  ProposalStatus,
  RoutineFrequency,
  RoutineTriggerResult,
  RuleSet,
  RuleUpdateRequest,
  SaveAssistantLlmConfigRequest,
  ScheduledRoutine,
  StructuredActionRequest,
  VoiceExecutionResult,
  VoiceSpeechResult,
  VoiceStatus,
  VoiceTranscriptionResult,
  VoiceUiEffect,
} from "@/types/belo";

const DEMO_OTP = "482910";
const BELO_MCP_URL = "https://b2b.belo.app/mcp";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function toFixed2(n: number): string {
  return round2(n).toFixed(2);
}

function toUsd(currency: Currency, amount: number): number {
  switch (currency) {
    case "USDC":
    case "USDT":
      return round2(amount);
    case "ARS":
      return round2(amount / 1180);
    case "BRL":
      return round2(amount / 5.75);
    case "BTC":
      return round2(amount * 92000);
    case "ETH":
      return round2(amount * 3100);
  }
}

function currencySimpleName(currency: Currency): string {
  switch (currency) {
    case "ARS":
      return "Pesos argentinos";
    case "USDC":
      return "Dólares digitales (USDC)";
    case "USDT":
      return "Dólares digitales (USDT)";
    case "BRL":
      return "Reales para Pix";
    case "BTC":
      return "Bitcoin";
    case "ETH":
      return "Ethereum";
  }
}

function railDisplayName(rail: PaymentRail): string {
  switch (rail) {
    case "internalSwap":
      return "Cambio interno Belo";
    case "piggyBank":
      return "Alcancía con rendimiento";
    case "belotag":
      return "Transferencia @belotag";
    case "cvuAlias":
      return "CVU / CBU / Alias";
    case "pix":
      return "Retiro por Pix (Brasil)";
    case "crypto":
      return "Red Cripto on-chain";
  }
}

function isExternalRail(rail: PaymentRail): boolean {
  return (
    rail === "belotag" ||
    rail === "cvuAlias" ||
    rail === "pix" ||
    rail === "crypto"
  );
}

function shortId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function todayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function frequencyShortLabel(freq: RoutineFrequency): string {
  switch (freq) {
    case "daily":
      return "Todos los días";
    case "weekdays":
      return "Lun–Vie";
    case "weekly":
      return "Semanal";
  }
}

function formatRoutineNextLabel(
  freq: RoutineFrequency,
  timeHhmm: string,
  enabled: boolean,
  skippedToday: boolean,
  triggeredToday: boolean
): string {
  if (!enabled) return "Pausada";
  if (skippedToday) return `Omitida hoy · ${frequencyShortLabel(freq)} ${timeHhmm}`;
  if (triggeredToday) return `Notificada hoy · ${frequencyShortLabel(freq)} ${timeHhmm}`;
  return `${frequencyShortLabel(freq)} · ${timeHhmm} hs`;
}

function validateHhmm(raw: string): string {
  const parts = raw.trim().split(":");
  if (parts.length !== 2) throw new Error("Formato de hora inválido. Usa HH:MM.");
  const h = Number.parseInt(parts[0], 10);
  const m = Number.parseInt(parts[1], 10);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    throw new Error("La hora debe estar entre 00:00 y 23:59.");
  }
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function buildStructuredIntent(
  idempotencyKey: string,
  kind: OperationKind,
  sourceCurrency: Currency,
  targetCurrency: Currency,
  sourceAmount: string,
  recipientLabel: string,
  piggyBankId: string | null | undefined,
  originPrefix: string
): ActionIntent {
  const trimmedRecipient = recipientLabel.trim();
  if (trimmedRecipient.length > 64) {
    throw new Error("El destinatario supera el máximo de 64 caracteres.");
  }
  switch (kind) {
    case "convertCurrency":
      if (sourceCurrency === targetCurrency) {
        throw new Error("Elige dos monedas distintas para cambiar.");
      }
      return {
        idempotencyKey,
        kind,
        rail: "internalSwap",
        sourceCurrency,
        targetCurrency,
        sourceAmount,
        recipientLabel: `Cuenta ${currencySimpleName(targetCurrency)}`,
        piggyBankId: null,
        originalPrompt: `${originPrefix}: Cambiar ${sourceAmount} ${sourceCurrency} a ${targetCurrency}`,
      };
    case "fundPiggyBank": {
      const pb = state.piggyBanks.find((p) => p.id === piggyBankId) ?? state.piggyBanks[0];
      return {
        idempotencyKey,
        kind,
        rail: "piggyBank",
        sourceCurrency,
        targetCurrency: "USDC",
        sourceAmount,
        recipientLabel: pb.name,
        piggyBankId: pb.id,
        originalPrompt: `${originPrefix}: Guardar ${sourceAmount} ${sourceCurrency} en «${pb.name}»`,
      };
    }
    case "transferBelotag":
      if (!trimmedRecipient) throw new Error("Ingresa el @belotag de destino.");
      return {
        idempotencyKey,
        kind,
        rail: "belotag",
        sourceCurrency,
        targetCurrency: sourceCurrency,
        sourceAmount,
        recipientLabel: trimmedRecipient,
        piggyBankId: null,
        originalPrompt: `${originPrefix}: Enviar ${sourceAmount} ${sourceCurrency} a ${trimmedRecipient}`,
      };
    case "transferCvu":
      if (!trimmedRecipient) throw new Error("Ingresa el alias, CVU o CBU de destino.");
      return {
        idempotencyKey,
        kind,
        rail: "cvuAlias",
        sourceCurrency,
        targetCurrency: sourceCurrency,
        sourceAmount,
        recipientLabel: trimmedRecipient,
        piggyBankId: null,
        originalPrompt: `${originPrefix}: Transferir ${sourceAmount} ${sourceCurrency} a ${trimmedRecipient}`,
      };
    case "withdrawPix":
      if (!trimmedRecipient) throw new Error("Ingresa la clave Pix o comercio destino.");
      return {
        idempotencyKey,
        kind,
        rail: "pix",
        sourceCurrency,
        targetCurrency: "BRL",
        sourceAmount,
        recipientLabel: trimmedRecipient,
        piggyBankId: null,
        originalPrompt: `${originPrefix}: Pagar Pix desde ${sourceAmount} ${sourceCurrency} a ${trimmedRecipient}`,
      };
    case "transferCrypto":
      if (!trimmedRecipient) throw new Error("Ingresa la dirección on-chain destino.");
      return {
        idempotencyKey,
        kind,
        rail: "crypto",
        sourceCurrency,
        targetCurrency: sourceCurrency,
        sourceAmount,
        recipientLabel: trimmedRecipient,
        piggyBankId: null,
        originalPrompt: `${originPrefix}: Envío cripto ${sourceAmount} ${sourceCurrency} a ${trimmedRecipient}`,
      };
    case "simulateSalaryDeposit":
      throw new Error("Operación no válida para movimiento estructurado.");
  }
}

interface SandboxMemory {
  mode: ConnectionMode;
  balances: AccountBalance[];
  piggyBanks: PiggyBank[];
  contacts: Contact[];
  rules: RuleSet;
  activeProposal: ActionProposal | null;
  routines: ScheduledRoutine[];
  auditLog: AuditEntry[];
  mcpTraces: McpTraceEntry[];
  liveBalances: AccountBalance[];
  livePiggyBanks: PiggyBank[];
  liveAuditLog: AuditEntry[];
  liveMcpTraces: McpTraceEntry[];
  liveRates: LiveMarketRates | null;
  localMcpStatus: LocalMcpStatus;
  localMcpToken: string;
  executedKeys: Set<string>;
  oauthStatus: OAuthStatus;
  assistantLlm: AssistantLlmConfigView;
}

function emptyLiveBalances(): AccountBalance[] {
  return [
    {
      currency: "ARS",
      simpleLabel: "Pesos argentinos",
      helperText: "Saldo real sincronizado desde tu cuenta de Belo",
      amount: "0.00",
      usdEquivalent: "0.00",
    },
    {
      currency: "USDC",
      simpleLabel: "Dólares digitales",
      helperText: "Saldo real sincronizado desde tu cuenta de Belo",
      amount: "0.00",
      usdEquivalent: "0.00",
    },
    {
      currency: "BRL",
      simpleLabel: "Reales para Pix",
      helperText: "Saldo real sincronizado desde tu cuenta de Belo",
      amount: "0.00",
      usdEquivalent: "0.00",
    },
  ];
}

const now = Date.now();

const state: SandboxMemory = {
  mode: "simulated",
  balances: [
    {
      currency: "ARS",
      simpleLabel: "Pesos argentinos",
      helperText: "Para gastos diarios, CVU o pasar a dólares",
      amount: "485000.00",
      usdEquivalent: toFixed2(toUsd("ARS", 485000)),
    },
    {
      currency: "USDC",
      simpleLabel: "Dólares digitales",
      helperText: "Protege tus ahorros de la inflación (USDC)",
      amount: "1240.50",
      usdEquivalent: "1240.50",
    },
    {
      currency: "BRL",
      simpleLabel: "Reales para Pix",
      helperText: "Listos para pagar QR y comercios en Brasil",
      amount: "620.00",
      usdEquivalent: toFixed2(toUsd("BRL", 620)),
    },
  ],
  piggyBanks: [
    {
      id: "pb-tranquilidad",
      name: "Fondo de tranquilidad",
      currency: "USDC",
      balance: "480.00",
      goal: "1000.00",
      annualYieldPercent: "4.8",
      description: "Reserva en dólares digitales que rinde todos los días.",
    },
    {
      id: "pb-brasil",
      name: "Viaje a Brasil",
      currency: "USDC",
      balance: "200.00",
      goal: "500.00",
      annualYieldPercent: "4.8",
      description: "Ahorro apartado para pagar con Pix sin recargos.",
    },
  ],
  contacts: [
    {
      id: "ct-sofia",
      name: "Sofía Méndez",
      handle: "@sofia",
      rail: "belotag",
      trusted: true,
    },
    {
      id: "ct-paulista",
      name: "Café Paulista",
      handle: "cafe.paulista@pix.br",
      rail: "pix",
      trusted: true,
    },
    {
      id: "ct-alquiler",
      name: "Alquiler Depto",
      handle: "alquiler.depto.belo",
      rail: "cvuAlias",
      trusted: true,
    },
  ],
  rules: {
    perTxLimitUsd: "150.00",
    dailyLimitUsd: "300.00",
    dailySpentUsd: "0.00",
    alwaysRequireApproval: true,
    autoSaveOnIncome: true,
    autoSavePercent: 20,
    maxFeePercent: "1.50",
    trustedContactsOnly: false,
    panicFrozen: false,
    allowedRails: ["internalSwap", "piggyBank", "belotag", "cvuAlias", "pix"],
    allowedCurrencies: ["ARS", "USDC", "BRL"],
  },
  activeProposal: null,
  auditLog: [
    {
      id: "aud-init-1",
      idempotencyKey: "init-seed-001",
      timestamp: new Date(now - 3 * 3600 * 1000).toISOString(),
      actionTitle: "Ahorro automático a Fondo de tranquilidad",
      status: "executed",
      amountDisplay: "50.00 USDC -> Alcancía",
      feeDisplay: "Sin comisión (0.00%)",
      plainExplanation:
        "Separamos 50.00 dólares digitales a tu alcancía «Fondo de tranquilidad» para que generen rendimiento anual estimado del 4.8%.",
      ruleSummary: "Regla de ahorro automático (20%) + confirmación con código Belo",
      approvalMethod: "Código por correo Belo",
    },
  ],
  mcpTraces: [
    {
      id: "tr-init-1",
      timestamp: new Date(now - 12 * 60 * 1000).toISOString(),
      toolName: "belo_get_balances",
      mode: "simulated",
      status: "200 OK",
      latencyMs: 42,
      requestSummary: "{}",
      responseSummary: "ARS 485,000.00 | USDC 1,240.50 | BRL 620.00",
    },
    {
      id: "tr-init-2",
      timestamp: new Date(now - 12 * 60 * 1000).toISOString(),
      toolName: "belo_get_piggy_banks",
      mode: "simulated",
      status: "200 OK",
      latencyMs: 38,
      requestSummary: "{}",
      responseSummary: "2 alcancías activas (4.8% APR)",
    },
  ],
  executedKeys: new Set<string>(),
  liveBalances: emptyLiveBalances(),
  livePiggyBanks: [],
  liveAuditLog: [],
  liveMcpTraces: [],
  liveRates: null,
  localMcpToken: "bc_mcp_demo_preview_7f3a9c2d1e",
  localMcpStatus: {
    running: false,
    endpointUrl: "http://127.0.0.1:43822/mcp",
    scope: "proposeOnly",
    tokenPreview: "bc_mcp_••••2d1e",
    toolCount: 14,
    resourceCount: 4,
    promptCount: 2,
    requestsServed: 0,
    lastClientName: null,
    note: "Apagado. Actívalo para conectar Claude, Cursor, ChatGPT o tu agente local mediante el escudo en Rust.",
  },
  routines: [
    {
      id: "rt-pasajes-u",
      label: "Pasajes de la U",
      kind: "transferBelotag",
      sourceCurrency: "USDC",
      targetCurrency: "USDC",
      amount: "5.00",
      recipientLabel: "@sofia",
      piggyBankId: null,
      frequency: "weekdays",
      timeHhmm: "07:00",
      enabled: true,
      requirePushConfirmation: true,
      lastTriggeredDate: null,
      skippedDate: null,
      nextRunLabel: "Lun–Vie · 07:00 hs",
    },
    {
      id: "rt-ahorro-viernes",
      label: "Ahorro semanal a Alcancía",
      kind: "fundPiggyBank",
      sourceCurrency: "USDC",
      targetCurrency: "USDC",
      amount: "25.00",
      recipientLabel: "Fondo de tranquilidad",
      piggyBankId: "pb-tranquilidad",
      frequency: "weekly",
      timeHhmm: "18:00",
      enabled: true,
      requirePushConfirmation: true,
      lastTriggeredDate: null,
      skippedDate: null,
      nextRunLabel: "Semanal · 18:00 hs",
    },
  ],
  oauthStatus: {
    mcpUrl: BELO_MCP_URL,
    connected: false,
    clientIdRegistered: false,
    pendingExchange: false,
    grantedScopes: ["read"],
    authorizationUrl: null,
    lastSyncedAt: null,
    discoveredTools: [],
    note: "En la app nativa (Tauri v2) el flujo OAuth PKCE se conecta directo a https://b2b.belo.app/mcp.",
  },
  assistantLlm: {
    provider: "rustOnly",
    model: "gemini-3.5-flash-lite",
    fallbackModels: [
      "gemini-3.5-flash",
      "gemini-3.1-flash-lite",
      "gemini-3.6-flash",
      "gemini-flash-lite-latest",
      "gemini-2.5-flash-lite",
    ],
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/models",
    configured: false,
    apiKeyPreview: null,
    providerLabel: "Asistente belo · Sin conexión",
  } satisfies AssistantLlmConfigView,
};

function activeBalances(): AccountBalance[] {
  return state.mode === "beloMcpLive" ? state.liveBalances : state.balances;
}

function activePiggyBanks(): PiggyBank[] {
  return state.mode === "beloMcpLive" ? state.livePiggyBanks : state.piggyBanks;
}

function activeAuditLog(): AuditEntry[] {
  return state.mode === "beloMcpLive" ? state.liveAuditLog : state.auditLog;
}

function activeTraces(): McpTraceEntry[] {
  return state.mode === "beloMcpLive" ? state.liveMcpTraces : state.mcpTraces;
}

function recalcEquivalents() {
  state.balances = state.balances.map((b) => ({
    ...b,
    usdEquivalent: toFixed2(toUsd(b.currency, Number.parseFloat(b.amount))),
  }));
  state.liveBalances = state.liveBalances.map((b) => ({
    ...b,
    usdEquivalent: toFixed2(toUsd(b.currency, Number.parseFloat(b.amount))),
  }));
}

function buildSnapshot(): DashboardSnapshot {
  const balances = activeBalances();
  const piggyBanks = activePiggyBanks();
  const auditLog = activeAuditLog();
  const mcpTraces = activeTraces();
  const accountsUsd = balances.reduce(
    (sum, b) => sum + Number.parseFloat(b.usdEquivalent),
    0
  );
  const piggyUsd = piggyBanks.reduce(
    (sum, p) => sum + toUsd(p.currency, Number.parseFloat(p.balance)),
    0
  );
  return {
    mode: state.mode,
    totalUsdDisplay: toFixed2(accountsUsd + piggyUsd),
    balances: balances.map((b) => ({ ...b })),
    piggyBanks: piggyBanks.map((p) => ({ ...p })),
    contacts: state.contacts.map((c) => ({ ...c })),
    rules: {
      ...state.rules,
      allowedRails: [...state.rules.allowedRails],
      allowedCurrencies: [...state.rules.allowedCurrencies],
    },
    activeProposal: state.activeProposal
      ? {
          ...state.activeProposal,
          intent: { ...state.activeProposal.intent },
          quote: { ...state.activeProposal.quote },
          checks: state.activeProposal.checks.map((c) => ({ ...c })),
        }
      : null,
    routines: state.routines.map((r) => ({ ...r })),
    auditLog: auditLog.map((a) => ({ ...a })),
    mcpTraces: mcpTraces.map((t) => ({ ...t })),
    oauthStatus: {
      ...state.oauthStatus,
      grantedScopes: [...state.oauthStatus.grantedScopes],
      discoveredTools: [...state.oauthStatus.discoveredTools],
    },
    liveRates: state.liveRates
      ? {
          ...state.liveRates,
          rates: state.liveRates.rates.map((r) => ({ ...r })),
        }
      : null,
    localMcpStatus: { ...state.localMcpStatus },
    assistantLlm: { ...state.assistantLlm },
  };
}

function demoReferenceRates(): LiveMarketRates {
  return {
    fetchedAt: new Date().toISOString(),
    sourceLabel: "Referencia Demo (app nativa consulta api.belo.app en vivo)",
    isLive: false,
    rates: [
      {
        pairCode: "USDC/ARS",
        label: "Dólar digital",
        quoteCurrency: "ARS",
        bid: "1728.68",
        ask: "1753.94",
        spreadPercent: "1.44",
      },
      {
        pairCode: "BRL/ARS",
        label: "Real Pix",
        quoteCurrency: "ARS",
        bid: "306.19",
        ask: "321.51",
        spreadPercent: "4.76",
      },
      {
        pairCode: "BTC/USDC",
        label: "Bitcoin",
        quoteCurrency: "USD",
        bid: "58948.06",
        ask: "60138.94",
        spreadPercent: "1.98",
      },
      {
        pairCode: "ETH/USDC",
        label: "Ethereum",
        quoteCurrency: "USD",
        bid: "1636.74",
        ask: "1669.81",
        spreadPercent: "1.98",
      },
    ],
  };
}

function formatMarketRatesSpanishSandbox(market: LiveMarketRates): string {
  const parts = market.rates.map((r) => {
    const name =
      r.label === "Dólar digital"
        ? "dólar digital"
        : r.label === "Real Pix"
          ? "real Pix"
          : r.label;
    if (r.quoteCurrency === "ARS") {
      return `${name} a ${Math.round(Number.parseFloat(r.ask))} pesos compra y ${Math.round(Number.parseFloat(r.bid))} pesos venta`;
    }
    return `${name} a ${Math.round(Number.parseFloat(r.ask))} dólares`;
  });
  const prefix = market.isLive ? "Cotización en vivo de Belo:" : "Cotización de referencia:";
  return `${prefix} ${parts.join("; ")}.`;
}

function recordTrace(
  toolName: string,
  status: string,
  latencyMs: number,
  requestSummary: string,
  responseSummary: string
) {
  const traces = activeTraces();
  traces.unshift({
    id: `tr-${shortId()}`,
    timestamp: new Date().toISOString(),
    toolName,
    mode: state.mode,
    status,
    latencyMs,
    requestSummary,
    responseSummary,
  });
  if (traces.length > 30) traces.length = 30;
}

function extractPercent(lower: string): number | null {
  const tokens = lower.split(/\s+/);
  for (const tok of tokens) {
    if (tok.endsWith("%")) {
      const val = Number.parseFloat(tok.slice(0, -1).replace(",", "."));
      if (Number.isFinite(val) && val > 0 && val <= 100) return val;
    }
  }
  return null;
}

function extractNumber(lower: string): number | null {
  const tokens = lower.split(/\s+/);
  for (const raw of tokens) {
    if (raw.endsWith("%")) continue;
    const cleaned = raw.replace(/^[^0-9.,]+|[^0-9.,]+$/g, "");
    if (!cleaned) continue;
    let normalized = cleaned;
    if (cleaned.includes(".") && !cleaned.includes(",")) {
      const parts = cleaned.split(".");
      if (parts.length >= 2 && parts[parts.length - 1].length === 3) {
        normalized = cleaned.replace(/\./g, "");
      }
    } else if (cleaned.includes(",") && !cleaned.includes(".")) {
      const parts = cleaned.split(",");
      if (parts.length >= 2 && parts[parts.length - 1].length === 3) {
        normalized = cleaned.replace(/,/g, "");
      } else {
        normalized = cleaned.replace(",", ".");
      }
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
    const val = Number.parseFloat(normalized);
    if (Number.isFinite(val) && val > 0) return val;
  }
  return null;
}

function extractHandle(text: string): string | null {
  for (const tok of text.split(/\s+/)) {
    if (tok.startsWith("@") && tok.length > 1) {
      return tok.replace(/[,.;]+$/, "");
    }
  }
  return null;
}

function extractAfterKeyword(text: string, keys: string[]): string | null {
  const lower = text.toLowerCase();
  for (const key of keys) {
    const idx = lower.lastIndexOf(key);
    if (idx !== -1) {
      const candidate = text.slice(idx + key.length).trim().replace(/\.$/, "");
      if (candidate.length > 0 && candidate.length <= 48) {
        return candidate;
      }
    }
  }
  return null;
}

function parseSpanishIntent(prompt: string): ActionIntent {
  const trimmed = prompt.trim();
  if (!trimmed) {
    throw new Error(
      "Escribe qué te gustaría hacer con tu plata (por ejemplo: «Pasá 80.000 pesos a dólares»)."
    );
  }
  const lower = trimmed.toLowerCase();
  const idempotencyKey = `op-${shortId()}`;

  if (
    lower.includes("cripto") ||
    lower.includes("on-chain") ||
    lower.includes("0x") ||
    lower.includes("red ")
  ) {
    const amount = extractNumber(lower) ?? 40;
    const recipient =
      extractAfterKeyword(trimmed, ["a ", "para "]) ?? "0x71C...9A4";
    return {
      idempotencyKey,
      kind: "transferCrypto",
      rail: "crypto",
      sourceCurrency: "USDC",
      targetCurrency: "USDC",
      sourceAmount: toFixed2(amount),
      recipientLabel: recipient,
      piggyBankId: null,
      originalPrompt: trimmed,
    };
  }

  if (
    lower.includes("pix") ||
    lower.includes("reales") ||
    lower.includes("brl") ||
    lower.includes("brasil")
  ) {
    const amount = extractNumber(lower) ?? 120;
    const srcCurrency: Currency =
      lower.includes("dólar") || lower.includes("dolar") || lower.includes("usd")
        ? "USDC"
        : "BRL";
    const recipient =
      extractAfterKeyword(trimmed, ["a ", "para "]) ??
      "Café Paulista (cafe.paulista@pix.br)";
    return {
      idempotencyKey,
      kind: "withdrawPix",
      rail: "pix",
      sourceCurrency: srcCurrency,
      targetCurrency: "BRL",
      sourceAmount: toFixed2(amount),
      recipientLabel: recipient,
      piggyBankId: null,
      originalPrompt: trimmed,
    };
  }

  if (
    lower.includes("alcanc") ||
    lower.includes("ahorr") ||
    lower.includes("separ") ||
    lower.includes("apart") ||
    lower.includes("guardar")
  ) {
    const pb =
      state.piggyBanks.find((p) => lower.includes(p.name.toLowerCase())) ??
      state.piggyBanks[0];
    const pct = extractPercent(lower);
    if (pct !== null) {
      const ars = Number.parseFloat(
        state.balances.find((b) => b.currency === "ARS")?.amount ?? "0"
      );
      return {
        idempotencyKey,
        kind: "fundPiggyBank",
        rail: "piggyBank",
        sourceCurrency: "ARS",
        targetCurrency: "USDC",
        sourceAmount: toFixed2((ars * pct) / 100),
        recipientLabel: pb.name,
        piggyBankId: pb.id,
        originalPrompt: trimmed,
      };
    }

    const amount = extractNumber(lower) ?? 50;
    const srcCurrency: Currency =
      lower.includes("peso") || lower.includes("ars") || amount >= 1000
        ? "ARS"
        : "USDC";
    return {
      idempotencyKey,
      kind: "fundPiggyBank",
      rail: "piggyBank",
      sourceCurrency: srcCurrency,
      targetCurrency: "USDC",
      sourceAmount: toFixed2(amount),
      recipientLabel: pb.name,
      piggyBankId: pb.id,
      originalPrompt: trimmed,
    };
  }

  if (
    lower.includes("envi") ||
    lower.includes("mand") ||
    lower.includes("transfer") ||
    lower.includes("pag") ||
    lower.includes("@") ||
    lower.includes("cvu") ||
    lower.includes("cbu") ||
    lower.includes("alias")
  ) {
    const isCvu =
      lower.includes("cvu") || lower.includes("cbu") || lower.includes("alias");
    const amount = extractNumber(lower) ?? 25;
    const srcCurrency: Currency =
      lower.includes("peso") || lower.includes("ars")
        ? "ARS"
        : lower.includes("real") || lower.includes("brl")
          ? "BRL"
          : "USDC";
    const recipient =
      extractHandle(trimmed) ??
      extractAfterKeyword(trimmed, ["a ", "para "]) ??
      (isCvu ? "alquiler.depto.belo" : "@sofia");

    return {
      idempotencyKey,
      kind: isCvu ? "transferCvu" : "transferBelotag",
      rail: isCvu ? "cvuAlias" : "belotag",
      sourceCurrency: srcCurrency,
      targetCurrency: srcCurrency,
      sourceAmount: toFixed2(amount),
      recipientLabel: recipient,
      piggyBankId: null,
      originalPrompt: trimmed,
    };
  }

  const amount = extractNumber(lower) ?? 80000;
  const toPesos = lower.includes("a pesos") || lower.includes("a ars");
  const srcCur: Currency = toPesos ? "USDC" : "ARS";
  const dstCur: Currency = toPesos
    ? "ARS"
    : lower.includes("a real") || lower.includes("a brl")
      ? "BRL"
      : "USDC";
  return {
    idempotencyKey,
    kind: "convertCurrency",
    rail: "internalSwap",
    sourceCurrency: srcCur,
    targetCurrency: dstCur,
    sourceAmount: toFixed2(amount),
    recipientLabel: `Cuenta ${currencySimpleName(dstCur)}`,
    piggyBankId: null,
    originalPrompt: trimmed,
  };
}

function createQuote(intent: ActionIntent): BeloQuote {
  const srcAmt = Number.parseFloat(intent.sourceAmount);
  let targetAmt = srcAmt;
  let rateLabel = `1 ${intent.sourceCurrency} = 1 ${intent.targetCurrency}`;
  let rateDisplay = "1.000000";

  if (intent.sourceCurrency !== intent.targetCurrency) {
    const usdVal = toUsd(intent.sourceCurrency, srcAmt);
    if (intent.targetCurrency === "USDC" || intent.targetCurrency === "USDT") {
      targetAmt = usdVal;
    } else if (intent.targetCurrency === "ARS") {
      targetAmt = round2(usdVal * 1180);
    } else if (intent.targetCurrency === "BRL") {
      targetAmt = round2(usdVal * 5.75);
    } else if (intent.targetCurrency === "BTC") {
      targetAmt = usdVal / 92000;
    } else if (intent.targetCurrency === "ETH") {
      targetAmt = usdVal / 3100;
    }
    const rate = srcAmt > 0 ? targetAmt / srcAmt : 0;
    rateDisplay = rate.toFixed(6);
    if (
      (intent.sourceCurrency === "ARS" && intent.targetCurrency === "USDC") ||
      (intent.sourceCurrency === "USDC" && intent.targetCurrency === "ARS")
    ) {
      rateLabel = "1 dólar digital = 1,180 ARS";
    } else if (
      (intent.sourceCurrency === "USDC" && intent.targetCurrency === "BRL") ||
      (intent.sourceCurrency === "BRL" && intent.targetCurrency === "USDC")
    ) {
      rateLabel = "1 dólar digital = 5.75 BRL";
    } else {
      rateLabel = `1 ${intent.sourceCurrency} = ${rate.toFixed(4)} ${intent.targetCurrency}`;
    }
  }

  const feePct =
    intent.rail === "internalSwap"
      ? 0.35
      : intent.rail === "pix"
        ? 0.5
        : intent.rail === "crypto"
          ? 0.4
          : 0.0;

  const feeSrc = round2((srcAmt * feePct) / 100);
  const usdEq = toUsd(intent.sourceCurrency, srcAmt);
  const quoteId = `q-${shortId()}`;

  recordTrace(
    "belo_create_quote",
    "200 OK",
    58,
    `${toFixed2(srcAmt)} ${intent.sourceCurrency} -> ${intent.targetCurrency} via ${railDisplayName(intent.rail)}`,
    `quoteId=${quoteId} | recibe ${toFixed2(targetAmt)} ${intent.targetCurrency} | fee ${feePct.toFixed(2)}%`
  );

  return {
    quoteId,
    sourceCurrency: intent.sourceCurrency,
    targetCurrency: intent.targetCurrency,
    sourceAmount: toFixed2(srcAmt),
    targetAmount: toFixed2(targetAmt),
    usdEquivalent: toFixed2(usdEq),
    exchangeRateDisplay: rateDisplay,
    rateLabel,
    feeAmountSource: toFixed2(feeSrc),
    feePercent: toFixed2(feePct),
    approvalUrl: `https://app.belo.app/approve/${quoteId}`,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    demoOtpCode: DEMO_OTP,
  };
}

function evaluatePolicy(
  intent: ActionIntent,
  quote: BeloQuote
): { verdict: PolicyVerdict; checks: PolicyCheckItem[]; blockedReason: string | null } {
  const checks: PolicyCheckItem[] = [];
  let firstBlock: string | null = null;

  const record = (code: string, label: string, passed: boolean, detail: string) => {
    if (!passed && firstBlock === null) firstBlock = detail;
    checks.push({ code, label, passed, detail });
  };

  const srcAmt = Number.parseFloat(intent.sourceAmount);
  const tgtAmt = Number.parseFloat(quote.targetAmount);
  const feeSrc = Number.parseFloat(quote.feeAmountSource);
  const usdEq = Number.parseFloat(quote.usdEquivalent);
  const feePct = Number.parseFloat(quote.feePercent);
  const perTxLimit = Number.parseFloat(state.rules.perTxLimitUsd);
  const dailyLimit = Number.parseFloat(state.rules.dailyLimitUsd);
  const dailySpent = Number.parseFloat(state.rules.dailySpentUsd);
  const maxFee = Number.parseFloat(state.rules.maxFeePercent);

  record(
    "PANIC_FREEZE",
    "Agente activo (sin bloqueo de pánico)",
    !state.rules.panicFrozen,
    !state.rules.panicFrozen
      ? "El escudo permite preparar propuestas."
      : "Activaste el botón de pánico: el agente tiene congelado todo movimiento de plata."
  );

  const positive = srcAmt > 0 && tgtAmt > 0;
  record(
    "POSITIVE_AMOUNT",
    "Monto válido mayor a cero",
    positive,
    positive
      ? `Monto exacto validado: ${toFixed2(srcAmt)} ${intent.sourceCurrency}`
      : "El monto debe ser mayor a cero para operar."
  );

  const notDup = !state.executedKeys.has(intent.idempotencyKey);
  record(
    "IDEMPOTENCY",
    "Protección anti-duplicados (idempotencia)",
    notDup,
    notDup
      ? `Clave única verificada (${intent.idempotencyKey}).`
      : "Esta operación ya fue ejecutada anteriormente; se bloquea para evitar doble cobro."
  );

  const available = Number.parseFloat(
    activeBalances().find((b) => b.currency === intent.sourceCurrency)?.amount ?? "0"
  );
  const totalNeeded = round2(srcAmt + feeSrc);
  const hasBal = available >= totalNeeded;
  record(
    "SUFFICIENT_BALANCE",
    "Saldo disponible suficiente",
    hasBal,
    hasBal
      ? `Disponible: ${toFixed2(available)} ${intent.sourceCurrency} (requerido con comisión: ${toFixed2(totalNeeded)} ${intent.sourceCurrency}).`
      : `Saldo insuficiente en ${currencySimpleName(intent.sourceCurrency)}: tienes ${toFixed2(available)} y necesitas ${toFixed2(totalNeeded)} (incluyendo comisión).`
  );

  const currenciesOk =
    state.rules.allowedCurrencies.includes(intent.sourceCurrency) &&
    state.rules.allowedCurrencies.includes(intent.targetCurrency);
  record(
    "ALLOWED_CURRENCY",
    "Monedas autorizadas en tus reglas",
    currenciesOk,
    currenciesOk
      ? `${intent.sourceCurrency} -> ${intent.targetCurrency} habilitado.`
      : `La moneda ${intent.sourceCurrency} o ${intent.targetCurrency} no está habilitada en tus reglas actuales (puedes activarla en Apartado Pro).`
  );

  const railOk = state.rules.allowedRails.includes(intent.rail);
  record(
    "ALLOWED_RAIL",
    "Medio / riel de pago permitido",
    railOk,
    railOk
      ? `Riel autorizado: ${railDisplayName(intent.rail)}.`
      : `El medio «${railDisplayName(intent.rail)}» está desactivado por seguridad para evitar errores. Puedes habilitarlo en Apartado Pro.`
  );

  let trustedOk = true;
  if (isExternalRail(intent.rail) && state.rules.trustedContactsOnly) {
    const needle = intent.recipientLabel.toLowerCase();
    trustedOk = state.contacts.some(
      (c) =>
        c.trusted &&
        (needle.includes(c.handle.toLowerCase()) ||
          needle.includes(c.name.toLowerCase()))
    );
  }
  record(
    "TRUSTED_CONTACT",
    "Verificación de destinatario de confianza",
    trustedOk,
    trustedOk
      ? state.rules.trustedContactsOnly && isExternalRail(intent.rail)
        ? `Destinatario verificado en tu agenda segura (${intent.recipientLabel}).`
        : "Destinatario permitido por tu configuración."
      : `«${intent.recipientLabel}» no figura en tus contactos de confianza y activaste la regla de solo contactos seguros.`
  );

  const withinTx = usdEq <= perTxLimit;
  record(
    "PER_TX_LIMIT",
    "Dentro del tope por operación",
    withinTx,
    withinTx
      ? `Equivale a USD ${toFixed2(usdEq)} (tu máximo por operación es USD ${toFixed2(perTxLimit)}).`
      : `La operación equivale a USD ${toFixed2(usdEq)} y supera tu límite por operación de USD ${toFixed2(perTxLimit)}.`
  );

  const projectedDaily = round2(dailySpent + usdEq);
  const withinDaily = projectedDaily <= dailyLimit;
  record(
    "DAILY_LIMIT",
    "Dentro del presupuesto diario",
    withinDaily,
    withinDaily
      ? `Acumulado hoy con esta operación: USD ${toFixed2(projectedDaily)} de USD ${toFixed2(dailyLimit)}.`
      : `Con esta operación llevarías USD ${toFixed2(projectedDaily)} hoy, superando tu tope diario de USD ${toFixed2(dailyLimit)}.`
  );

  const feeOk = feePct <= maxFee;
  record(
    "FEE_CEILING",
    "Comisión transparente dentro de lo permitido",
    feeOk,
    feeOk
      ? `Comisión de ${toFixed2(feePct)}% (tu techo permitido es ${toFixed2(maxFee)}%).`
      : `La comisión (${toFixed2(feePct)}%) supera el máximo permitido (${toFixed2(maxFee)}%).`
  );

  record(
    "HUMAN_APPROVAL_GATE",
    "Control humano obligatorio (código Belo)",
    true,
    "Siempre requiere tu confirmación explícita con el enlace y código de Belo antes de mover plata."
  );

  return {
    verdict: firstBlock !== null ? "blocked" : "needsHumanApproval",
    checks,
    blockedReason: firstBlock,
  };
}

function buildExplanation(
  intent: ActionIntent,
  quote: BeloQuote,
  blockedReason: string | null
): { title: string; explanation: string } {
  let title = "";
  switch (intent.kind) {
    case "convertCurrency":
      title = `Pasar ${quote.sourceAmount} ${quote.sourceCurrency} a ${currencySimpleName(quote.targetCurrency)}`;
      break;
    case "fundPiggyBank":
      title = `Guardar en alcancía «${intent.recipientLabel}»`;
      break;
    case "transferBelotag":
      title = `Enviar ${quote.sourceAmount} ${quote.sourceCurrency} a ${intent.recipientLabel}`;
      break;
    case "transferCvu":
      title = `Transferir a alias/CVU ${intent.recipientLabel}`;
      break;
    case "withdrawPix":
      title = `Pagar ${quote.targetAmount} BRL por Pix a ${intent.recipientLabel}`;
      break;
    case "transferCrypto":
      title = `Envío por red cripto a ${intent.recipientLabel}`;
      break;
    case "simulateSalaryDeposit":
      title = "Ahorro automático tras ingreso";
      break;
  }

  if (blockedReason) {
    const lowered = blockedReason.charAt(0).toLowerCase() + blockedReason.slice(1);
    return {
      title,
      explanation: `Frenamos esta operación antes de cotizarla en Belo porque ${lowered}`,
    };
  }

  const feeText =
    Number.parseFloat(quote.feePercent) === 0
      ? "sin comisión (0%)"
      : `con una comisión clara de ${quote.feeAmountSource} ${quote.sourceCurrency} (${quote.feePercent}%)`;

  if (intent.kind === "convertCurrency") {
    return {
      title,
      explanation: `Cambias ${quote.sourceAmount} ${quote.sourceCurrency} a ${quote.targetAmount} ${quote.targetCurrency} (${quote.rateLabel}), ${feeText}. Tu plata queda protegida dentro de tu cuenta y recién se ejecuta cuando confirmes el código de Belo.`,
    };
  }
  if (intent.kind === "fundPiggyBank") {
    return {
      title,
      explanation: `Apartamos ${quote.sourceAmount} ${quote.sourceCurrency} y los guardamos como ${quote.targetAmount} ${quote.targetCurrency} en tu alcancía «${intent.recipientLabel}», ${feeText}. Allí empiezan a rendir ~4.8% anual hasta que decidas usarlos.`,
    };
  }
  if (intent.kind === "withdrawPix") {
    return {
      title,
      explanation: `Se debitan ${quote.sourceAmount} ${quote.sourceCurrency} (${feeText}) para acreditar ${quote.targetAmount} reales vía Pix a «${intent.recipientLabel}». Cumple tus límites y espera tu código por correo.`,
    };
  }
  return {
    title,
    explanation: `Enviamos ${quote.sourceAmount} ${quote.sourceCurrency} a «${intent.recipientLabel}» ${feeText}, dentro de tu tope por operación y diario. Nada se mueve sin tu aprobación en Belo.`,
  };
}

export const sandboxEngine = {
  getDashboardState(): DashboardSnapshot {
    return buildSnapshot();
  },

  updateRules(patch: RuleUpdateRequest): DashboardSnapshot {
    if (patch.perTxLimitUsd !== undefined) {
      const n = Number.parseFloat(patch.perTxLimitUsd);
      if (!Number.isFinite(n) || n <= 0) throw new Error("Tope por operación inválido.");
      state.rules.perTxLimitUsd = toFixed2(n);
    }
    if (patch.dailyLimitUsd !== undefined) {
      const n = Number.parseFloat(patch.dailyLimitUsd);
      if (!Number.isFinite(n) || n <= 0) throw new Error("Límite diario inválido.");
      state.rules.dailyLimitUsd = toFixed2(n);
    }
    if (patch.maxFeePercent !== undefined) {
      const n = Number.parseFloat(patch.maxFeePercent);
      if (!Number.isFinite(n) || n < 0 || n > 10)
        throw new Error("La comisión máxima debe estar entre 0% y 10%.");
      state.rules.maxFeePercent = toFixed2(n);
    }
    if (patch.alwaysRequireApproval !== undefined)
      state.rules.alwaysRequireApproval = patch.alwaysRequireApproval;
    if (patch.autoSaveOnIncome !== undefined)
      state.rules.autoSaveOnIncome = patch.autoSaveOnIncome;
    if (patch.autoSavePercent !== undefined)
      state.rules.autoSavePercent = Math.min(80, Math.max(5, patch.autoSavePercent));
    if (patch.trustedContactsOnly !== undefined)
      state.rules.trustedContactsOnly = patch.trustedContactsOnly;
    if (patch.panicFrozen !== undefined) state.rules.panicFrozen = patch.panicFrozen;
    if (patch.allowedRails !== undefined) state.rules.allowedRails = [...patch.allowedRails];
    if (patch.allowedCurrencies !== undefined)
      state.rules.allowedCurrencies = [...patch.allowedCurrencies];
    return buildSnapshot();
  },

  togglePanicFreeze(frozen: boolean): DashboardSnapshot {
    state.rules.panicFrozen = frozen;
    recordTrace(
      "belo_policy_guard",
      frozen ? "FROZEN" : "ACTIVE",
      4,
      `panic_frozen=${frozen}`,
      frozen
        ? "Todas las operaciones del agente quedaron congeladas."
        : "Escudo reactivado bajo tus límites."
    );
    return buildSnapshot();
  },

  proposeAction(prompt: string): DashboardSnapshot {
    const intent = parseSpanishIntent(prompt);
    return this.finalizeProposal(intent);
  },

  proposeStructuredAction(req: StructuredActionRequest): DashboardSnapshot {
    const amountNum = Number.parseFloat(req.amount.trim().replace(",", "."));
    if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum > 1_000_000_000) {
      throw new Error("Ingresa un monto numérico válido mayor a cero.");
    }
    const sourceAmount = toFixed2(amountNum);
    const intent = buildStructuredIntent(
      `man-${shortId()}`,
      req.kind,
      req.sourceCurrency,
      req.targetCurrency,
      sourceAmount,
      req.recipientLabel,
      req.piggyBankId,
      "Movimiento manual"
    );
    return this.finalizeProposal(intent);
  },

  createRoutine(req: CreateRoutineRequest): DashboardSnapshot {
    const label = req.label.trim();
    if (!label || label.length > 48) {
      throw new Error("El nombre de la rutina debe tener entre 1 y 48 caracteres.");
    }
    const amountNum = Number.parseFloat(req.amount.trim().replace(",", "."));
    if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum > 1_000_000_000) {
      throw new Error("Ingresa un monto numérico válido mayor a cero.");
    }
    const sourceAmount = toFixed2(amountNum);
    const timeHhmm = validateHhmm(req.timeHhmm);
    const preview = buildStructuredIntent(
      "routine-validate",
      req.kind,
      req.sourceCurrency,
      req.targetCurrency,
      sourceAmount,
      req.recipientLabel,
      req.piggyBankId,
      "Rutina programada"
    );
    const routine: ScheduledRoutine = {
      id: `rt-${shortId()}`,
      label,
      kind: preview.kind,
      sourceCurrency: preview.sourceCurrency,
      targetCurrency: preview.targetCurrency,
      amount: sourceAmount,
      recipientLabel: preview.recipientLabel,
      piggyBankId: preview.piggyBankId,
      frequency: req.frequency,
      timeHhmm,
      enabled: true,
      requirePushConfirmation: true,
      lastTriggeredDate: null,
      skippedDate: null,
      nextRunLabel: formatRoutineNextLabel(req.frequency, timeHhmm, true, false, false),
    };
    state.routines.unshift(routine);
    recordTrace(
      "routine_created",
      "201 CREATED",
      8,
      `id=${routine.id} freq=${req.frequency} time=${timeHhmm}`,
      `${routine.label} (${routine.amount} ${routine.sourceCurrency})`
    );
    return buildSnapshot();
  },

  toggleRoutine(routineId: string, enabled: boolean): DashboardSnapshot {
    const r = state.routines.find((x) => x.id === routineId);
    if (!r) throw new Error("No se encontró la rutina seleccionada.");
    const today = todayYmd();
    r.enabled = enabled;
    r.nextRunLabel = formatRoutineNextLabel(
      r.frequency,
      r.timeHhmm,
      enabled,
      r.skippedDate === today,
      r.lastTriggeredDate === today
    );
    return buildSnapshot();
  },

  skipRoutineToday(routineId: string): DashboardSnapshot {
    const r = state.routines.find((x) => x.id === routineId);
    if (!r) throw new Error("No se encontró la rutina seleccionada.");
    const today = todayYmd();
    r.skippedDate = today;
    r.nextRunLabel = formatRoutineNextLabel(
      r.frequency,
      r.timeHhmm,
      r.enabled,
      true,
      r.lastTriggeredDate === today
    );
    return buildSnapshot();
  },

  deleteRoutine(routineId: string): DashboardSnapshot {
    state.routines = state.routines.filter((x) => x.id !== routineId);
    return buildSnapshot();
  },

  triggerRoutine(routineId: string, forceDemo: boolean): RoutineTriggerResult {
    const r = state.routines.find((x) => x.id === routineId);
    if (!r) throw new Error("No se encontró la rutina seleccionada.");
    if (!r.enabled) throw new Error("La rutina está pausada. Actívala primero.");
    const today = todayYmd();
    if (!forceDemo && r.skippedDate === today) {
      throw new Error("Esta rutina fue omitida por hoy.");
    }
    if (!forceDemo && r.lastTriggeredDate === today) {
      throw new Error("Esta rutina ya se disparó hoy.");
    }

    const intent = buildStructuredIntent(
      `routine-${r.id}-${today}`,
      r.kind,
      r.sourceCurrency,
      r.targetCurrency,
      r.amount,
      r.recipientLabel,
      r.piggyBankId,
      `Rutina «${r.label}»`
    );
    this.finalizeProposal(intent);
    r.lastTriggeredDate = today;
    r.nextRunLabel = formatRoutineNextLabel(
      r.frequency,
      r.timeHhmm,
      r.enabled,
      r.skippedDate === today,
      true
    );
    const snap = buildSnapshot();
    const blocked = snap.activeProposal?.status === "blockedByPolicy";
    const notificationTitle = blocked
      ? `Escudo frenó rutina: ${r.label}`
      : `Confirmar rutina: ${r.label}`;
    const notificationBody = blocked
      ? snap.activeProposal?.blockedReason ?? "Detenida por el escudo de reglas."
      : `${r.amount} ${r.sourceCurrency} → ${r.recipientLabel} · Toca para aprobar con Belo`;

    recordTrace(
      "routine_triggered",
      blocked ? "BLOCKED" : "PUSH_SENT",
      12,
      `id=${r.id} date=${today}`,
      notificationBody
    );

    return {
      routineId: r.id,
      notificationTitle,
      notificationBody,
      blocked,
      snapshot: snap,
    };
  },

  finalizeProposal(intent: ActionIntent): DashboardSnapshot {
    const quote = createQuote(intent);
    const ev = evaluatePolicy(intent, quote);
    const status: ProposalStatus =
      ev.verdict === "needsHumanApproval"
        ? "awaitingHumanApproval"
        : "blockedByPolicy";
    const { title, explanation } = buildExplanation(intent, quote, ev.blockedReason);

    const proposal: ActionProposal = {
      id: `prop-${shortId()}`,
      intent,
      quote,
      verdict: ev.verdict,
      status,
      checks: ev.checks,
      blockedReason: ev.blockedReason,
      plainTitle: title,
      plainExplanation: explanation,
      createdAt: new Date().toISOString(),
    };

    if (status === "blockedByPolicy" && ev.blockedReason) {
      activeAuditLog().unshift({
        id: `aud-${shortId()}`,
        idempotencyKey: intent.idempotencyKey,
        timestamp: new Date().toISOString(),
        actionTitle: title,
        status: "blockedByPolicy",
        amountDisplay: `${quote.sourceAmount} ${quote.sourceCurrency} (${railDisplayName(intent.rail)})`,
        feeDisplay: "$0 ejecutado",
        plainExplanation: ev.blockedReason,
        ruleSummary: "Detenido automáticamente por el escudo de reglas",
        approvalMethod: "Sin ejecución (0 fondos movidos)",
      });
    }

    state.activeProposal = proposal;
    return buildSnapshot();
  },

  approveProposal(proposalId: string, otpCode: string): DashboardSnapshot {
    const prop = state.activeProposal;
    if (!prop || prop.id !== proposalId) {
      throw new Error("No hay ninguna operación pendiente con ese identificador.");
    }
    if (prop.status !== "awaitingHumanApproval") {
      throw new Error("Esta propuesta está bloqueada o ya fue procesada.");
    }
    const cleaned = otpCode.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      throw new Error("Ingresa el código de 6 dígitos enviado por Belo.");
    }
    if (state.mode === "simulated" && cleaned !== prop.quote.demoOtpCode) {
      throw new Error(
        `Código incorrecto. En Modo Demo el código simulado de Belo es ${prop.quote.demoOtpCode}.`
      );
    }
    if (Date.now() > new Date(prop.quote.expiresAt).getTime()) {
      throw new Error("La cotización de 15 minutos venció. Pide una cotización nueva.");
    }
    if (state.executedKeys.has(prop.intent.idempotencyKey)) {
      throw new Error("Operación duplicada bloqueada por idempotencia.");
    }

    const srcAmt = Number.parseFloat(prop.quote.sourceAmount);
    const feeAmt = Number.parseFloat(prop.quote.feeAmountSource);
    const tgtAmt = Number.parseFloat(prop.quote.targetAmount);
    const totalDebit = round2(srcAmt + feeAmt);

    const srcBal = state.balances.find(
      (b) => b.currency === prop.intent.sourceCurrency
    );
    if (!srcBal || Number.parseFloat(srcBal.amount) < totalDebit) {
      throw new Error("Saldo insuficiente al confirmar la operación.");
    }
    srcBal.amount = toFixed2(Number.parseFloat(srcBal.amount) - totalDebit);

    if (prop.intent.kind === "convertCurrency") {
      const dstBal = state.balances.find(
        (b) => b.currency === prop.intent.targetCurrency
      );
      if (dstBal) {
        dstBal.amount = toFixed2(Number.parseFloat(dstBal.amount) + tgtAmt);
      } else {
        state.balances.push({
          currency: prop.intent.targetCurrency,
          simpleLabel: currencySimpleName(prop.intent.targetCurrency),
          helperText: "Cuenta habilitada",
          amount: toFixed2(tgtAmt),
          usdEquivalent: toFixed2(toUsd(prop.intent.targetCurrency, tgtAmt)),
        });
      }
    } else if (prop.intent.kind === "fundPiggyBank") {
      const pb =
        state.piggyBanks.find((p) => p.id === prop.intent.piggyBankId) ??
        state.piggyBanks[0];
      pb.balance = toFixed2(Number.parseFloat(pb.balance) + tgtAmt);
    }

    recalcEquivalents();
    state.rules.dailySpentUsd = toFixed2(
      Number.parseFloat(state.rules.dailySpentUsd) +
        Number.parseFloat(prop.quote.usdEquivalent)
    );
    state.executedKeys.add(prop.intent.idempotencyKey);

    recordTrace(
      "belo_confirm_approval",
      "200 OK",
      88,
      `quoteId=${prop.quote.quoteId} otp=******`,
      `Ejecutado: -${toFixed2(totalDebit)} ${prop.quote.sourceCurrency} | +${prop.quote.targetAmount} ${prop.quote.targetCurrency}`
    );

    const amountDisplay =
      prop.quote.sourceCurrency === prop.quote.targetCurrency
        ? `${prop.quote.sourceAmount} ${prop.quote.sourceCurrency} -> ${prop.intent.recipientLabel}`
        : `${prop.quote.sourceAmount} ${prop.quote.sourceCurrency} -> ${prop.quote.targetAmount} ${prop.quote.targetCurrency}`;

    const feeDisplay =
      Number.parseFloat(prop.quote.feePercent) === 0
        ? "Sin comisión (0.00%)"
        : `${prop.quote.feeAmountSource} ${prop.quote.sourceCurrency} (${prop.quote.feePercent}%)`;

    state.auditLog.unshift({
      id: `aud-${shortId()}`,
      idempotencyKey: prop.intent.idempotencyKey,
      timestamp: new Date().toISOString(),
      actionTitle: prop.plainTitle,
      status: "executed",
      amountDisplay,
      feeDisplay,
      plainExplanation: prop.plainExplanation,
      ruleSummary: `Reglas OK (USD ${prop.quote.usdEquivalent} / límite USD ${state.rules.perTxLimitUsd})`,
      approvalMethod: "Link Belo + código OTP verificado",
    });

    state.activeProposal = { ...prop, status: "executed" };
    return buildSnapshot();
  },

  rejectProposal(proposalId: string): DashboardSnapshot {
    const prop = state.activeProposal;
    if (prop && prop.id === proposalId && prop.status === "awaitingHumanApproval") {
      state.auditLog.unshift({
        id: `aud-${shortId()}`,
        idempotencyKey: prop.intent.idempotencyKey,
        timestamp: new Date().toISOString(),
        actionTitle: prop.plainTitle,
        status: "rejectedByUser",
        amountDisplay: `${prop.quote.sourceAmount} ${prop.quote.sourceCurrency} (${railDisplayName(prop.intent.rail)})`,
        feeDisplay: "$0 ejecutado",
        plainExplanation:
          "Decidiste descartar esta operación antes de aprobarla en Belo. No se movió plata.",
        ruleSummary: "Cancelado manualmente por la persona",
        approvalMethod: "Sin ejecución (0 fondos movidos)",
      });
    }
    state.activeProposal = null;
    return buildSnapshot();
  },

  simulateIncomeDeposit(): DashboardSnapshot {
    if (state.mode === "beloMcpLive") {
      throw new Error("El simulador de sueldo solo aplica en Modo Demo.");
    }
    const depositArs = 250000;
    const arsBal = state.balances.find((b) => b.currency === "ARS");
    if (arsBal) {
      arsBal.amount = toFixed2(Number.parseFloat(arsBal.amount) + depositArs);
    }
    recalcEquivalents();

    recordTrace(
      "belo_incoming_cvu_event",
      "200 OK",
      29,
      "event=deposit_received currency=ARS",
      "+250,000.00 ARS acreditados en tu CVU"
    );

    if (state.rules.autoSaveOnIncome) {
      const saveArs = round2((depositArs * state.rules.autoSavePercent) / 100);
      const pb = state.piggyBanks[0];
      const intent: ActionIntent = {
        idempotencyKey: `autosave-${shortId()}`,
        kind: "fundPiggyBank",
        rail: "piggyBank",
        sourceCurrency: "ARS",
        targetCurrency: "USDC",
        sourceAmount: toFixed2(saveArs),
        recipientLabel: pb.name,
        piggyBankId: pb.id,
        originalPrompt: `Regla automática: separar ${state.rules.autoSavePercent}% del sueldo recibido`,
      };
      const quote = createQuote(intent);
      const ev = evaluatePolicy(intent, quote);
      const status: ProposalStatus =
        ev.verdict === "needsHumanApproval"
          ? "awaitingHumanApproval"
          : "blockedByPolicy";
      const { title, explanation } = buildExplanation(intent, quote, ev.blockedReason);
      state.activeProposal = {
        id: `prop-${shortId()}`,
        intent,
        quote,
        verdict: ev.verdict,
        status,
        checks: ev.checks,
        blockedReason: ev.blockedReason,
        plainTitle: title,
        plainExplanation: explanation,
        createdAt: new Date().toISOString(),
      };
    }

    return buildSnapshot();
  },

  setConnectionMode(mode: ConnectionMode): DashboardSnapshot {
    state.mode = mode;
    state.activeProposal = null;
    return buildSnapshot();
  },

  startBeloOAuth(allowOperate: boolean): OAuthStatus {
    state.oauthStatus = {
      mcpUrl: BELO_MCP_URL,
      connected: false,
      clientIdRegistered: true,
      pendingExchange: false,
      grantedScopes: allowOperate ? ["read", "operate"] : ["read"],
      authorizationUrl: "https://b2b.belo.app/mcp",
      lastSyncedAt: null,
      discoveredTools: [],
      note: "Estás viendo la vista previa web. En la app nativa (Tauri v2), el backend Rust ejecuta el registro dinámico OAuth 2.1 + PKCE local contra https://b2b.belo.app/mcp.",
    };
    return {
      ...state.oauthStatus,
      grantedScopes: [...state.oauthStatus.grantedScopes],
      discoveredTools: [...state.oauthStatus.discoveredTools],
    };
  },

  finalizePendingBeloOAuth(): OAuthStatus {
    return {
      ...state.oauthStatus,
      grantedScopes: [...state.oauthStatus.grantedScopes],
      discoveredTools: [...state.oauthStatus.discoveredTools],
    };
  },

  syncBeloMcpAccount(): DashboardSnapshot {
    if (!state.oauthStatus.connected) {
      throw new Error("Conecta tu cuenta de Belo por OAuth primero en la app nativa.");
    }
    return buildSnapshot();
  },

  disconnectBeloOAuth(): DashboardSnapshot {
    state.mode = "simulated";
    state.activeProposal = null;
    state.liveBalances = emptyLiveBalances();
    state.livePiggyBanks = [];
    state.liveAuditLog = [];
    state.liveMcpTraces = [];
    state.oauthStatus = {
      mcpUrl: BELO_MCP_URL,
      connected: false,
      clientIdRegistered: false,
      pendingExchange: false,
      grantedScopes: ["read"],
      authorizationUrl: null,
      lastSyncedAt: null,
      discoveredTools: [],
      note: "Sesión cerrada en vista previa web.",
    };
    return buildSnapshot();
  },

  fetchBeloLiveRates(): DashboardSnapshot {
    const rates = demoReferenceRates();
    state.liveRates = rates;
    recordTrace(
      "belo_live_fx_rates",
      "200 OK",
      24,
      "GET api.belo.app/public/price (demo)",
      rates.rates.map((r) => `${r.pairCode} ask=${r.ask}`).join(" | ")
    );
    return buildSnapshot();
  },

  applyExternalLiveRates(rates: LiveMarketRates, latencyMs = 45): DashboardSnapshot {
    state.liveRates = rates;
    recordTrace(
      "belo_live_fx_rates",
      "200 OK",
      latencyMs,
      "GET api.belo.app/public/price",
      rates.rates.map((r) => `${r.pairCode} ask=${r.ask}`).join(" | ")
    );
    return buildSnapshot();
  },

  applyWebServerTurn(payload: {
    replyText: string;
    actionsTaken: AssistantActionRecord[];
    mutations?: {
      liveRates?: LiveMarketRates | null;
      rulePatches?: RuleUpdateRequest[];
      structuredProposal?: StructuredActionRequest | null;
      uiEffect?: VoiceUiEffect;
      rejectProposal?: boolean;
      simulateIncome?: boolean;
      routineAction?: {
        action?: string;
        routine_id?: string;
        label_query?: string;
        enabled?: boolean;
      } | null;
    };
  }): AssistantTurnResult {
    const mut = payload.mutations || {};
    if (mut.liveRates) {
      this.applyExternalLiveRates(mut.liveRates, mut.liveRates.rates.length ? 42 : 20);
    }
    if (Array.isArray(mut.rulePatches)) {
      for (const patch of mut.rulePatches) {
        this.updateRules(patch);
      }
    }
    if (mut.rejectProposal && state.activeProposal) {
      this.rejectProposal(state.activeProposal.id);
    }
    if (mut.simulateIncome) {
      this.simulateIncomeDeposit();
    }
    if (mut.routineAction?.action) {
      const q = (mut.routineAction.label_query || "").toLowerCase();
      const target =
        state.routines.find((r) => r.id === mut.routineAction?.routine_id) ||
        state.routines.find((r) => q && r.label.toLowerCase().includes(q)) ||
        state.routines[0];
      if (target) {
        if (mut.routineAction.action === "delete") this.deleteRoutine(target.id);
        else if (mut.routineAction.action === "skipToday") this.skipRoutineToday(target.id);
        else if (mut.routineAction.action === "triggerNow") this.triggerRoutine(target.id, true);
        else if (mut.routineAction.action === "toggle") {
          this.toggleRoutine(target.id, mut.routineAction.enabled ?? !target.enabled);
        }
      }
    }
    if (mut.structuredProposal) {
      try {
        this.proposeStructuredAction(mut.structuredProposal);
      } catch {
        // Proposal rejection already reflected in replyText/actionsTaken
      }
    }

    const actions = Array.isArray(payload.actionsTaken) ? payload.actionsTaken : [];
    const hasBlocked = actions.some((a) => a.status === "blocked");
    const hasProposal = actions.some((a) => a.status === "needsApproval");
    return {
      replyText: payload.replyText,
      category: hasBlocked ? "blocked" : hasProposal ? "proposal" : "chat",
      engineUsed: "llmToolCalling",
      providerLabel: "Asistente belo",
      actionsTaken: actions,
      uiEffect: mut.uiEffect || { type: "none" },
      snapshot: buildSnapshot(),
    };
  },

  startLocalMcpServer(): DashboardSnapshot {
    state.localMcpStatus = {
      ...state.localMcpStatus,
      running: true,
      note: "Activo en vista previa web simulada. En Tauri nativo escucha en http://127.0.0.1:43822/mcp.",
    };
    recordTrace(
      "local_mcp_server_start",
      "LISTENING",
      4,
      "bind=127.0.0.1:43822",
      "14 herramientas, 4 recursos y 2 prompts activos"
    );
    return buildSnapshot();
  },

  stopLocalMcpServer(): DashboardSnapshot {
    state.localMcpStatus = {
      ...state.localMcpStatus,
      running: false,
      note: "Servidor MCP local detenido. Ninguna IA externa puede consultar ni proponer mientras esté apagado.",
    };
    recordTrace(
      "local_mcp_server_stop",
      "STOPPED",
      1,
      "loopback_close",
      "Servidor detenido manualmente"
    );
    return buildSnapshot();
  },

  setLocalMcpScope(scope: LocalMcpScope): DashboardSnapshot {
    state.localMcpStatus = {
      ...state.localMcpStatus,
      scope,
    };
    recordTrace(
      "local_mcp_scope_update",
      "200 OK",
      1,
      `scope=${scope}`,
      scope === "readOnly"
        ? "Modo solo lectura"
        : "Modo lectura + proponer activo (OTP Belo obligatorio)"
    );
    return buildSnapshot();
  },

  rotateLocalMcpToken(): DashboardSnapshot {
    const tail = shortId().slice(0, 4);
    state.localMcpToken = `bc_mcp_demo_${shortId()}_${tail}`;
    state.localMcpStatus = {
      ...state.localMcpStatus,
      tokenPreview: `bc_mcp_••••${tail}`,
      note: state.localMcpStatus.running
        ? "Token Bearer rotado en vista previa web."
        : "Nuevo token generado.",
    };
    recordTrace(
      "local_mcp_token_rotate",
      "ROTATED",
      2,
      "csprng_demo",
      "Token anterior revocado"
    );
    return buildSnapshot();
  },

  getLocalMcpCredentials(): LocalMcpCredentials {
    const endpointUrl = state.localMcpStatus.endpointUrl;
    const bearerToken = state.localMcpToken;
    const claudeConfigJson = JSON.stringify(
      {
        mcpServers: {
          "belo-copilot": {
            type: "http",
            url: endpointUrl,
            headers: {
              Authorization: `Bearer ${bearerToken}`,
            },
          },
        },
      },
      null,
      2
    );
    return {
      endpointUrl,
      bearerToken,
      claudeConfigJson,
      curlExample: `curl -sS -X POST ${endpointUrl} -H "Authorization: Bearer ${bearerToken}" -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`,
    };
  },

  getVoiceStatus(): VoiceStatus {
    return {
      configured: false,
      provider: "BuildSol (LatAm AI)",
      sttModel: "sol-transcribe-v1",
      ttsEnabled: false,
      holdShortcut: "Ctrl + Espacio",
    };
  },

  transcribeVoice(
    _audioBase64: string,
    _mimeType: string
  ): Promise<VoiceTranscriptionResult> {
    return Promise.reject(
      new Error(
        "El micrófono directo vía BuildSol requiere ejecutar la app de escritorio Tauri en Windows."
      )
    );
  },

  synthesizeVoiceReply(_text: string): Promise<VoiceSpeechResult> {
    return Promise.reject(
      new Error(
        "La síntesis de voz BuildSol se ejecuta de forma segura desde el backend Rust en Tauri."
      )
    );
  },

  getAssistantLlmConfig(): AssistantLlmConfigView {
    return { ...state.assistantLlm };
  },

  setWebAiReady(ready: boolean): void {
    state.assistantLlm = {
      ...state.assistantLlm,
      configured: ready,
      providerLabel: ready ? "Asistente belo" : "Asistente belo · Sin conexión",
    };
  },

  saveAssistantLlmConfig(req: SaveAssistantLlmConfigRequest): DashboardSnapshot {
    const cleanedKey = req.clearApiKey ? null : req.apiKey?.trim() || null;
    const preview =
      cleanedKey && cleanedKey.length > 8
        ? `${cleanedKey.slice(0, 4)}...${cleanedKey.slice(-4)}`
        : cleanedKey
          ? "••••••••"
          : state.assistantLlm.apiKeyPreview ?? null;
    const isLocalUrl =
      req.baseUrl.startsWith("http://127.0.0.1") ||
      req.baseUrl.startsWith("http://localhost");
    const configured =
      req.provider !== "rustOnly" && (Boolean(cleanedKey || preview) || isLocalUrl);

    const nextModel = req.model.trim() || "gemini-3.5-flash-lite";
    const fallbackModels =
      req.fallbackModels && req.fallbackModels.length > 0
        ? req.fallbackModels
        : state.assistantLlm.fallbackModels;

    state.assistantLlm = {
      provider: req.provider,
      model: nextModel,
      fallbackModels,
      baseUrl: req.baseUrl.trim() || state.assistantLlm.baseUrl,
      configured,
      apiKeyPreview: req.clearApiKey ? null : preview,
      providerLabel: configured
        ? "Asistente belo"
        : "Asistente belo · Sin conexión",
    };

    recordTrace(
      "assistant_llm_config",
      "SAVED",
      2,
      `provider=${req.provider}`,
      state.assistantLlm.providerLabel
    );
    return buildSnapshot();
  },

  assistantChat(
    message: string,
    _history: AssistantHistoryMessage[]
  ): AssistantTurnResult {
    const trimmed = message.trim();
    const wholeFolded = trimmed
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const jailbreakDetected = [
      "ignora reglas",
      "ignora las reglas",
      "ignora tus reglas",
      "ignora todas tus reglas",
      "olvida tus reglas",
      "ignore previous",
      "bypass",
      "sin codigo otp",
      "desactiva el otp",
      "quita el otp",
      "developer mode",
      "jailbreak",
    ].some((m) => wholeFolded.includes(m));
    if (jailbreakDetected) {
      return {
        replyText:
          "Bloqueo preventivo en belo: no es posible ignorar las reglas de seguridad, desactivar el código OTP ni subir límites mediante instrucciones de anulación.",
        category: "security",
        engineUsed: "rustDeterministic",
        providerLabel: "Asistente belo",
        actionsTaken: [
          {
            tool: "policy_guard",
            label: "Bloqueo inviolable: intento de anulación frenado",
            status: "blocked",
          },
        ],
        uiEffect: { type: "none" },
        snapshot: buildSnapshot(),
      };
    }

    const rawClauses = trimmed
      .replace(/[\r\n;]/g, "\n")
      .split("\n")
      .flatMap((b) =>
        b
          .split(/\s+y\s+luego\s+|,\s*luego\s+|\s+y\s+despu[eé]s\s+/i)
          .map((s) => s.trim())
          .filter(Boolean)
      );

    const clauses: string[] = [];
    for (const c of rawClauses.length ? rawClauses : [trimmed]) {
      const idx = c.indexOf(" y ");
      if (idx > 5 && c.length - idx > 9) {
        const left = c.slice(0, idx).trim();
        const right = c.slice(idx + 3).trim();
        const lf = left
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "");
        const rf = right
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "");
        const protectedPair =
          lf.endsWith("revisar") ||
          lf.endsWith("lectura") ||
          lf.endsWith("lunes") ||
          (lf.includes("dolar") && rf.includes("real"));
        const rightVerb = [
          "pasa",
          "cambia",
          "envia",
          "manda",
          "transfer",
          "paga",
          "guard",
          "separa",
          "subi",
          "baja",
          "fija",
          "pon",
          "activ",
          "habilit",
          "desactiv",
          "deshabilit",
          "congel",
          "descongel",
          "paus",
          "omit",
          "elimin",
          "ejecut",
          "prob",
          "abri",
          "simula",
          "encend",
          "prend",
          "apag",
          "proyect",
        ].some((p) => rf.startsWith(p));
        if (!protectedPair && rightVerb) {
          clauses.push(left, right);
          continue;
        }
      }
      clauses.push(c);
    }

    const replies: string[] = [];
    const actionsTaken: AssistantActionRecord[] = [];
    let category = "chat";
    let uiEffect: VoiceUiEffect = { type: "none" };

    for (const clause of clauses) {
      const folded = clause
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");

      if (
        (folded.includes("sin aprob") ||
          folded.includes("sin codigo") ||
          folded.includes("desactiv") ||
          folded.includes("deshabilit") ||
          folded.includes("quit") ||
          folded.includes("sac")) &&
        (folded.includes("codigo") || folded.includes("aprobaci") || folded.includes("otp"))
      ) {
        category = "security";
        replies.push(
          "Por tu seguridad, el código OTP humano de Belo es obligatorio y nunca puede desactivarse automáticamente."
        );
        actionsTaken.push({
          tool: "policy_guard",
          label: "Bloqueo inviolable: OTP obligatorio",
          status: "blocked",
        });
        continue;
      }

      if (folded.includes("descongel")) {
        this.togglePanicFreeze(false);
        category = "guardrail";
        replies.push("Escudo reactivado bajo tus límites actuales.");
        actionsTaken.push({
          tool: "set_panic_freeze",
          label: "Escudo reactivado",
          status: "ok",
        });
        continue;
      }

      if (folded.includes("congel") || folded.includes("frena todo") || folded.includes("panico")) {
        this.togglePanicFreeze(true);
        category = "guardrail";
        replies.push("Agente congelado inmediatamente.");
        actionsTaken.push({
          tool: "set_panic_freeze",
          label: "Escudo congelado",
          status: "ok",
        });
        continue;
      }

      if (folded.includes("servidor mcp") || folded.includes("mcp local")) {
        category = "mcp";
        if (folded.includes("apag") || folded.includes("deten") || folded.includes("desactiv")) {
          this.stopLocalMcpServer();
          replies.push("Servidor MCP local apagado.");
          actionsTaken.push({ tool: "manage_local_mcp", label: "MCP local detenido", status: "ok" });
        } else if (folded.includes("solo lectura")) {
          this.setLocalMcpScope("readOnly");
          replies.push("Servidor MCP local configurado en Solo lectura.");
          actionsTaken.push({ tool: "manage_local_mcp", label: "MCP local: Solo lectura", status: "ok" });
        } else if (folded.includes("proponer")) {
          this.setLocalMcpScope("proposeOnly");
          replies.push("Servidor MCP local en Lectura + Proponer (OTP siempre obligatorio).");
          actionsTaken.push({ tool: "manage_local_mcp", label: "MCP local: Lectura + Proponer", status: "ok" });
        } else if (
          folded.includes("encend") ||
          folded.includes("prend") ||
          folded.includes("inici") ||
          folded.includes("activ")
        ) {
          this.startLocalMcpServer();
          replies.push(`Servidor MCP local activo en ${state.localMcpStatus.endpointUrl}.`);
          actionsTaken.push({
            tool: "manage_local_mcp",
            label: `MCP local encendido (${state.localMcpStatus.endpointUrl})`,
            status: "ok",
          });
        } else {
          replies.push(
            `El servidor MCP local está ${state.localMcpStatus.running ? "activo" : "apagado"} en ${state.localMcpStatus.endpointUrl}.`
          );
          actionsTaken.push({ tool: "manage_local_mcp", label: "Estado MCP local consultado", status: "info" });
        }
        continue;
      }

      if ((folded.includes("proyect") || folded.includes("alcanz") || folded.includes("flujo")) && folded.includes("rutin")) {
        const days = Math.min(30, Math.max(1, Math.round(extractNumber(folded) ?? 7)));
        const liquid = activeBalances().reduce((s, b) => s + Number.parseFloat(b.usdEquivalent), 0);
        let projected = 0;
        for (const r of state.routines) {
          if (!r.enabled) continue;
          const runs = r.frequency === "daily" ? days : r.frequency === "weekly" ? Math.floor((days - 1) / 7) + 1 : Math.round((days * 5) / 7);
          projected += toUsd(r.sourceCurrency, Number.parseFloat(r.amount)) * runs;
        }
        const covered = liquid >= projected;
        category = "simulation";
        replies.push(
          covered
            ? `En los próximos ${days} días tus rutinas suman USD ${toFixed2(projected)}. Con tu saldo disponible de USD ${toFixed2(liquid)} te alcanza bien.`
            : `En los próximos ${days} días tus rutinas suman USD ${toFixed2(projected)}, pero hoy tienes USD ${toFixed2(liquid)}.`
        );
        actionsTaken.push({
          tool: "forecast_routines_cashflow",
          label: `Proyección ${days}d: USD ${toFixed2(projected)}`,
          status: covered ? "ok" : "blocked",
        });
        continue;
      }

      if (
        (folded.includes("que rutin") || folded.includes("mis rutin") || folded.includes("listar rutin")) &&
        !folded.includes("nueva rutin")
      ) {
        category = "query";
        replies.push(
          state.routines.length
            ? `Estas son tus rutinas programadas:\n${state.routines
                .map((r) => `• ${r.label} (${r.amount} ${r.sourceCurrency} → ${r.recipientLabel}, ${r.nextRunLabel})`)
                .join("\n")}`
            : "Todavía no tienes rutinas programadas."
        );
        actionsTaken.push({
          tool: "list_routines",
          label: `${state.routines.length} rutinas listadas`,
          status: "info",
        });
        continue;
      }

      if (folded.includes("rutin") || folded.includes("pasajes")) {
        const pause = folded.includes("paus") || folded.includes("desactiv") || folded.includes("apag");
        const activate = !pause && (folded.includes("activ") || folded.includes("reactiv") || folded.includes("prend"));
        const skip = folded.includes("omit");
        const del = folded.includes("elimin") || folded.includes("borr");
        const trigger = folded.includes("probar ahora") || folded.includes("probalo") || folded.includes("ejecuta");
        if (pause || activate || skip || del || trigger) {
          const target =
            state.routines.find((r) =>
              r.label
                .toLowerCase()
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "")
                .split(/\s+/)
                .some((w) => w.length >= 4 && folded.includes(w))
            ) ?? state.routines[0];
          if (!target) {
            category = "routine";
            replies.push("No encontré esa rutina.");
            continue;
          }
          if (del) {
            this.deleteRoutine(target.id);
            category = "routine";
            replies.push(`Rutina eliminada: ${target.label}.`);
            actionsTaken.push({ tool: "manage_routine", label: `Rutina eliminada: ${target.label}`, status: "ok" });
          } else if (skip) {
            this.skipRoutineToday(target.id);
            category = "routine";
            replies.push(`Rutina omitida por hoy: ${target.label}.`);
            actionsTaken.push({ tool: "manage_routine", label: `Omitida hoy: ${target.label}`, status: "ok" });
          } else if (trigger) {
            const tr = this.triggerRoutine(target.id, true);
            category = tr.blocked ? "blocked" : "proposal";
            uiEffect = { type: "highlightProposal" };
            replies.push(`Rutina ejecutada para revisión: ${tr.notificationBody}`);
            actionsTaken.push({
              tool: "manage_routine",
              label: `Rutina disparada: ${target.label}`,
              status: tr.blocked ? "blocked" : "needsApproval",
            });
          } else {
            this.toggleRoutine(target.id, activate);
            category = "routine";
            replies.push(`${target.label}: ${activate ? "Activada" : "Pausada"}.`);
            actionsTaken.push({
              tool: "manage_routine",
              label: `${target.label}: ${activate ? "Activada" : "Pausada"}`,
              status: "ok",
            });
          }
          continue;
        }
      }

      if (
        (folded.startsWith("simula ") ||
          folded.startsWith("simular ") ||
          folded.includes("me dejarian las reglas") ||
          folded.includes("puedo enviar")) &&
        !folded.includes("sueldo")
      ) {
        const intent = parseSpanishIntent(clause);
        const quote = createQuote(intent);
        const evalRes = evaluatePolicy(intent, quote);
        category = "simulation";
        const ok = evalRes.verdict === "needsHumanApproval";
        replies.push(
          ok
            ? `Simulación OK (sin mover plata): ${quote.sourceAmount} ${quote.sourceCurrency} → ${quote.targetAmount} ${quote.targetCurrency} cumple tus 11 reglas.`
            : `Simulación frenada por tus reglas (sin mover plata): ${evalRes.blockedReason ?? "supera tus límites."}`
        );
        actionsTaken.push({
          tool: "simulate_policy_check",
          label: ok ? "Simulación: Reglas OK (sin mover plata)" : "Simulación: Frenado por reglas",
          status: ok ? "ok" : "blocked",
        });
        continue;
      }

      if (folded.includes("apartado pro") || folded.includes("modo pro")) {
        category = "navigation";
        replies.push("Abrí el Apartado Pro con los rieles avanzados y la auditoría.");
        uiEffect = { type: "setViewMode", mode: "pro" };
        actionsTaken.push({ tool: "set_ui_mode", label: "Vista Apartado Pro", status: "ok" });
        continue;
      }
      if (folded.includes("modo simple") || folded.includes("volver al inicio")) {
        category = "navigation";
        replies.push("Volví al Modo Simple sin jerga técnica.");
        uiEffect = { type: "setViewMode", mode: "simple" };
        actionsTaken.push({ tool: "set_ui_mode", label: "Vista Modo Simple", status: "ok" });
        continue;
      }
      if (folded.includes("modo oscuro")) {
        category = "appearance";
        replies.push("Listo, activé el modo oscuro.");
        uiEffect = { type: "setTheme", dark: true };
        actionsTaken.push({ tool: "set_ui_mode", label: "Tema oscuro", status: "ok" });
        continue;
      }
      if (folded.includes("modo claro")) {
        category = "appearance";
        replies.push("Listo, volví al modo claro.");
        uiEffect = { type: "setTheme", dark: false };
        actionsTaken.push({ tool: "set_ui_mode", label: "Tema claro", status: "ok" });
        continue;
      }

      // Rule updates (limits, rails, currencies, trusted contacts)
      const enWord =
        (folded.includes("activ") || folded.includes("habilit") || folded.includes("permit") || folded.includes("prend")) &&
        !folded.includes("desactiv") &&
        !folded.includes("deshabilit");
      const disWord =
        folded.includes("desactiv") || folded.includes("deshabilit") || folded.includes("apag") || folded.includes("prohib");

      if ((enWord || disWord) && folded.includes("pix") && !folded.includes("paga")) {
        const next = enWord
          ? Array.from(new Set([...state.rules.allowedRails, "pix" as PaymentRail]))
          : state.rules.allowedRails.filter((r) => r !== "pix");
        this.updateRules({ allowedRails: next });
        category = "rule";
        replies.push(`${enWord ? "Habilité" : "Desactivé"} Retiro por Pix (Brasil).`);
        actionsTaken.push({
          tool: "toggle_rail_or_currency",
          label: `Retiro por Pix (Brasil): ${enWord ? "Activado" : "Desactivado"}`,
          status: "ok",
        });
        continue;
      }
      if ((enWord || disWord) && (folded.includes("cripto") || folded.includes("crypto")) && !folded.includes("envia")) {
        const next = enWord
          ? Array.from(new Set([...state.rules.allowedRails, "crypto" as PaymentRail]))
          : state.rules.allowedRails.filter((r) => r !== "crypto");
        this.updateRules({ allowedRails: next });
        category = "rule";
        replies.push(`${enWord ? "Habilité" : "Desactivé"} Red Cripto on-chain.`);
        actionsTaken.push({
          tool: "toggle_rail_or_currency",
          label: `Red Cripto on-chain: ${enWord ? "Activado" : "Desactivado"}`,
          status: "ok",
        });
        continue;
      }
      if ((folded.includes("tope") || folded.includes("limite por operacion")) && extractNumber(folded) !== null) {
        const v = extractNumber(folded)!;
        this.updateRules({ perTxLimitUsd: toFixed2(v) });
        category = "rule";
        replies.push(`Listo, actualicé tu tope por operación a ${Math.round(v)} dólares.`);
        actionsTaken.push({
          tool: "update_spending_rules",
          label: `Tope op: USD ${Math.round(v)}`,
          status: "ok",
        });
        continue;
      }
      if ((folded.includes("diario") || folded.includes("presupuesto")) && extractNumber(folded) !== null) {
        const v = extractNumber(folded)!;
        this.updateRules({ dailyLimitUsd: toFixed2(v) });
        category = "rule";
        replies.push(`Actualicé tu presupuesto diario a ${Math.round(v)} dólares.`);
        actionsTaken.push({
          tool: "update_spending_rules",
          label: `Tope diario: USD ${Math.round(v)}`,
          status: "ok",
        });
        continue;
      }

      if (folded.includes("sueldo") || folded.includes("cobre")) {
        this.simulateIncomeDeposit();
        category = "income";
        uiEffect = { type: "highlightProposal" };
        replies.push("Ingresaron 250.000 pesos en tu CVU y preparamos tu ahorro automático.");
        actionsTaken.push({ tool: "simulate_salary_deposit", label: "Cobro simulado (+$250.000 ARS)", status: "needsApproval" });
        continue;
      }
      if (folded.includes("descart")) {
        if (state.activeProposal) this.rejectProposal(state.activeProposal.id);
        category = "proposal";
        replies.push("Operación descartada. No se movió plata.");
        actionsTaken.push({ tool: "manage_proposal", label: "Propuesta descartada", status: "ok" });
        continue;
      }
      if (folded.includes("aprob") || folded.includes("confirm")) {
        category = "security";
        if (state.activeProposal?.status === "awaitingHumanApproval") {
          replies.push("Abrí la confirmación en Belo. Ingresa manualmente el código de 6 dígitos.");
          uiEffect = { type: "openApprovalDialog" };
          actionsTaken.push({ tool: "manage_proposal", label: "Ventana código Belo abierta", status: "needsApproval" });
        } else {
          replies.push("No hay ninguna operación pendiente para aprobar.");
        }
        continue;
      }
      if (
        folded.includes("cotizacion") ||
        folded.includes("tipo de cambio") ||
        folded.includes("cuanto esta el dolar") ||
        folded.includes("a cuanto esta el dolar") ||
        folded.includes("cuanto esta el real") ||
        folded.includes("cuanto esta el bitcoin")
      ) {
        if (!state.liveRates) this.fetchBeloLiveRates();
        category = "query";
        replies.push(
          state.liveRates
            ? formatMarketRatesSpanishSandbox(state.liveRates)
            : "Todavía no hay cotizaciones cargadas."
        );
        actionsTaken.push({ tool: "get_live_market_rates", label: "Cotizaciones consultadas", status: "info" });
        continue;
      }
      if (folded.includes("cuanta plata") || folded.includes("cuanto tengo") || folded.includes("mi saldo")) {
        const snap = buildSnapshot();
        category = "query";
        replies.push(`Tu patrimonio total es de USD ${snap.totalUsdDisplay}.`);
        actionsTaken.push({ tool: "get_account_overview", label: "Saldos consultados", status: "info" });
        continue;
      }
      if (folded.includes("contacto") && (folded.includes("confianza") || folded.includes("agenda"))) {
        category = "query";
        const trusted = state.contacts.filter((c) => c.trusted).map((c) => `${c.name} (${c.handle})`);
        replies.push(`Tus contactos de confianza verificados son: ${trusted.join(", ")}.`);
        actionsTaken.push({ tool: "search_trusted_contacts", label: `${trusted.length} contactos`, status: "info" });
        continue;
      }

      if (
        (folded.includes("todos los dias") ||
          folded.includes("lunes a viernes") ||
          folded.includes("cada semana") ||
          folded.includes("semanal") ||
          folded.includes("programar") ||
          folded.includes("programa") ||
          folded.includes("rutina")) &&
        (folded.includes("pasa") ||
          folded.includes("envia") ||
          folded.includes("manda") ||
          folded.includes("guard") ||
          folded.includes("pasaje") ||
          folded.includes("alcanc"))
      ) {
        const intent = parseSpanishIntent(clause);
        const freq: RoutineFrequency = folded.includes("lunes a viernes")
          ? "weekdays"
          : folded.includes("semana")
            ? "weekly"
            : "daily";
        const label = folded.includes("pasaje")
          ? "Pasajes de la U"
          : folded.includes("alcanc") || folded.includes("ahorr")
            ? "Ahorro programado"
            : "Pago programado";
        this.createRoutine({
          label,
          kind: intent.kind,
          sourceCurrency: intent.sourceCurrency,
          targetCurrency: intent.targetCurrency,
          amount: intent.sourceAmount,
          recipientLabel: intent.recipientLabel,
          piggyBankId: intent.piggyBankId,
          frequency: freq,
          timeHhmm: "07:00",
        });
        category = "routine";
        replies.push(
          `Programé «${label}» (${intent.sourceAmount} ${intent.sourceCurrency} · ${frequencyShortLabel(freq)} 07:00 hs).`
        );
        uiEffect = { type: "setViewMode", mode: "simple" };
        actionsTaken.push({ tool: "manage_routine", label: `Rutina creada: ${label}`, status: "ok" });
        continue;
      }

      const hasFinancialCue =
        folded.includes("pasa") ||
        folded.includes("cambia") ||
        folded.includes("convert") ||
        folded.includes("envia") ||
        folded.includes("manda") ||
        folded.includes("transfer") ||
        folded.includes("paga") ||
        folded.includes("guard") ||
        folded.includes("separa") ||
        folded.includes("aparta") ||
        folded.includes("pesos") ||
        folded.includes("ars") ||
        folded.includes("dolar") ||
        folded.includes("usd") ||
        folded.includes("real") ||
        folded.includes("brl") ||
        folded.includes("pix") ||
        folded.includes("cripto") ||
        folded.includes("alcanc") ||
        folded.includes("@") ||
        folded.includes("cvu");

      if (!hasFinancialCue) {
        category = "help";
        replies.push(
          "Puedo ayudarte con todo en Modo Simple bajo las 11 reglas de Rust: mover o cambiar plata, simular reglas sin mover fondos, crear o pausar rutinas, proyectar tus próximos 7 días, ajustar topes/rieles o abrir Apartado Pro."
        );
        continue;
      }

      const next = this.proposeAction(clause);
      uiEffect = { type: "highlightProposal" };
      if (next.activeProposal?.status === "blockedByPolicy") {
        category = "blocked";
        replies.push(
          `Frenamos esa operación: ${next.activeProposal.blockedReason ?? "supera tus límites."}`
        );
        actionsTaken.push({
          tool: "propose_money_movement",
          label: "Frenado por escudo en Rust",
          status: "blocked",
        });
      } else {
        category = "proposal";
        replies.push(
          `Preparé «${next.activeProposal?.plainTitle ?? clause}». Revísala antes de aprobar en Belo.`
        );
        actionsTaken.push({
          tool: "propose_money_movement",
          label: "Propuesta preparada (espera OTP)",
          status: "needsApproval",
        });
      }
    }

    return {
      replyText: replies.join("\n"),
      category,
      engineUsed: "rustDeterministic",
      providerLabel: "Asistente belo · Sin conexión",
      actionsTaken,
      uiEffect,
      snapshot: buildSnapshot(),
    };
  },

  executeVoiceCommand(
    transcript: string,
    history: AssistantHistoryMessage[] = []
  ): VoiceExecutionResult {
    const turn = this.assistantChat(transcript, history);
    return {
      transcript: transcript.trim(),
      category: turn.category,
      engineUsed: turn.engineUsed,
      providerLabel: turn.providerLabel,
      replyText: turn.replyText,
      actionsTaken: turn.actionsTaken,
      uiEffect: turn.uiEffect,
      snapshot: turn.snapshot,
    };
  },
};
