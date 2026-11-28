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
} from "@/types/belo";
import { cn } from "@/lib/utils";

interface SimpleViewProps {
  snapshot: DashboardSnapshot;
  busy: boolean;
  ratesLoading: boolean;
  onPropose: (prompt: string) => void;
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

const QUICK_ACTIONS = [
  {
    label: "Pasar $80.000 pesos a dólares",
    prompt: "Pasá 80.000 pesos a dólares digitales",
  },
  {
    label: "Separar 20% a mi alcancía",
    prompt: "Separá 20% de mis pesos a mi alcancía Fondo de tranquilidad",
  },
  {
    label: "Pagar 120 reales por Pix",
    prompt: "Pagá 120 reales por Pix a Café Paulista",
  },
  {
    label: "Enviar USD 25 a @sofia",
    prompt: "Enviá 25 dólares a @sofia",
  },
];

export function SimpleView({
  snapshot,
  busy,
  ratesLoading,
  onPropose,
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
  const [prompt, setPrompt] = useState("");
  const [showChecks, setShowChecks] = useState(false);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || busy) return;
    onPropose(prompt);
  };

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
    <div className="space-y-8">
      {/* THE HERO MONOLITH — One bold sculptural focal point */}
      <section aria-label="Patrimonio y estado del escudo" className="belo-vault rounded-2xl p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-medium text-white/75">
                Patrimonio total disponible
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
                  rules.panicFrozen
                    ? "bg-red-500/25 text-red-100 border border-red-300/30"
                    : "bg-white/12 text-white/90 border border-white/15"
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
              {snapshot.mode === "beloMcpLive" && (
                snapshot.oauthStatus.connected ? (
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
                )
              )}
            </div>
            <p className="text-4xl sm:text-[44px] font-semibold tracking-[-0.035em] text-white tabular-nums leading-tight">
              USD {formatAmount(snapshot.totalUsdDisplay)}
            </p>
          </div>

