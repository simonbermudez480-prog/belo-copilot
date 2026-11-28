import { useState } from "react";
import { CheckCircle2, ExternalLink, KeyRound, ShieldCheck, Wifi } from "lucide-react";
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
  onSelectMode: (mode: ConnectionMode) => void;
  onStartOAuth: (allowOperate: boolean) => void;
}

export function BeloConnectDialog({
  open,
  onOpenChange,
  mode,
  oauthStatus,
  busy,
  onSelectMode,
  onStartOAuth,
}: BeloConnectDialogProps) {
  const [allowOperate, setAllowOperate] = useState(true);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="surface-sheet max-w-xl rounded-2xl p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl tracking-tight">
            <Wifi className="h-5 w-5 text-primary" />
            <span>Conexión con Belo MCP</span>
          </DialogTitle>
          <DialogDescription>
            Elige entre el entorno de demostración (sin dinero real) o preparar
            la conexión OAuth local con el MCP oficial de Belo.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Mode Selector */}
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onSelectMode("simulated")}
              className={cn(
                "rounded-xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                reales ni depender del WiFi del evento.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onSelectMode("beloMcpLive")}
              className={cn(
                "rounded-xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
              <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                Conecta desde local por HTTP + OAuth a{" "}
                <span className="font-mono text-foreground">
                  b2b.belo.app/mcp
                </span>{" "}
                con registro dinámico automático.
              </p>
            </button>
          </div>

          {/* Recessed OAuth Scope Panel */}
          <div className="surface-well space-y-3 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold text-foreground">
                  Permisos OAuth al conectar
                </span>
              </div>
              <span className="font-mono text-xs text-muted-foreground">
                {oauthStatus.mcpUrl}
              </span>
            </div>

            <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
              <div>
                <p className="font-medium text-foreground">
                  Consultar saldos, movimientos y alcancías
                </p>
                <p className="text-muted-foreground">
                  Habilitado por defecto en Belo.
                </p>
              </div>
              <CheckCircle2 className="h-4 w-4 text-success" />
            </div>

            <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
              <div>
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

            <p className="border-t border-border pt-3 text-xs text-muted-foreground leading-relaxed">
              {oauthStatus.note}
            </p>

            {oauthStatus.authorizationUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
                <span className="max-w-xs truncate font-mono text-muted-foreground">
                  {oauthStatus.authorizationUrl}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    oauthStatus.authorizationUrl &&
                    void beloBridge.openBeloUrl(oauthStatus.authorizationUrl)
                  }
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                >
                  <span>Abrir login Belo</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
          >
            Cerrar
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => onStartOAuth(allowOperate)}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Preparar conexión OAuth con Belo</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
