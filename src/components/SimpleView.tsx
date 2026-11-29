import { useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Ban,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
  PiggyBank,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  SkipForward,
  Trash2,
  Wifi,
  XCircle,
} from "lucide-react";
import {
  AssistantCopilotCard,
  type AssistantChatEntry,
} from "@/components/AssistantCopilotCard";
import type { MoveMoneyTab } from "@/components/MoveMoneyDialog";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  formatAmount,
  formatMoney,
  formatTimeShort,
  statusLabel,
} from "@/lib/format";
import type {
  DashboardSnapshot,
  PaymentRail,
  RuleUpdateRequest,
  VoiceStatus,
} from "@/types/belo";
import { cn } from "@/lib/utils";

type SimpleSecondaryTab = "rules" | "routines" | "rates" | "activity";

interface SimpleViewProps {
  snapshot: DashboardSnapshot;
  busy: boolean;
  ratesLoading: boolean;
  assistantMessages: AssistantChatEntry[];
  voiceStatus: VoiceStatus | null;
  ttsEnabled: boolean;
  isSpeaking: boolean;
  onToggleTts: () => void;
  onStopSpeaking: () => void;
  onRecordingStateChange?: (recording: boolean) => void;
  onTranscribeAndExecute: (
    audioBase64: string,
    mimeType: string
  ) => Promise<void>;
  onSendAssistantMessage: (message: string) => void;
  onClearAssistantChat: () => void;
  onOpenMoveMoney: (tab: MoveMoneyTab) => void;
  onOpenRoutineDialog: () => void;
  onToggleRoutine: (routineId: string, enabled: boolean) => void;
  onSkipRoutineToday: (routineId: string) => void;
  onDeleteRoutine: (routineId: string) => void;
  onTriggerRoutine: (routineId: string) => void;
  onOpenApproval: () => void;
  onRejectProposal: (proposalId: string) => void;
  onUpdateRules: (patch: RuleUpdateRequest) => void;
  onSimulateSalary: () => void;
  onOpenPro: () => void;
  onSyncBeloAccount: () => void;
  onRefreshLiveRates: () => void;
  onOpenConnect: () => void;
}