          {/* Quiet Daily Shield Gauge inside Vault */}
          <div className="w-full sm:w-64 space-y-2 rounded-xl bg-black/20 p-3.5 border border-white/10">
            <div className="flex items-center justify-between text-xs">
              <span className="text-white/75">Presupuesto usado hoy</span>
              <span className="font-semibold text-white tabular-nums">
                {dailyPct}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-emerald-300 transition-all duration-300"
                style={{ width: `${dailyPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-white/75 tabular-nums">
              <span>USD {formatAmount(dailySpent)} de USD {formatAmount(dailyLimit)}</span>
              <span>Tope op: USD {formatAmount(perTxLimit, 0)}</span>
            </div>
          </div>
        </div>

        {/* Hairline Currency Strip inside Vault (replaces 4 separate SaaS cards) */}
        <div className="mt-7 grid grid-cols-2 gap-4 border-t border-white/15 pt-5 sm:grid-cols-4">
          <div className="min-w-0">
            <p className="text-xs text-white/70">Pesos argentinos</p>
            <p className="mt-1 whitespace-nowrap text-[15px] sm:text-lg font-semibold text-white tabular-nums">
              {ars ? formatMoney(ars.amount, "ARS") : "$ 0,00"}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-white/70">Dólares digitales</p>
            <p className="mt-1 whitespace-nowrap text-[15px] sm:text-lg font-semibold text-white tabular-nums">
              {usdc ? formatMoney(usdc.amount, "USDC") : "USD 0,00"}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-white/70">Reales para Pix</p>
            <p className="mt-1 whitespace-nowrap text-[15px] sm:text-lg font-semibold text-white tabular-nums">
              {brl ? formatMoney(brl.amount, "BRL") : "R$ 0,00"}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-white/70">Alcancías · 4,8% anual</p>
            <p className="mt-1 whitespace-nowrap text-[15px] sm:text-lg font-semibold text-emerald-200 tabular-nums">
              USD {formatAmount(totalPiggyUsd)}
            </p>
          </div>
        </div>
      </section>

      {/* Direct Manual Money Movement Strip (zero-jargon banking shortcuts) */}
      <section aria-label="Mover plata directamente" className="space-y-2.5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            {
              tab: "convert" as const,
              label: "Cambiar",
              hint: "Pesos ↔ Dólares",
              icon: ArrowLeftRight,
            },
            {
              tab: "send" as const,
              label: "Enviar",
              hint: "@belotag o CVU",
              icon: Send,
            },
            {
              tab: "pix" as const,
              label: "Pagar Pix",
              hint: "Reales en Brasil",
              icon: QrCode,
            },
            {
              tab: "piggy" as const,
              label: "Alcancía",
              hint: "Ahorro 4,8% anual",
              icon: PiggyBank,
            },
          ].map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.tab}
                type="button"
                disabled={busy}
                onClick={() => onOpenMoveMoney(action.tab)}
                className="surface-sheet flex min-w-0 items-center gap-3 rounded-xl px-3.5 py-3 text-left transition-all hover:border-primary/45 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-foreground leading-tight">
                    {action.label}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {action.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Belo Market Rates Strip (works with $0 funded) */}
      <section
        aria-label="Cotizaciones de Belo en vivo"
        className="surface-sheet rounded-2xl p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-foreground">
              Cotizaciones de Belo
            </h2>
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
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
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
      </section>

      {/* Main 2-Column Workspace */}
      <div className="grid items-start gap-8 lg:grid-cols-12">
        {/* Left Column: Copilot + Sculpted Receipt + Borderless Activity Ledger */}
        <div className="min-w-0 space-y-8 lg:col-span-7">
          {/* Copilot Command Sheet */}
          <section className="surface-sheet rounded-2xl p-6 space-y-5">
            <div className="space-y-1.5">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                ¿Qué quieres hacer con tu plata?
              </h2>
              <p className="max-w-[60ch] text-sm text-muted-foreground leading-relaxed">
                Escríbelo o mantén presionado el micrófono para hablar. Verificamos
                tus límites y te mostramos la cotización exacta antes de pedir tu
                código Belo.
              </p>
            </div>

            {/* Recessed Tactile Command Well */}
            <form
              onSubmit={handleSubmit}
              className="surface-well flex flex-col gap-2 rounded-xl p-1.5 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ej: Pasá 80.000 pesos a dólares o enviá 25 dólares a @sofia"
                aria-label="Pedido en lenguaje cotidiano para el copiloto"
                disabled={busy}
                className="h-10 flex-1 bg-transparent px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-50"
              />
              <Button
                type="submit"
                disabled={busy || !prompt.trim()}
                className="shrink-0"
              >
                <Send className="h-4 w-4" />
                <span>Analizar</span>
              </Button>
            </form>

            {/* Quiet Everyday Action Chips (no nested badges) */}
            <div className="flex flex-wrap gap-2">
              {QUICK_ACTIONS.map((qa) => (
                <button
                  key={qa.label}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPrompt(qa.prompt);
                    onPropose(qa.prompt);
                  }}
                  className="rounded-lg border border-border bg-background/70 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {qa.label}
                </button>
              ))}
            </div>

            {/* Subtle Guardrail Test Strip */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3 text-xs text-muted-foreground">
              <span>Probar el escudo:</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const testPrompt = "Enviar 500 dólares a @desconocido";
                  setPrompt(testPrompt);
                  onPropose(testPrompt);
                }}
                className="font-medium text-foreground underline decoration-border hover:text-primary hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
              >
                Intentar envío de USD 500
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const testCrypto =
                    "Enviar 40 usdc por red cripto a 0x71C...9A4";
                  setPrompt(testCrypto);
                  onPropose(testCrypto);
                }}
                className="font-medium text-foreground underline decoration-border hover:text-primary hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
              >
                Intentar red cripto
              </button>
            </div>
          </section>

          {/* Sculpted Proposal / Guardrail Decision Receipt (no nested cards) */}
          {activeProposal && (
            <section
              aria-label="Propuesta actual del copiloto"
              className="surface-sheet overflow-hidden rounded-2xl"
            >
              {/* Status Strip */}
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

                {/* Hairline 3-column summary (no nested box) */}
                <div className="grid gap-4 border-y border-border py-4 sm:grid-cols-3">
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Sale de tu cuenta
                    </p>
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
                    <p className="text-xs text-muted-foreground">
                      Comisión exacta
                    </p>
                    <p className="mt-0.5 text-base font-semibold text-foreground tabular-nums">
                      {Number.parseFloat(activeProposal.quote.feePercent) === 0
                        ? "0,00% (Gratis)"
                        : `${formatAmount(activeProposal.quote.feeAmountSource)} ${activeProposal.quote.sourceCurrency} (${activeProposal.quote.feePercent}%)`}
                    </p>
                  </div>
                </div>

                {/* Failed checks surfaced directly when blocked */}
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

                {/* Progressive Disclosure for all 11 Rust Policy Checks */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowChecks((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-success" />
                    <span>
                      {passedCount} de {totalCount} verificaciones en Rust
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

                {/* Proposal Action Bar */}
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

          {/* Scheduled Recurring Routines (Sparks-style Proactive Payments & Savings) */}
          <section
            aria-label="Rutinas programadas"
            className="surface-sheet rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 shrink-0 text-primary" />
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    Rutinas programadas
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Pagos o ahorros cotidianos con aviso push y confirmación humana.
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
                Aún no tienes rutinas programadas. Toca «Nueva rutina» o di por
                voz: «Todos los lunes a viernes a las 7 pasale 5 dólares a
                @sofia para pasajes».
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
                          <h3 className="text-sm font-semibold text-foreground break-words">
                            {routine.label}
                          </h3>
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
          </section>

          {/* Borderless Hairline Activity Ledger directly on canvas */}
          <section className="space-y-3 pt-1">
            <div className="flex items-baseline justify-between">
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Actividad reciente
              </h2>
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
                            className={cn("h-2 w-2 rounded-full shrink-0", dotColor)}
                          />
                          <h3 className="text-sm font-semibold text-foreground">
                            {entry.actionTitle}
                          </h3>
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
          </section>
        </div>

        {/* Right Control Column: Rules + Piggy Banks + Migrate Without Fear */}
        <div className="min-w-0 space-y-8 lg:col-span-5">
          {/* Clear Rules Sheet */}
          <section className="surface-sheet rounded-2xl p-6 space-y-1">
            <div className="pb-3">
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Tus reglas claras
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Define hasta dónde puede proponer el agente.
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
          </section>

          {/* Piggy Banks (Clean hairline list, no card clutter) */}
          <section className="space-y-3 px-1">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Tus alcancías activas
            </h2>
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
          </section>

          {/* Migrar a Belo sin miedo */}
          <section className="surface-sheet rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Migrar a Belo sin miedo
              </h2>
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
          </section>
        </div>
      </div>
    </div>
  );
}
