import {
  Moon,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Wifi,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatAmount, formatMoney } from "@/lib/format";
import type { ConnectionMode, DashboardSnapshot } from "@/types/belo";
import { cn } from "@/lib/utils";

export type AppViewMode = "simple" | "pro";

interface SidebarRailProps {
  snapshot: DashboardSnapshot;
  viewMode: AppViewMode;
  onViewModeChange: (mode: AppViewMode) => void;
  connectionMode: ConnectionMode;
  oauthConnected: boolean;
  panicFrozen: boolean;
  dark: boolean;
  runtimeLabel: string;
  onOpenConnect: () => void;
  onTogglePanic: () => void;
  onToggleDark: () => void;
}

export function SidebarRail({
  snapshot,
  viewMode,
  onViewModeChange,
  connectionMode,
  oauthConnected,
  panicFrozen,
  dark,
  runtimeLabel,
  onOpenConnect,
  onTogglePanic,
  onToggleDark,
}: SidebarRailProps) {
  const totalPiggyUsd = snapshot.piggyBanks.reduce(
    (sum, p) => sum + Number.parseFloat(p.balance),
    0
  );

  return (
    <>
      {/* Mobile & Tablet Top Bar (< lg) — compact 2-tier app chrome with safe-area top */}
      <header className="relative z-30 border-b border-border bg-[var(--rail)] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 lg:hidden">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.26)]"
              >
                <span className="text-base font-bold leading-none">b</span>
              </div>
              <span className="truncate text-sm font-bold tracking-tight text-foreground">
                belo Copilot
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={onOpenConnect}
                className="h-8 px-2.5 text-xs"
              >
                <Wifi className="h-3.5 w-3.5 text-primary" />
                <span>{connectionMode === "beloMcpLive" ? "MCP" : "Demo"}</span>
              </Button>
              <Button
                variant={panicFrozen ? "destructive" : "outline"}
                size="sm"
                onClick={onTogglePanic}
                className="h-8 px-2.5 text-xs"
                aria-label={panicFrozen ? "Reactivar agente" : "Congelar agente"}
              >
                {panicFrozen ? (
                  <ShieldAlert className="h-3.5 w-3.5" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 text-success" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onToggleDark}
                className="h-8 w-8"
                aria-label={
                  dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"
                }
              >
                {dark ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>

          <nav
            aria-label="Modo de vista móvil"
            className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-card/70 p-1"
          >
            <button
              type="button"
              onClick={() => onViewModeChange("simple")}
              className={cn(
                "rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "simple"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Modo Simple
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange("pro")}
              className={cn(
                "rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "pro"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Apartado Pro
            </button>
          </nav>
        </div>
      </header>

      {/* Desktop Left Navigation Rail (lg+) */}
      <aside className="hidden lg:flex lg:w-[260px] lg:shrink-0 lg:flex-col lg:justify-between border-r border-border bg-[var(--rail)] p-5">
        <div className="space-y-8">
          {/* Brand Header */}
          <div className="flex items-center gap-3 px-1">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_6px_16px_-6px_rgba(91,33,182,0.55)]"
            >
              <span className="text-xl font-bold leading-none tracking-tight">
                b
              </span>
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-foreground leading-tight">
                belo Copilot
              </h1>
              <p className="text-xs text-muted-foreground">
                Banca agéntica simple
              </p>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav aria-label="Nivel de experiencia" className="space-y-1.5">
            <button
              type="button"
              onClick={() => onViewModeChange("simple")}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "simple"
                  ? "bg-card text-foreground shadow-xs border border-border"
                  : "text-muted-foreground hover:bg-card/55 hover:text-foreground border border-transparent"
              )}
            >
              <Sparkles
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  viewMode === "simple" ? "text-primary" : "text-muted-foreground"
                )}
              />
              <div>
                <p className="text-sm font-semibold leading-none">Modo Simple</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Tu día a día sin jerga
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onViewModeChange("pro")}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "pro"
                  ? "bg-card text-foreground shadow-xs border border-border"
                  : "text-muted-foreground hover:bg-card/55 hover:text-foreground border border-transparent"
              )}
            >
              <SlidersHorizontal
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  viewMode === "pro" ? "text-primary" : "text-muted-foreground"
                )}
              />
              <div>
                <p className="text-sm font-semibold leading-none">Apartado Pro</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Rieles, trazas y auditoría
                </p>
              </div>
            </button>
          </nav>

          {/* Quiet Peripheral Saldos */}
          <div className="space-y-2 px-1">
            <p className="text-xs font-semibold text-muted-foreground">
              Tus cuentas hoy
            </p>
            <div className="divide-y divide-border text-xs">
              {snapshot.balances.map((b) => (
                <div
                  key={b.currency}
                  className="flex items-center justify-between py-2"
                >
                  <span className="text-muted-foreground">{b.currency}</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {formatMoney(b.amount, b.currency)}
                  </span>
                </div>
              ))}
              <div className="flex items-center justify-between py-2">
                <span className="text-muted-foreground">Alcancías</span>
                <span className="font-semibold text-success tabular-nums">
                  USD {formatAmount(totalPiggyUsd)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Utility Dock */}
        <div className="space-y-2.5 border-t border-border pt-4">
          <button
            type="button"
            onClick={onOpenConnect}
            className="flex w-full items-center justify-between rounded-xl border border-border bg-card/80 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex items-center gap-2">
              <Wifi className="h-3.5 w-3.5 text-primary" />
              <span>
                {connectionMode === "beloMcpLive"
                  ? oauthConnected
                    ? "Belo MCP conectado"
                    : "Belo MCP real"
                  : "Modo Demo"}
              </span>
            </span>
            <span className="text-muted-foreground">Cambiar</span>
          </button>

          <Button
            variant={panicFrozen ? "destructive" : "outline"}
            size="sm"
            onClick={onTogglePanic}
            className="w-full justify-start"
          >
            {panicFrozen ? (
              <ShieldAlert className="h-4 w-4" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-success" />
            )}
            <span>{panicFrozen ? "Agente congelado" : "Congelar agente"}</span>
          </Button>

          <div className="flex items-center justify-between pt-1 px-1">
            <span className="text-[11px] text-muted-foreground">
              {runtimeLabel}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={onToggleDark}
              className="h-8 gap-1.5 px-2 text-xs"
              aria-label={
                dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"
              }
            >
              {dark ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span>Claro</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span>Oscuro</span>
                </>
              )}
            </Button>
          </div>

          {runtimeLabel !== "Núcleo Rust (Tauri v2)" && (
            <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
              <a
                href="https://github.com/simonbermudez480-prog/belo-copilot/releases/latest"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary hover:underline"
              >
                Descargar APK Android
              </a>
              <a
                href="https://github.com/simonbermudez480-prog/belo-copilot"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
              >
                Ver código GitHub
              </a>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
