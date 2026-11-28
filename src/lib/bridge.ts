import { invoke } from "@tauri-apps/api/core";
import type {
  ConnectionMode,
  DashboardSnapshot,
  OAuthStatus,
  RuleUpdateRequest,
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

  async openBeloUrl(url: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>("open_belo_url", { url });
    }
    window.open(url, "_blank", "noopener,noreferrer");
  },
};
