import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { SidebarRail, type AppViewMode } from "@/components/SidebarRail";
import { SimpleView } from "@/components/SimpleView";
import { ProView } from "@/components/ProView";
import { ApprovalDialog } from "@/components/ApprovalDialog";
import { BeloConnectDialog } from "@/components/BeloConnectDialog";
import { beloBridge } from "@/lib/bridge";
import type {
  ConnectionMode,
  DashboardSnapshot,
  RuleUpdateRequest,
} from "@/types/belo";

export function App() {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [viewMode, setViewMode] = useState<AppViewMode>("simple");
  const [dark, setDark] = useState(false);
  const [busy, setBusy] = useState(false);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const data = await beloBridge.getDashboardState();
        setSnapshot(data);
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, []);

  const toggleDark = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  };

  const runAction = async (
    fn: () => Promise<DashboardSnapshot>,
    successMsg?: string
  ) => {
    setBusy(true);
    setBannerError(null);
    if (successMsg) setBannerSuccess(null);
    try {
      const next = await fn();
      setSnapshot(next);
      if (successMsg) {
        setBannerSuccess(successMsg);
      }
      return next;
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handlePropose = async (prompt: string) => {
    setBannerSuccess(null);
    const next = await runAction(() => beloBridge.proposeAction(prompt));
    if (next?.activeProposal?.status === "awaitingHumanApproval") {
      setApprovalError(null);
    }
  };

  const handleApprove = async (proposalId: string, otpCode: string) => {
    setBusy(true);
    setApprovalError(null);
    try {
      const next = await beloBridge.approveProposal(proposalId, otpCode);
      setSnapshot(next);
      setApprovalOpen(false);
      setBannerSuccess(
        "Operación confirmada con código Belo. Saldo y registro actualizados."
      );
    } catch (err) {
      setApprovalError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (proposalId: string) => {
    await runAction(
      () => beloBridge.rejectProposal(proposalId),
      "Operación descartada. No se movió plata."
    );
    setApprovalOpen(false);
  };

  const handleUpdateRules = async (patch: RuleUpdateRequest) => {
    await runAction(() => beloBridge.updateRules(patch));
  };

  const handleTogglePanic = async () => {
    if (!snapshot) return;
    const nextFrozen = !snapshot.rules.panicFrozen;
    await runAction(
      () => beloBridge.togglePanicFreeze(nextFrozen),
      nextFrozen
        ? "Agente congelado inmediatamente."
        : "Escudo reactivado bajo tus límites."
    );
  };

  const handleSimulateSalary = async () => {
    const next = await runAction(
      () => beloBridge.simulateIncomeDeposit(),
      "Ingresaron $250.000 ARS. El copiloto preparó tu ahorro automático para aprobar."
    );
    if (next?.activeProposal?.status === "awaitingHumanApproval") {
      setApprovalError(null);
    }
  };

  const handleSelectMode = async (mode: ConnectionMode) => {
    await runAction(() => beloBridge.setConnectionMode(mode));
  };

  const handleStartOAuth = async (allowOperate: boolean) => {
    if (!snapshot) return;
    setBusy(true);
    setBannerError(null);
    try {
      const oauthStatus = await beloBridge.startBeloOAuth(allowOperate);
      setSnapshot({ ...snapshot, mode: "beloMcpLive", oauthStatus });
      await beloBridge.setConnectionMode("beloMcpLive");
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!snapshot) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <p className="text-sm text-muted-foreground">
          Cargando belo Copilot...
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground lg:flex-row">
      <SidebarRail
        snapshot={snapshot}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        connectionMode={snapshot.mode}
        oauthConnected={snapshot.oauthStatus.connected}
        panicFrozen={snapshot.rules.panicFrozen}
        dark={dark}
        runtimeLabel={beloBridge.runtimeLabel()}
        onOpenConnect={() => setConnectOpen(true)}
        onTogglePanic={handleTogglePanic}
        onToggleDark={toggleDark}
      />

      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:px-10 lg:py-8">
        <div className="mx-auto max-w-6xl space-y-6">
          {bannerError && (
            <div
              role="alert"
              className="flex items-center gap-2.5 rounded-xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-sm text-foreground"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
              <span>{bannerError}</span>
            </div>
          )}

          {bannerSuccess && (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-xl border border-success/35 bg-success/10 px-4 py-3 text-sm text-foreground"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
              <span>{bannerSuccess}</span>
            </div>
          )}

          {viewMode === "simple" ? (
            <SimpleView
              snapshot={snapshot}
              busy={busy}
              onPropose={handlePropose}
              onOpenApproval={() => {
                setApprovalError(null);
                setApprovalOpen(true);
              }}
              onRejectProposal={handleReject}
              onUpdateRules={handleUpdateRules}
              onSimulateSalary={handleSimulateSalary}
              onOpenPro={() => setViewMode("pro")}
            />
          ) : (
            <ProView
              snapshot={snapshot}
              onUpdateRules={handleUpdateRules}
              onOpenConnect={() => setConnectOpen(true)}
            />
          )}
        </div>
      </main>

      <ApprovalDialog
        open={approvalOpen}
        onOpenChange={setApprovalOpen}
        proposal={snapshot.activeProposal}
        mode={snapshot.mode}
        busy={busy}
        error={approvalError}
        onConfirm={handleApprove}
        onDiscard={handleReject}
      />

      <BeloConnectDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        mode={snapshot.mode}
        oauthStatus={snapshot.oauthStatus}
        busy={busy}
        onSelectMode={handleSelectMode}
        onStartOAuth={handleStartOAuth}
      />
    </div>
  );
}

export default App;
