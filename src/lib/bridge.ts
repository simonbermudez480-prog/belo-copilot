import { invoke } from "@tauri-apps/api/core";
import type {
  AssistantHistoryMessage,
  AssistantLlmConfigView,
  AssistantTurnResult,
  ConnectionMode,
  CreateRoutineRequest,
  DashboardSnapshot,
  LocalMcpCredentials,
  LocalMcpScope,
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

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

export const beloBridge = {
  runtimeLabel(): string {
    return isTauriRuntime() ? "Núcleo Rust (Tauri v2)" : "Vista Web Simulada";
  },

  async getDashboardState(): Promise<DashboardSnapshot> {
    if (isTauriRuntime()) {
      return invoke<DashboardSnapshot>("get_dashboard_state");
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
    return sandboxEngine.executeVoiceCommand(transcript, history);
  },

  async synthesizeVoiceReply(text: string): Promise<VoiceSpeechResult> {
    if (isTauriRuntime()) {
      return invoke<VoiceSpeechResult>("synthesize_voice_reply", { text });
    }
    return sandboxEngine.synthesizeVoiceReply(text);
  },

  async assistantChat(
    message: string,
    history: AssistantHistoryMessage[]
  ): Promise<AssistantTurnResult> {
    if (isTauriRuntime()) {
      return invoke<AssistantTurnResult>("assistant_chat", { message, history });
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
