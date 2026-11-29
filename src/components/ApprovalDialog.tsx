import { useEffect, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  MailCheck,
  ShieldCheck,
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
import { Input } from "@/components/ui/input";
import { beloBridge } from "@/lib/bridge";
import { formatAmount, formatMoney } from "@/lib/format";
import type { ActionProposal, ConnectionMode } from "@/types/belo";

interface ApprovalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proposal: ActionProposal | null | undefined;
  mode: ConnectionMode;
  busy: boolean;
  error: string | null;
  onConfirm: (proposalId: string, otpCode: string) => void;
  onDiscard: (proposalId: string) => void;
}

export function ApprovalDialog({
  open,
  onOpenChange,
  proposal,
  mode,
  busy,
  error,
  onConfirm,
  onDiscard,
}: ApprovalDialogProps) {
  const [otp, setOtp] = useState("");
  const [copied, setCopied] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(900);

  useEffect(() => {
    if (!open || !proposal) return;
    setOtp("");
    setUrlError(null);
    const compute = () => {
      const diff = Math.max(
        0,
        Math.floor(
          (new Date(proposal.quote.expiresAt).getTime() - Date.now()) / 1000
        )
      );
      setSecondsLeft(diff);
    };
    compute();
    const timer = window.setInterval(compute, 1000);
    return () => window.clearInterval(timer);
  }, [open, proposal]);

  if (!proposal) return null;

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const secs = String(secondsLeft % 60).padStart(2, "0");

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(proposal.quote.approvalUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  };

  const handleOpenBeloUrl = async () => {
    setUrlError(null);
    try {
      await beloBridge.openBeloUrl(proposal.quote.approvalUrl);
    } catch (err) {
      setUrlError(
        err instanceof Error ? err.message : "No pudimos abrir el enlace de Belo."
      );
    }
  };

  const visibleError = urlError ?? error;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="surface-sheet max-w-lg rounded-2xl p-4 sm:p-6">
        <DialogHeader className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-7">
            <Badge variant="warning" className="tabular-nums">
              <Clock className="h-3.5 w-3.5" />
              <span>
                Vence en {mins}:{secs}
              </span>
            </Badge>
            <span className="font-mono text-xs text-muted-foreground">
              {proposal.quote.quoteId}
            </span>
          </div>
          <DialogTitle className="pr-7 pt-2 text-lg sm:text-xl tracking-tight break-words">
            Confirma esta operación en Belo
          </DialogTitle>
          <DialogDescription className="break-words">
            Nada se ejecuta hasta que revises el detalle y confirmes con el
            código enviado a tu correo.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-5 break-words">
          {/* Hairline breakdown without nested card */}
          <div className="space-y-3 border-y border-border py-4">
            <p className="text-sm font-semibold text-foreground">
              {proposal.plainTitle}
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {proposal.plainExplanation}
            </p>
            <div className="grid grid-cols-1 gap-2.5 pt-1 text-xs tabular-nums sm:grid-cols-3 sm:gap-3">
              <div className="min-w-0">
                <span className="block text-muted-foreground">Sale</span>
                <strong className="text-sm font-semibold text-foreground">
                  {formatMoney(
                    proposal.quote.sourceAmount,
                    proposal.quote.sourceCurrency
                  )}
                </strong>
              </div>
              <div className="min-w-0">
                <span className="block text-muted-foreground">Entra</span>
                <strong className="text-sm font-semibold text-primary">
                  {formatMoney(
                    proposal.quote.targetAmount,
                    proposal.quote.targetCurrency
                  )}
                </strong>
              </div>
              <div className="min-w-0">
                <span className="block text-muted-foreground">Comisión</span>
                <strong className="text-sm font-semibold text-foreground">
                  {Number.parseFloat(proposal.quote.feePercent) === 0
                    ? "0,00%"
                    : `${formatAmount(proposal.quote.feeAmountSource)} (${proposal.quote.feePercent}%)`}
                </strong>
              </div>
            </div>
          </div>

          {/* Step 1: Belo approval link */}
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-semibold text-foreground">
              1. Enlace oficial de aprobación en Belo (vigencia 15 min)
            </p>
            <div className="surface-well flex min-w-0 items-center gap-2 rounded-xl px-3 py-2">
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                {proposal.quote.approvalUrl}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleCopyUrl}
                aria-label="Copiar enlace de aprobación"
                className="h-7 shrink-0 px-2"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </Button>
              <button
                type="button"
                onClick={() => void handleOpenBeloUrl()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-secondary px-2.5 py-1 text-xs font-semibold text-secondary-foreground hover:bg-accent"
              >
                <span>Abrir</span>
                <ExternalLink className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* Step 2: 6-digit email OTP (Simulated) or Official Portal Confirmation (Live MCP) */}
          {mode === "simulated" ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="belo-otp-input"
                  className="flex items-center gap-1.5 text-xs font-semibold text-foreground"
                >
                  <MailCheck className="h-4 w-4 text-primary" />
                  <span>2. Código de 6 dígitos enviado a tu correo</span>
                </label>
                <button
                  type="button"
                  onClick={() => setOtp(proposal.quote.demoOtpCode)}
                  className="text-xs font-semibold text-primary underline decoration-primary/40 hover:decoration-primary"
                >
                  Usar código demo ({proposal.quote.demoOtpCode})
                </button>
              </div>
              <Input
                id="belo-otp-input"
                inputMode="numeric"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                placeholder="Ej: 482910"
                className="surface-well h-12 rounded-xl text-center font-mono text-lg font-semibold tracking-[0.28em]"
              />
              {visibleError && (
                <p className="text-xs font-medium text-destructive">{visibleError}</p>
              )}
            </div>
          ) : (
            <div className="surface-well space-y-2 rounded-xl p-3.5 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <MailCheck className="h-4 w-4 text-primary" />
                <span>2. Verificación OTP oficial en app.belo.app</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                En modo Belo MCP Real, el código de confirmación por correo se
                valida únicamente dentro del portal oficial de Belo al abrir el
                enlace del paso 1.
              </p>
              {visibleError && (
                <p className="font-medium text-destructive">{visibleError}</p>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            className="w-full sm:w-auto"
            onClick={() => onDiscard(proposal.id)}
          >
            Cancelar operación
          </Button>
          {mode === "simulated" ? (
            <Button
              type="button"
              disabled={busy || otp.length !== 6 || secondsLeft <= 0}
              className="w-full sm:w-auto"
              onClick={() => onConfirm(proposal.id, otp)}
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Confirmar con código Belo</span>
            </Button>
          ) : (
            <Button
              type="button"
              disabled={busy || secondsLeft <= 0}
              className="w-full sm:w-auto"
              onClick={() => void handleOpenBeloUrl()}
            >
              <ExternalLink className="h-4 w-4" />
              <span>Aprobar en app.belo.app</span>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
