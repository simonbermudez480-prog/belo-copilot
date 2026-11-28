import { useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Wifi,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { beloBridge } from "@/lib/bridge";
import type { ConnectionMode, OAuthStatus } from "@/types/belo";
import { cn } from "@/lib/utils";

interface BeloConnectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: ConnectionMode;
  oauthStatus: OAuthStatus;
  busy: boolean;
  error: string | null;
  onSelectMode: (mode: ConnectionMode) => void;
  onStartOAuth: (allowOperate: boolean) => void;
  onSyncAccount: () => void;
  onDisconnect: () => void;
}

export function BeloConnectDialog({
  open,
  onOpenChange,
  mode,
  oauthStatus,
  busy,
  error,
  onSelectMode,
  onStartOAuth,
  onSyncAccount,
  onDisconnect,
}: BeloConnectDialogProps) {
  const [allowOperate, setAllowOperate] = useState(true);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const visibleError = urlError ?? error;

  const handleOpenAuthUrl = async () => {
    if (!oauthStatus.authorizationUrl) return;
    setUrlError(null);
    try {
      await beloBridge.openBeloUrl(oauthStatus.authorizationUrl);
    } catch (err) {
      setUrlError(
        err instanceof Error
          ? err.message
          : "No se pudo abrir el login oficial de Belo."
      );
    }
  };

  const handleCopyAuthUrl = async () => {
    if (!oauthStatus.authorizationUrl) return;
    try {
      await navigator.clipboard.writeText(oauthStatus.authorizationUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard may be unavailable on restricted webviews
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="surface-sheet max-w-xl rounded-2xl p-4 sm:p-6">
        <DialogHeader className="min-w-0">
          <DialogTitle className="flex items-center gap-2 pr-7 text-lg sm:text-xl tracking-tight">
            <Wifi className="h-5 w-5 shrink-0 text-primary" />
            <span>Conexión con Belo MCP</span>
          </DialogTitle>
          <DialogDescription>
            Elige entre el entorno de demostración (sin dinero real) o preparar
            la conexión OAuth local con el MCP oficial de Belo.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-4">
          {/* Mode Selector */}
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onSelectMode("simulated")}
              className={cn(
                "min-w-0 rounded-xl border p-3.5 sm:p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                mode === "simulated"
                  ? "border-primary bg-secondary/70"
                  : "border-border bg-background/60 hover:bg-accent/40"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">
                  Modo Demo
                </span>
                {mode === "simulated" && <Badge variant="default">Activo</Badge>}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                Imita saldos, alcancías, cotizaciones y OTP de Belo sin cuentas
                reales ni depender de la red del evento.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onSelectMode("beloMcpLive")}
              className={cn(
                "min-w-0 rounded-xl border p-3.5 sm:p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                mode === "beloMcpLive"
                  ? "border-primary bg-secondary/70"
                  : "border-border bg-background/60 hover:bg-accent/40"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">
                  Belo MCP Real
                </span>
                {mode === "beloMcpLive" && (
                  <Badge variant="default">Activo</Badge>
                )}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed break-words">
                Conecta por HTTP + OAuth a{" "}
                <span className="font-mono text-foreground">
                  b2b.belo.app/mcp
                </span>{" "}
                con registro dinámico automático.
              </p>
            </button>
          </div>

          {/* Recessed OAuth Scope Panel */}
          <div className="surface-well min-w-0 space-y-3 rounded-xl p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <KeyRound className="h-4 w-4 shrink-0 text-primary" />
                <span className="text-sm font-semibold text-foreground">
                  Permisos OAuth al conectar
                </span>
                {oauthStatus.connected ? (
                  <Badge variant="success">Conectado</Badge>
                ) : oauthStatus.pendingExchange ? (
                  <Badge variant="warning">Finalizando...</Badge>
                ) : null}
              </div>
              <span className="font-mono text-[11px] text-muted-foreground break-all">
                {oauthStatus.mcpUrl}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border pt-3 text-xs">
              <div className="min-w-0">
                <p className="font-medium text-foreground">
                  Consultar saldos, movimientos y alcancías
                </p>
                <p className="text-muted-foreground">
                  Habilitado por defecto en Belo.
                </p>
              </div>
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border pt-3 text-xs">
              <div className="min-w-0">
                <p className="font-medium text-foreground">
                  Operar (transferir, convertir y retirar por Pix)
                </p>
                <p className="text-muted-foreground">
                  Siempre exige tu aprobación por link y código por correo.
                </p>
              </div>
              <Switch
                checked={allowOperate}
                aria-label="Solicitar permiso de operar en Belo MCP"
                onCheckedChange={setAllowOperate}
              />
            </div>

            <p className="border-t border-border pt-3 text-xs text-muted-foreground leading-relaxed break-words">
              {oauthStatus.note}
            </p>

            {oauthStatus.connected && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <div className="text-[11px] text-muted-foreground">
                  {oauthStatus.discoveredTools.length > 0
                    ? `${oauthStatus.discoveredTools.length} herramientas MCP detectadas`
                    : "Sesión persistente activa"}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={onSyncAccount}
                    className="h-8 text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Sincronizar cuenta</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={onDisconnect}
                    className="h-8 text-xs text-destructive hover:text-destructive"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Desconectar</span>
                  </Button>
                </div>
              </div>
            )}

            {oauthStatus.authorizationUrl && !oauthStatus.connected && (
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
                <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
                  {oauthStatus.authorizationUrl}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleCopyAuthUrl()}
                    aria-label="Copiar enlace de acceso Belo"
                    className="h-7 px-2"
                  >
                    {copiedUrl ? (
                      <Check className="h-3.5 w-3.5 text-success" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                  <button
                    type="button"
                    onClick={() => void handleOpenAuthUrl()}
                    className="inline-flex items-center gap-1 rounded-md bg-secondary px-2.5 py-1 font-semibold text-secondary-foreground hover:bg-accent"
                  >
                    <span>Abrir login Belo</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {visibleError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-xs text-foreground"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              <span className="min-w-0 break-words">{visibleError}</span>
            </div>
          )}
        </div>

        <DialogFooter className="pt-1">
          <Button
            type="button"
            variant="ghost"
            className="w-full sm:w-auto"
            onClick={() => onOpenChange(false)}
          >
            Cerrar
          </Button>
          <Button
            type="button"
            disabled={busy}
            className="w-full sm:w-auto"
            onClick={() => {
              setUrlError(null);
              onStartOAuth(allowOperate);
            }}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              {oauthStatus.connected
                ? "Reconectar OAuth con Belo"
                : "Preparar conexión OAuth con Belo"}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