export function SimpleView({
  snapshot,
  busy,
  ratesLoading,
  assistantMessages,
  voiceStatus,
  ttsEnabled,
  isSpeaking,
  onToggleTts,
  onStopSpeaking,
  onRecordingStateChange,
  onTranscribeAndExecute,
  onSendAssistantMessage,
  onClearAssistantChat,
  onOpenMoveMoney,
  onOpenRoutineDialog,
  onToggleRoutine,
  onSkipRoutineToday,
  onDeleteRoutine,
  onTriggerRoutine,
  onOpenApproval,
  onRejectProposal,
  onUpdateRules,
  onSimulateSalary,
  onOpenPro,
  onSyncBeloAccount,
  onRefreshLiveRates,
  onOpenConnect,
}: SimpleViewProps) {
  const [showChecks, setShowChecks] = useState(false);
  const [activeTab, setActiveTab] = useState<SimpleSecondaryTab>("rules");

  const { rules, balances, piggyBanks, activeProposal, routines, auditLog, liveRates } =
    snapshot;
  const totalPiggyUsd = piggyBanks.reduce(
    (sum, p) => sum + Number.parseFloat(p.balance),
    0
  );
  const perTxLimit = Number.parseFloat(rules.perTxLimitUsd);
  const dailyLimit = Number.parseFloat(rules.dailyLimitUsd);
  const dailySpent = Number.parseFloat(rules.dailySpentUsd);
  const dailyPct =
    dailyLimit > 0 ? Math.min(100, Math.round((dailySpent / dailyLimit) * 100)) : 0;
  const pixEnabled = rules.allowedRails.includes("pix");

  const togglePixRail = (checked: boolean) => {
    const next: PaymentRail[] = checked
      ? Array.from(new Set([...rules.allowedRails, "pix"]))
      : rules.allowedRails.filter((r) => r !== "pix");
    onUpdateRules({ allowedRails: next });
  };

  const ars = balances.find((b) => b.currency === "ARS");
  const usdc = balances.find((b) => b.currency === "USDC");
  const brl = balances.find((b) => b.currency === "BRL");

  const passedCount =
    activeProposal?.checks.filter((c) => c.passed).length ?? 0;
  const totalCount = activeProposal?.checks.length ?? 0;
  const failedChecks =
    activeProposal?.checks.filter((c) => !c.passed) ?? [];

  return (
    <div className="space-y-6">
      {/* COMPACT HERO VAULT STRIP — Calm context bar above the conversational AI canvas */}
      <section
        aria-label="Patrimonio y estado del escudo"
        className="belo-vault rounded-2xl px-5 py-4 sm:px-6 sm:py-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-white/75">
                Patrimonio disponible
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                  rules.panicFrozen
                    ? "border border-red-300/30 bg-red-500/25 text-red-100"
                    : "border border-white/15 bg-white/12 text-white/90"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    rules.panicFrozen ? "bg-red-300" : "bg-emerald-300"
                  )}
                />
                {rules.panicFrozen ? "Agente congelado" : "Escudo activo"}
              </span>
              {snapshot.mode === "beloMcpLive" &&
                (snapshot.oauthStatus.connected ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onSyncBeloAccount}
                    className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white transition-colors hover:bg-white/25 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Sincronizar</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onOpenConnect}
                    className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white transition-colors hover:bg-white/25 disabled:opacity-50"
                  >
                    <Wifi className="h-3 w-3" />
                    <span>Conectar Belo MCP</span>
                  </button>
                ))}
            </div>
            <p className="text-3xl sm:text-4xl font-semibold tracking-[-0.03em] text-white tabular-nums leading-tight">
              USD {formatAmount(snapshot.totalUsdDisplay)}
            </p>
          </div>

          {/* Compact Daily Shield Gauge */}
          <div className="w-full sm:w-60 space-y-1.5 rounded-xl border border-white/12 bg-black/20 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-white/75">Presupuesto hoy</span>
              <span className="font-semibold text-white tabular-nums">
                {dailyPct}% · USD {formatAmount(dailySpent)} / {formatAmount(dailyLimit, 0)}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-emerald-300 transition-all duration-300"
                style={{ width: `${dailyPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Hairline Currency Readout Strip */}
        <div className="grid grid-cols-2 gap-3 border-t border-white/15 pt-3.5 sm:grid-cols-4">
          <div className="min-w-0">
            <p className="text-[11px] text-white/70">Pesos argentinos</p>
            <p className="mt-0.5 whitespace-nowrap text-sm sm:text-base font-semibold text-white tabular-nums">
              {ars ? formatMoney(ars.amount, "ARS") : "$ 0,00"}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-white/70">Dólares digitales</p>
            <p className="mt-0.5 whitespace-nowrap text-sm sm:text-base font-semibold text-white tabular-nums">
              {usdc ? formatMoney(usdc.amount, "USDC") : "USD 0,00"}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-white/70">Reales para Pix</p>
            <p className="mt-0.5 whitespace-nowrap text-sm sm:text-base font-semibold text-white tabular-nums">
              {brl ? formatMoney(brl.amount, "BRL") : "R$ 0,00"}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-white/70">Alcancías · 4,8%</p>
            <p className="mt-0.5 whitespace-nowrap text-sm sm:text-base font-semibold text-emerald-200 tabular-nums">
              USD {formatAmount(totalPiggyUsd)}
            </p>
          </div>
        </div>
      </section>

      {/* Compact Quick-Action Pills */}
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-2">
        {[
          { tab: "convert" as const, label: "Cambiar", icon: ArrowLeftRight },
          { tab: "send" as const, label: "Enviar", icon: Send },
          { tab: "pix" as const, label: "Pagar Pix", icon: QrCode },
          { tab: "piggy" as const, label: "Alcancía", icon: PiggyBank },
        ].map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.tab}
              type="button"
              disabled={busy}
              onClick={() => onOpenMoveMoney(action.tab)}
              className="inline-flex h-9 items-center gap-2 rounded-full border border-border bg-card/85 px-3.5 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <Icon className="h-3.5 w-3.5 text-primary" />
              <span>{action.label}</span>
            </button>
          );
        })}
      </div>

      {/* CENTERPIECE: Modern Gemini / Claude Conversational Canvas + Integrated Voice Composer */}
      <AssistantCopilotCard
        configured={snapshot.assistantLlm.configured}
        activeProposal={activeProposal}
        messages={assistantMessages}
        busy={busy}
        voiceStatus={voiceStatus}
        ttsEnabled={ttsEnabled}
        isSpeaking={isSpeaking}
        onToggleTts={onToggleTts}
        onStopSpeaking={onStopSpeaking}
        onRecordingStateChange={onRecordingStateChange}
        onTranscribeAndExecute={onTranscribeAndExecute}
        onSendMessage={onSendAssistantMessage}
        onClearChat={onClearAssistantChat}
        onOpenApproval={onOpenApproval}
      />

      {/* Active Proposal / Decision Receipt (shown directly when triggered) */}
      {activeProposal && (
        <section
          aria-label="Propuesta actual del copiloto"
          className="surface-sheet mx-auto w-full max-w-4xl overflow-hidden rounded-2xl"
        >
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-2 border-b border-border px-6 py-3 text-xs font-medium",
              activeProposal.status === "blockedByPolicy" &&
                "bg-red-500/10 text-red-800 dark:text-red-300",
              activeProposal.status === "awaitingHumanApproval" &&
                "bg-amber-500/10 text-amber-900 dark:text-amber-300",
              activeProposal.status === "executed" &&
                "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
            )}
          >
            <span className="inline-flex items-center gap-1.5">
              {activeProposal.status === "blockedByPolicy" && (
                <Ban className="h-3.5 w-3.5" />
              )}
              {activeProposal.status === "awaitingHumanApproval" && (
                <Clock className="h-3.5 w-3.5" />
              )}
              {activeProposal.status === "executed" && (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>{statusLabel(activeProposal.status).text}</span>
            </span>
            <span className="font-mono text-[11px] opacity-80">
              {activeProposal.quote.quoteId}
            </span>
          </div>

          <div className="space-y-5 p-6">
            <div className="space-y-1.5">
              <h3 className="text-xl font-semibold tracking-tight text-foreground">
                {activeProposal.plainTitle}
              </h3>
              <p className="max-w-[62ch] text-sm text-muted-foreground leading-relaxed">
                {activeProposal.plainExplanation}
              </p>
            </div>

            <div className="grid gap-4 border-y border-border py-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">Sale de tu cuenta</p>
                <p className="mt-0.5 text-base font-semibold text-foreground tabular-nums">
                  {formatMoney(
                    activeProposal.quote.sourceAmount,
                    activeProposal.quote.sourceCurrency
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  Llega o se acredita
                </p>
                <p className="mt-0.5 text-base font-semibold text-primary tabular-nums">
                  {formatMoney(
                    activeProposal.quote.targetAmount,
                    activeProposal.quote.targetCurrency
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Comisión exacta</p>
                <p className="mt-0.5 text-base font-semibold text-foreground tabular-nums">
                  {Number.parseFloat(activeProposal.quote.feePercent) === 0
                    ? "0,00% (Gratis)"
                    : `${formatAmount(activeProposal.quote.feeAmountSource)} ${activeProposal.quote.sourceCurrency} (${activeProposal.quote.feePercent}%)`}
                </p>
              </div>
            </div>

            {failedChecks.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-destructive">
                  Motivo exacto del freno automático:
                </p>
                <ul className="divide-y divide-border border-y border-destructive/25 text-xs">
                  {failedChecks.map((chk) => (
                    <li key={chk.code} className="flex items-start gap-2 py-2.5">
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                      <div>
                        <span className="font-semibold text-foreground">
                          {chk.label}:{" "}
                        </span>
                        <span className="text-muted-foreground">
                          {chk.detail}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <button
                type="button"
                onClick={() => setShowChecks((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-success" />
                <span>
                  {passedCount} de {totalCount} verificaciones de seguridad
                </span>
                {showChecks ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {showChecks && (
                <div className="mt-3 divide-y divide-border border-t border-border text-xs">
                  {activeProposal.checks.map((chk) => (
                    <div
                      key={chk.code}
                      className="flex items-start gap-2.5 py-2"
                    >
                      {chk.passed ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                      ) : (
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                      )}
                      <div>
                        <span className="font-medium text-foreground">
                          {chk.label}:{" "}
                        </span>
                        <span className="text-muted-foreground">
                          {chk.detail}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {activeProposal.status === "awaitingHumanApproval" && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button onClick={onOpenApproval} disabled={busy}>
                  <ShieldCheck className="h-4 w-4" />
                  <span>Revisar y aprobar en Belo</span>
                  <ArrowUpRight className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => onRejectProposal(activeProposal.id)}
                >
                  Descartar
                </Button>
              </div>
            )}

            {activeProposal.status === "blockedByPolicy" && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-xs text-muted-foreground">
                <span>
                  No se movió plata. Si quieres cambiar límites avanzados o
                  habilitar otro riel, puedes hacerlo en Apartado Pro.
                </span>
                <Button variant="outline" size="sm" onClick={onOpenPro}>
                  Ir a Apartado Pro
                </Button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ORGANIZED SECONDARY MODULES BELOW CHAT IN CLEAN TABS */}
      <section
        aria-label="Controles y seguimiento en Modo Simple"
        className="mx-auto w-full max-w-4xl space-y-4 border-t border-border pt-6"
      >
        <div
          role="tablist"
          aria-label="Herramientas de Modo Simple"
          className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-2xl border border-border bg-card/75 p-1"
        >
          {(
            [
              { id: "rules", label: "Tus reglas" },
              {
                id: "routines",
                label: `Rutinas y alcancías (${routines.length})`,
              },
              { id: "rates", label: "Cotizaciones" },
              { id: "activity", label: `Actividad y guía (${auditLog.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "rounded-xl px-3.5 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                activeTab === tab.id
                  ? "bg-[#5b21b6] text-white dark:bg-[#6d28d9] dark:text-white"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: Clear Rules */}
        {activeTab === "rules" && (
          <div className="surface-sheet rounded-2xl p-6 space-y-1">
            <div className="pb-3">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                Tus reglas claras
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Define hasta dónde puede proponer el asistente.
              </p>
            </div>

            <div className="divide-y divide-border">
              <div className="space-y-2.5 py-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-foreground">
                    Tope por operación
                  </span>
                  <span className="font-mono text-sm font-semibold text-primary tabular-nums">
                    USD {formatAmount(perTxLimit, 0)}
                  </span>
                </div>
                <Slider
                  value={[perTxLimit]}
                  min={25}
                  max={1000}
                  step={25}
                  aria-label="Tope por operación en dólares"
                  onValueChange={(vals) => {
                    if (vals[0] !== undefined) {
                      onUpdateRules({ perTxLimitUsd: String(vals[0]) });
                    }
                  }}
                />
              </div>

              <div className="space-y-2.5 py-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-foreground">
                    Presupuesto máximo diario
                  </span>
                  <span className="font-mono text-sm font-semibold text-foreground tabular-nums">
                    USD {formatAmount(dailyLimit, 0)}
                  </span>
                </div>
                <Slider
                  value={[dailyLimit]}
                  min={50}
                  max={2000}
                  step={50}
                  aria-label="Presupuesto máximo diario en dólares"
                  onValueChange={(vals) => {
                    if (vals[0] !== undefined) {
                      onUpdateRules({ dailyLimitUsd: String(vals[0]) });
                    }
                  }}
                />
              </div>

              <div className="space-y-3 py-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      Separar ahorro al cobrar
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Propone apartar {rules.autoSavePercent}% a tu alcancía
                    </p>
                  </div>
                  <Switch
                    checked={rules.autoSaveOnIncome}
                    aria-label="Activar ahorro automático al recibir ingresos"
                    onCheckedChange={(checked) =>
                      onUpdateRules({ autoSaveOnIncome: checked })
                    }
                  />
                </div>
                {rules.autoSaveOnIncome && (
                  <Slider
                    value={[rules.autoSavePercent]}
                    min={5}
                    max={50}
                    step={5}
                    aria-label="Porcentaje de ahorro automático"
                    onValueChange={(vals) => {
                      if (vals[0] !== undefined) {
                        onUpdateRules({ autoSavePercent: vals[0] });
                      }
                    }}
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-3 py-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Pagos por Pix (Brasil)
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Paga en reales desde tu saldo sin efectivo
                  </p>
                </div>
                <Switch
                  checked={pixEnabled}
                  aria-label="Permitir pagos por Pix"
                  onCheckedChange={togglePixRail}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Código por correo Belo
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Siempre requerido para mover dinero
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Obligatoria</span>
                </span>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Scheduled Routines & Piggy Banks */}
        {activeTab === "routines" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="surface-sheet rounded-2xl p-5 sm:p-6 space-y-4 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 shrink-0 text-primary" />
                    <h3 className="text-base font-semibold tracking-tight text-foreground">
                      Rutinas programadas
                    </h3>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Pagos o ahorros con aviso push y aprobación humana.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={onOpenRoutineDialog}
                  className="shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Nueva rutina</span>
                </Button>
              </div>

              {routines.length === 0 ? (
                <div className="surface-well rounded-xl p-4 text-xs text-muted-foreground">
                  Aún no tienes rutinas programadas. Toca «Nueva rutina» o pídele al asistente crear una.
                </div>
              ) : (
                <div className="space-y-3">
                  {routines.map((routine) => (
                    <article
                      key={routine.id}
                      className={cn(
                        "rounded-xl border border-border bg-background/60 p-3.5 space-y-2.5 transition-opacity",
                        !routine.enabled && "opacity-70"
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-semibold text-foreground break-words">
                              {routine.label}
                            </h4>
                            <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
                              <BellRing className="h-3 w-3 shrink-0" />
                              <span>{routine.nextRunLabel}</span>
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground tabular-nums break-words">
                            <span className="font-semibold text-foreground">
                              {formatMoney(routine.amount, routine.sourceCurrency)}
                            </span>{" "}
                            → {routine.recipientLabel}
                          </p>
                        </div>
                        <Switch
                          checked={routine.enabled}
                          aria-label={`Activar rutina ${routine.label}`}
                          onCheckedChange={(checked) =>
                            onToggleRoutine(routine.id, checked)
                          }
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-2.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={busy || !routine.enabled}
                          onClick={() => onTriggerRoutine(routine.id)}
                          className="h-8 text-xs"
                        >
                          <Play className="h-3 w-3" />
                          <span>Probar ahora</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy || !routine.enabled}
                          onClick={() => onSkipRoutineToday(routine.id)}
                          className="h-8 text-xs"
                        >
                          <SkipForward className="h-3.5 w-3.5" />
                          <span>Omitir hoy</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          aria-label={`Eliminar rutina ${routine.label}`}
                          onClick={() => onDeleteRoutine(routine.id)}
                          className="ml-auto h-8 px-2 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            <div className="surface-sheet rounded-2xl p-5 sm:p-6 space-y-3 lg:col-span-5">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                Tus alcancías activas
              </h3>
              {piggyBanks.length === 0 ? (
                <div className="surface-well rounded-xl p-4 text-xs text-muted-foreground">
                  Sin alcancías activas en esta cuenta por ahora.
                </div>
              ) : (
                <div className="divide-y divide-border border-y border-border">
                  {piggyBanks.map((pb) => {
                    const bal = Number.parseFloat(pb.balance);
                    const goal = Number.parseFloat(pb.goal);
                    const pct =
                      goal > 0 ? Math.min(100, Math.round((bal / goal) * 100)) : 0;
                    return (
                      <div key={pb.id} className="space-y-2 py-3.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            {pb.name}
                          </span>
                          <span className="text-xs font-medium text-success tabular-nums">
                            {pb.annualYieldPercent}% anual
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                          <span>
                            USD {formatAmount(bal)} de USD {formatAmount(goal)}
                          </span>
                          <span>{pct}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: Live Market Rates */}
        {activeTab === "rates" && (
          <div className="surface-sheet rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h3 className="text-base font-semibold text-foreground">
                  Cotizaciones de Belo
                </h3>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                    liveRates?.isLive
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : liveRates
                        ? "bg-muted text-muted-foreground"
                        : "bg-secondary text-primary"
                  )}
                >
                  {liveRates?.isLive
                    ? "En vivo · $0 requerido"
                    : liveRates
                      ? "Referencia Demo"
                      : "Sin fondear"}
                </span>
                {liveRates && (
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {formatTimeShort(liveRates.fetchedAt)}
                  </span>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || ratesLoading}
                onClick={onRefreshLiveRates}
                className="h-8 gap-1.5 text-xs shrink-0"
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", ratesLoading && "animate-spin")}
                />
                <span>
                  {liveRates ? "Actualizar" : "Ver cotizaciones en vivo"}
                </span>
              </Button>
            </div>

            {liveRates && liveRates.rates.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {liveRates.rates.map((rate) => {
                  const isArs = rate.quoteCurrency === "ARS";
                  const askText = isArs
                    ? `$ ${formatAmount(rate.ask)}`
                    : `USD ${formatAmount(rate.ask)}`;
                  const bidText = isArs
                    ? `$ ${formatAmount(rate.bid)}`
                    : `USD ${formatAmount(rate.bid)}`;
                  return (
                    <div
                      key={rate.pairCode}
                      className="surface-well min-w-0 rounded-xl px-3 py-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="truncate text-xs font-medium text-muted-foreground">
                          {rate.label}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] font-semibold text-primary">
                          {rate.pairCode}
                        </span>
                      </div>
                      <p className="truncate font-mono text-sm font-semibold text-foreground tabular-nums">
                        {askText}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground tabular-nums">
                        Venta {bidText}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground leading-relaxed">
                Consulta precios reales de dólar digital, real Pix, Bitcoin y
                Ethereum en Belo aunque tu cuenta tenga USD 0,00.
              </p>
            )}
          </div>
        )}

        {/* TAB 4: Activity Ledger & Migrate Without Fear */}
        {activeTab === "activity" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-7">
              <div className="flex items-baseline justify-between">
                <h3 className="text-base font-semibold tracking-tight text-foreground">
                  Actividad reciente
                </h3>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {auditLog.length} movimientos registrados
                </span>
              </div>

              {auditLog.length === 0 ? (
                <div className="surface-well rounded-xl p-4 text-xs text-muted-foreground">
                  No hay movimientos registrados en esta cuenta todavía.
                </div>
              ) : (
                <div className="divide-y divide-border border-y border-border">
                  {auditLog.map((entry) => {
                    const meta = statusLabel(entry.status);
                    const dotColor =
                      entry.status === "executed"
                        ? "bg-success"
                        : entry.status === "blockedByPolicy"
                          ? "bg-destructive"
                          : "bg-muted-foreground";
                    return (
                      <article
                        key={entry.id}
                        className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "h-2 w-2 rounded-full shrink-0",
                                dotColor
                              )}
                            />
                            <h4 className="text-sm font-semibold text-foreground">
                              {entry.actionTitle}
                            </h4>
                          </div>
                          <p className="max-w-[58ch] pl-4 text-xs text-muted-foreground leading-relaxed">
                            {entry.plainExplanation}
                          </p>
                          <p className="pl-4 text-[11px] text-muted-foreground">
                            {meta.text} — {entry.approvalMethod}
                          </p>
                        </div>

                        <div className="pl-4 text-left sm:pl-0 sm:text-right shrink-0">
                          <p className="text-sm font-semibold text-foreground tabular-nums">
                            {entry.amountDisplay}
                          </p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {entry.feeDisplay}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                            {formatTimeShort(entry.timestamp)}
                          </p>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="surface-sheet rounded-2xl p-6 space-y-4 lg:col-span-5 h-fit">
              <div>
                <h3 className="text-base font-semibold tracking-tight text-foreground">
                  Migrar a Belo sin miedo
                </h3>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                  Pensado para quien viene de un banco tradicional y no quiere
                  verse frente a una cabina de avión.
                </p>
              </div>

              <ol className="space-y-3 text-xs">
                <li className="flex items-start gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-secondary font-semibold text-secondary-foreground tabular-nums">
                    1
                  </span>
                  <div>
                    <p className="font-semibold text-foreground">
                      Trae pesos desde tu banco o billetera
                    </p>
                    <p className="text-muted-foreground">
                      Transfieres a tu CVU de Belo como cualquier cuenta local.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-secondary font-semibold text-secondary-foreground tabular-nums">
                    2
                  </span>
                  <div>
                    <p className="font-semibold text-foreground">
                      Aparta un porcentaje automático en alcancía
                    </p>
                    <p className="text-muted-foreground">
                      Sin elegir redes ni gráficos: dólares digitales rindiendo
                      todos los días.
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-secondary font-semibold text-secondary-foreground tabular-nums">
                    3
                  </span>
                  <div>
                    <p className="font-semibold text-foreground">
                      Aprueba con un clic y tu código por correo
                    </p>
                    <p className="text-muted-foreground">
                      Nada sale de tu cuenta sin tu confirmación final en Belo.
                    </p>
                  </div>
                </li>
              </ol>

              <Button
                className="w-full"
                variant="secondary"
                disabled={busy}
                onClick={onSimulateSalary}
              >
                <span>Simular cobro de sueldo ($250.000 ARS)</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
