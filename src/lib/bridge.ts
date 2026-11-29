import { invoke } from "@tauri-apps/api/core";
import type {
  AssistantHistoryMessage,
  AssistantLlmConfigView,
  AssistantTurnResult,
  ConnectionMode,
  CreateRoutineRequest,
  DashboardSnapshot,
  LiveMarketRates,
  LocalMcpCredentials,
  LocalMcpScope,
  MarketRateItem,
  OAuthStatus,
  RoutineTriggerResult,
  RuleUpdateRequest,
  SaveAssistantLlmConfigRequest,
  StructuredActionRequest,
  VoiceExecutionResult,
  VoiceSpeechResult,
  VoiceStatus,
  VoiceTranscriptionResult,
} from "@/types/belo";
import { sandboxEngine } from "@/lib/sandboxEngine";

interface WebDemoCapabilities {
  backend: boolean;
  assistantReady: boolean;
  voiceReady: boolean;
}

let cachedWebCaps: WebDemoCapabilities | null = null;

async function getWebCapabilities(): Promise<WebDemoCapabilities> {
  if (cachedWebCaps) return cachedWebCaps;
  try {
    const resp = await fetch("./api/capabilities.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (resp.ok) {
      const data = (await resp.json()) as Partial<WebDemoCapabilities>;
      cachedWebCaps = {
        backend: Boolean(data.backend),
        assistantReady: Boolean(data.assistantReady),
        voiceReady: Boolean(data.voiceReady),
      };
      return cachedWebCaps;
    }
  } catch {
    // Static hosting fallback
  }
  cachedWebCaps = { backend: false, assistantReady: false, voiceReady: false };
  return cachedWebCaps;
}

function parseBeloPublicPricesJson(items: unknown): LiveMarketRates | null {
  if (!Array.isArray(items)) return null;
  const byPair = new Map<
    string,
    { bid: string; ask: string; spreadPercent: string }
  >();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const code = String(obj.pairCode ?? "")
      .trim()
      .toUpperCase();
    const bid = Number.parseFloat(String(obj.bid ?? ""));
    const ask = Number.parseFloat(String(obj.ask ?? ""));
    const spread = Math.max(
      0,
      Number.parseFloat(String(obj.spread ?? "0")) || 0
    );
    if (
      code &&
      Number.isFinite(bid) &&
      bid > 0 &&
      Number.isFinite(ask) &&
      ask > 0
    ) {
      byPair.set(code, {
        bid: bid.toFixed(2),
        ask: ask.toFixed(2),
        spreadPercent: spread.toFixed(2),
      });
    }
  }
  const specs: Array<{
    candidates: string[];
    label: string;
    quoteCurrency: string;
  }> = [
    {
      candidates: ["USDC/ARS", "USDT/ARS"],
      label: "Dólar digital",
      quoteCurrency: "ARS",
    },
    { candidates: ["BRL/ARS"], label: "Real Pix", quoteCurrency: "ARS" },
    {
      candidates: ["BTC/USDC", "BTC/USDT"],
      label: "Bitcoin",
      quoteCurrency: "USD",
    },
    {
      candidates: ["ETH/USDC", "ETH/USDT"],
      label: "Ethereum",
      quoteCurrency: "USD",
    },
  ];
  const rates: MarketRateItem[] = [];
  for (const spec of specs) {
    for (const pair of spec.candidates) {
      const found = byPair.get(pair);
      if (found) {
        rates.push({
          pairCode: pair,
          label: spec.label,
          quoteCurrency: spec.quoteCurrency,
          bid: found.bid,
          ask: found.ask,
          spreadPercent: found.spreadPercent,
        });
        break;
      }
    }
  }
  if (rates.length === 0) return null;
  return {
    fetchedAt: new Date().toISOString(),
    sourceLabel: "Belo en vivo (api.belo.app)",
    isLive: true,
    rates,
  };
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

export const beloBridge = {
  runtimeLabel(): string {
    return isTauriRuntime() ? "Núcleo Rust (Tauri v2)" : "Demo Web en Vivo";
  },

  async getDashboardState(): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("get_dashboard_state");
    }
    const caps = await getWebCapabilities();
    if (caps.assistantReady) {
      sandboxEngine.setWebAiReady(true);
    }
    return sandboxEngine.getDashboardState();
  },

  async updateRules(patch: RuleUpdateRequest): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("update_rules", { patch });
    }
    return sandboxEngine.updateRules(patch);
  },

  async togglePanicFreeze(frozen: boolean): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("toggle_panic_freeze", { frozen });
    }
    return sandboxEngine.togglePanicFreeze(frozen);
  },

  async proposeAction(prompt: string): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("propose_action", { prompt });
    }
    return sandboxEngine.proposeAction(prompt);
  },

  async proposeStructuredAction(
    req: StructuredActionRequest
  ): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("propose_structured_action", { req });
    }
    return sandboxEngine.proposeStructuredAction(req);
  },

  async approveProposal(
    proposalId: string,
    otpCode: string
  ): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("approve_proposal", {
        proposalId,
        otpCode,
      });
    }
    return sandboxEngine.approveProposal(proposalId, otpCode);
  },

  async rejectProposal(proposalId: string): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("reject_proposal", { proposalId });
    }
    return sandboxEngine.rejectProposal(proposalId);
  },

  async simulateIncomeDeposit(): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("simulate_income_deposit");
    }
    return sandboxEngine.simulateIncomeDeposit();
  },

  async setConnectionMode(mode: ConnectionMode): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("set_connection_mode", { mode });
    }
    return sandboxEngine.setConnectionMode(mode);
  },

  async startBeloOAuth(allowOperate: boolean): Promise<OAuthStatus> {
    if (isTauriRuntime()) {
      return invoke<OAuthStatus>("start_belo_oauth", { allowOperate });
    }
    return sandboxEngine.startBeloOAuth(allowOperate);
  },

  async finalizePendingBeloOAuth(): Promise<OAuthStatus> {
    if (isTauriRuntime()) {
      return invoke<OAuthStatus>("finalize_pending_belo_oauth");
    }
    return sandboxEngine.finalizePendingBeloOAuth();
  },

  async completeBeloOAuthCallback(callbackUrl: string): Promise<OAuthStatus> {
    if (isTauriRuntime()) {
      return invoke<OAuthStatus>("complete_belo_oauth_callback", {
        callbackUrl,
      });
    }
    return sandboxEngine.startBeloOAuth(true);
  },

  async syncBeloMcpAccount(): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("sync_belo_mcp_account");
    }
    return sandboxEngine.syncBeloMcpAccount();
  },

  async disconnectBeloOAuth(): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("disconnect_belo_oauth");
    }
    return sandboxEngine.disconnectBeloOAuth();
  },

  async fetchBeloLiveRates(): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("fetch_belo_live_rates");
    }
    const started = Date.now();
    try {
      const caps = await getWebCapabilities();
      if (caps.backend) {
        const resp = await fetch("./api/rates", {
          signal: AbortSignal.timeout(5000),
        });
        if (resp.ok) {
          const data = (await resp.json()) as LiveMarketRates & {
            latencyMs?: number;
          };
          return sandboxEngine.applyExternalLiveRates(
            data,
            data.latencyMs ?? Date.now() - started
          );
        }
      }
      const direct = await fetch("https://api.belo.app/public/price", {
        signal: AbortSignal.timeout(5000),
      });
      if (direct.ok) {
        const parsed = parseBeloPublicPricesJson(await direct.json());
        if (parsed) {
          return sandboxEngine.applyExternalLiveRates(
            parsed,
            Date.now() - started
          );
        }
      }
    } catch {
      // Fallback smoothly to offline reference rates
    }
    return sandboxEngine.fetchBeloLiveRates();
  },

  async startLocalMcpServer(): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("start_local_mcp_server");
    }
    return sandboxEngine.startLocalMcpServer();
  },

  async stopLocalMcpServer(): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("stop_local_mcp_server");
    }
    return sandboxEngine.stopLocalMcpServer();
  },

  async setLocalMcpScope(scope: LocalMcpScope): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("set_local_mcp_scope", { scope });
    }
    return sandboxEngine.setLocalMcpScope(scope);
  },

  async rotateLocalMcpToken(): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("rotate_local_mcp_token");
    }
    return sandboxEngine.rotateLocalMcpToken();
  },

  async getLocalMcpCredentials(): Promise<LocalMcpCredentials> {
    if (isTauriRuntime()) {
      return invoke<LocalMcpCredentials>("get_local_mcp_credentials");
    }
    return sandboxEngine.getLocalMcpCredentials();
  },

  async openBeloUrl(url: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>("open_belo_url", { url });
    }
    window.open(url, "_blank", "noopener,noreferrer");
  },

  async createRoutine(req: CreateRoutineRequest): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("create_routine", { req });
    }
    return sandboxEngine.createRoutine(req);
  },

  async toggleRoutine(
    routineId: string,
    enabled: boolean
  ): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("toggle_routine", { routineId, enabled });
    }
    return sandboxEngine.toggleRoutine(routineId, enabled);
  },

  async skipRoutineToday(routineId: string): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("skip_routine_today", { routineId });
    }
    return sandboxEngine.skipRoutineToday(routineId);
  },

  async deleteRoutine(routineId: string): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("delete_routine", { routineId });
    }
    return sandboxEngine.deleteRoutine(routineId);
  },

  async triggerRoutine(
    routineId: string,
    forceDemo = true
  ): Promise<RoutineTriggerResult> {
    if (isTauriRuntime()) {
      return invoke<RoutineTriggerResult>("trigger_routine", {
        routineId,
        forceDemo,
      });
    }
    return sandboxEngine.triggerRoutine(routineId, forceDemo);
  },

  async getVoiceStatus(): Promise<VoiceStatus> {
    if (isTauriRuntime()) {
      return invoke<VoiceStatus>("get_voice_status");
    }
    const caps = await getWebCapabilities();
    if (caps.voiceReady) {
      return {
        configured: true,
        provider: "BuildSol (LatAm AI)",
        sttModel: "sol-transcribe-v1",
        ttsEnabled: true,
        holdShortcut: "Ctrl + Espacio",
      };
    }
    return sandboxEngine.getVoiceStatus();
  },

  async transcribeVoice(
    audioBase64: string,
    mimeType: string
  ): Promise<VoiceTranscriptionResult> {
    if (isTauriRuntime()) {
      return invoke<VoiceTranscriptionResult>("transcribe_voice", {
        audioBase64,
        mimeType,
      });
    }
    const caps = await getWebCapabilities();
    if (caps.voiceReady) {
      const resp = await fetch("./api/voice/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audioBase64, mimeType }),
      });
      const json = (await resp.json()) as VoiceTranscriptionResult & {
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(json.error || "No pudimos transcribir tu voz.");
      }
      return json;
    }
    return sandboxEngine.transcribeVoice(audioBase64, mimeType);
  },

  async executeVoiceCommand(
    transcript: string,
    history: AssistantHistoryMessage[] = []
  ): Promise<VoiceExecutionResult> {
    if (isTauriRuntime()) {
      return invoke<VoiceExecutionResult>("execute_voice_command", {
        transcript,
        history,
      });
    }
    const turn = await beloBridge.assistantChat(transcript, history, true);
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

  async synthesizeVoiceReply(text: string): Promise<VoiceSpeechResult> {
    if (isTauriRuntime()) {
      return invoke<VoiceSpeechResult>("synthesize_voice_reply", { text });
    }
    const caps = await getWebCapabilities();
    if (caps.voiceReady) {
      const resp = await fetch("./api/voice/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const json = (await resp.json()) as VoiceSpeechResult & {
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(json.error || "No pudimos generar el audio.");
      }
      return json;
    }
    return sandboxEngine.synthesizeVoiceReply(text);
  },

  async assistantChat(
    message: string,
    history: AssistantHistoryMessage[],
    isVoice = false
  ): Promise<AssistantTurnResult> {
    if (isTauriRuntime()) {
      return invoke<AssistantTurnResult>("assistant_chat", { message, history });
    }
    const caps = await getWebCapabilities();
    if (caps.assistantReady) {
      try {
        const snapshot = await sandboxEngine.getDashboardState();
        const resp = await fetch("./api/assistant", {
          method: "POST",
          signal: AbortSignal.timeout(12000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message, history, snapshot, isVoice }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            ok?: boolean;
            replyText?: string;
            actionsTaken?: AssistantTurnResult["actionsTaken"];
            mutations?: Parameters<typeof sandboxEngine.applyWebServerTurn>[0]["mutations"];
          };
          if (data.ok && data.replyText) {
            return sandboxEngine.applyWebServerTurn({
              replyText: data.replyText,
              actionsTaken: data.actionsTaken || [],
              mutations: data.mutations,
            });
          }
        }
      } catch {
        // Fallback to deterministic browser engine on timeout/rate limit
      }
    }
    return sandboxEngine.assistantChat(message, history);
  },

  async getAssistantLlmConfig(): Promise<AssistantLlmConfigView> {
    if (isTauriRuntime()) {
      return invoke<AssistantLlmConfigView>("get_assistant_llm_config");
    }
    return sandboxEngine.getAssistantLlmConfig();
  },

  async saveAssistantLlmConfig(
    req: SaveAssistantLlmConfigRequest
  ): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("save_assistant_llm_config", { req });
    }
    return sandboxEngine.saveAssistantLlmConfig(req);
  },
};
