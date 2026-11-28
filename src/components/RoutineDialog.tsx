import { useState } from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  BellRing,
  CalendarClock,
  PiggyBank,
  QrCode,
  Send,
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
import { Input } from "@/components/ui/input";
import type {
  CreateRoutineRequest,
  Currency,
  DashboardSnapshot,
  OperationKind,
  RoutineFrequency,
} from "@/types/belo";
import { cn } from "@/lib/utils";

type RoutineModeTab = "send" | "piggy" | "convert" | "pix";

interface RoutineDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snapshot: DashboardSnapshot;
  busy: boolean;
  error: string | null;
  onSubmit: (req: CreateRoutineRequest) => void;
}

const MODE_OPTIONS: {
  id: RoutineModeTab;
  label: string;
  icon: typeof Send;
}[] = [
  { id: "send", label: "Enviar", icon: Send },
  { id: "piggy", label: "Alcancía", icon: PiggyBank },
  { id: "convert", label: "Cambiar", icon: ArrowLeftRight },
  { id: "pix", label: "Pagar Pix", icon: QrCode },
];

const FREQUENCY_OPTIONS: { id: RoutineFrequency; label: string }[] = [
  { id: "daily", label: "Todos los días" },
  { id: "weekdays", label: "Lun–Vie" },
  { id: "weekly", label: "Semanal" },
];

export function RoutineDialog({
  open,
  onOpenChange,
  snapshot,
  busy,
  error,
  onSubmit,
}: RoutineDialogProps) {
  const [tab, setTab] = useState<RoutineModeTab>("send");
  const [label, setLabel] = useState("Pasajes de la U");
  const [sendChannel, setSendChannel] = useState<"belotag" | "cvu">("belotag");
  const [currency, setCurrency] = useState<Currency>("USDC");
  const [targetCurrency, setTargetCurrency] = useState<Currency>("USDC");
  const [amount, setAmount] = useState("5");
  const [recipient, setRecipient] = useState("@sofia");
  const [piggyBankId, setPiggyBankId] = useState(
    snapshot.piggyBanks[0]?.id ?? "pb-tranquilidad"
  );
  const [frequency, setFrequency] = useState<RoutineFrequency>("weekdays");
  const [timeHhmm, setTimeHhmm] = useState("07:00");
  const [localError, setLocalError] = useState<string | null>(null);

  const visibleError = localError ?? error;

  const handleTabChange = (next: RoutineModeTab) => {
    setLocalError(null);
    setTab(next);
    if (next === "send") {
      setLabel("Pasajes de la U");
      setCurrency("USDC");
      setTargetCurrency("USDC");
      setAmount("5");
      setRecipient("@sofia");
    } else if (next === "piggy") {
      setLabel("Ahorro automático");
      setCurrency("USDC");
      setTargetCurrency("USDC");
      setAmount("20");
    } else if (next === "convert") {
      setLabel("Dolarizar sueldo");
      setCurrency("ARS");
      setTargetCurrency("USDC");
      setAmount("50000");
    } else {
      setLabel("Pago Pix recurrente");
      setCurrency("BRL");
      setTargetCurrency("BRL");
      setAmount("40");
      setRecipient("cafe.paulista@pix.br");
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const trimmedLabel = label.trim();
    if (!trimmedLabel || trimmedLabel.length > 48) {
      setLocalError("Escribe un nombre breve para la rutina (máx. 48 caracteres).");
      return;
    }

    const numeric = Number.parseFloat(amount.trim().replace(",", "."));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setLocalError("Ingresa un monto válido mayor a cero.");
      return;
    }

    let kind: OperationKind;
    let finalTarget: Currency = currency;
    let finalRecipient = recipient.trim();
    let finalPiggy: string | null = null;

    if (tab === "convert") {
      if (currency === targetCurrency) {
        setLocalError("Elige dos monedas distintas para cambiar.");
        return;
      }
      kind = "convertCurrency";
      finalTarget = targetCurrency;
      finalRecipient = `Cuenta ${targetCurrency}`;
    } else if (tab === "piggy") {
      kind = "fundPiggyBank";
      finalTarget = "USDC";
      const pb =
        snapshot.piggyBanks.find((p) => p.id === piggyBankId) ??
        snapshot.piggyBanks[0];
      finalPiggy = pb?.id ?? null;
      finalRecipient = pb?.name ?? "Alcancía";
    } else if (tab === "pix") {
      if (!finalRecipient) {
        setLocalError("Ingresa una clave Pix destino.");
        return;
      }
      kind = "withdrawPix";
      finalTarget = "BRL";
    } else {
      if (!finalRecipient) {
        setLocalError(
          sendChannel === "belotag"
            ? "Ingresa un @belotag de destino."
            : "Ingresa un alias o CVU de destino."
        );
        return;
      }
      kind = sendChannel === "belotag" ? "transferBelotag" : "transferCvu";
    }

    onSubmit({
      label: trimmedLabel,
      kind,
      sourceCurrency: currency,
      targetCurrency: finalTarget,
      amount: amount.trim().replace(",", "."),
      recipientLabel: finalRecipient,
      piggyBankId: finalPiggy,
      frequency,
      timeHhmm,
    });
  };

  const contactsForChannel = snapshot.contacts.filter((c) =>
    tab === "pix"
      ? c.rail === "pix"
      : sendChannel === "belotag"
        ? c.rail === "belotag"
        : c.rail === "cvuAlias"
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="surface-sheet max-w-lg rounded-2xl p-4 sm:p-6">
        <DialogHeader className="min-w-0">
          <DialogTitle className="flex items-center gap-2 pr-7 text-lg sm:text-xl tracking-tight">
            <CalendarClock className="h-5 w-5 shrink-0 text-primary" />
            <span>Nueva rutina programada</span>
          </DialogTitle>
          <DialogDescription>
            Automatiza pagos frecuentes o ahorro recurrente con aviso push y
            confirmación en Belo.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="routine-label"
              className="text-xs font-medium text-muted-foreground"
            >
              Nombre de la rutina
            </label>
            <Input
              id="routine-label"
              value={label}
              maxLength={48}
              onChange={(e) => {
                setLocalError(null);
                setLabel(e.target.value);
              }}
              placeholder="Ej: Pasajes de la U"
              disabled={busy}
            />
          </div>

          <div
            role="tablist"
            aria-label="Tipo de rutina"
            className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-muted/40 p-1 sm:grid-cols-4"
          >
            {MODE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = tab === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleTabChange(opt.id)}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-background/70 hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {tab === "send" && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSendChannel("belotag");
                  setRecipient("@sofia");
                }}
                className={cn(
                  "rounded-lg border px-3 py-2 text-xs font-semibold transition-colors",
                  sendChannel === "belotag"
                    ? "border-primary bg-secondary text-secondary-foreground"
                    : "border-border bg-background/60 text-muted-foreground"
                )}
              >
                A @belotag
              </button>
              <button
                type="button"
                onClick={() => {
                  setSendChannel("cvu");
                  setRecipient("alquiler.depto.belo");
                }}
                className={cn(
                  "rounded-lg border px-3 py-2 text-xs font-semibold transition-colors",
                  sendChannel === "cvu"
                    ? "border-primary bg-secondary text-secondary-foreground"
                    : "border-border bg-background/60 text-muted-foreground"
                )}
              >
                CVU / Alias
              </button>
            </div>
          )}

          {(tab === "send" || tab === "pix") && (
            <div className="space-y-1.5">
              <label
                htmlFor="routine-recipient"
                className="text-xs font-medium text-muted-foreground"
              >
                {tab === "pix"
                  ? "Clave Pix destino"
                  : sendChannel === "belotag"
                    ? "Destinatario @belotag"
                    : "Alias o CVU / CBU"}
              </label>
              <Input
                id="routine-recipient"
                value={recipient}
                onChange={(e) => {
                  setLocalError(null);
                  setRecipient(e.target.value);
                }}
                placeholder={
                  tab === "pix"
                    ? "cafe.paulista@pix.br"
                    : sendChannel === "belotag"
                      ? "@sofia"
                      : "alias.belo"
                }
                disabled={busy}
              />
              {contactsForChannel.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {contactsForChannel.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setRecipient(c.handle)}
                      className="rounded-md border border-border bg-background/70 px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary/50"
                    >
                      {c.name} ({c.handle})
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "piggy" && (
            <div className="space-y-1.5">
              <label
                htmlFor="routine-piggy"
                className="text-xs font-medium text-muted-foreground"
              >
                Alcancía destino (4,8% anual)
              </label>
              <select
                id="routine-piggy"
                aria-label="Seleccionar alcancía para rutina"
                value={piggyBankId}
                onChange={(e) => setPiggyBankId(e.target.value)}
                disabled={busy}
                className="h-10 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {snapshot.piggyBanks.map((pb) => (
                  <option key={pb.id} value={pb.id}>
                    {pb.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="routine-amount"
                className="text-xs font-medium text-muted-foreground"
              >
                Monto
              </label>
              <Input
                id="routine-amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setLocalError(null);
                  setAmount(e.target.value);
                }}
                className="font-mono font-semibold tabular-nums"
                disabled={busy}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="routine-currency"
                className="text-xs font-medium text-muted-foreground"
              >
                Moneda {tab === "convert" ? "(origen)" : ""}
              </label>
              <select
                id="routine-currency"
                aria-label="Moneda de la rutina"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                disabled={busy}
                className="h-10 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="ARS">Pesos (ARS)</option>
                <option value="USDC">Dólares (USDC)</option>
                <option value="BRL">Reales (BRL)</option>
              </select>
            </div>
          </div>

          {tab === "convert" && (
            <div className="space-y-1.5">
              <label
                htmlFor="routine-target-currency"
                className="text-xs font-medium text-muted-foreground"
              >
                Convertir hacia
              </label>
              <select
                id="routine-target-currency"
                aria-label="Moneda destino de conversión"
                value={targetCurrency}
                onChange={(e) => setTargetCurrency(e.target.value as Currency)}
                disabled={busy}
                className="h-10 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="USDC">Dólares (USDC)</option>
                <option value="ARS">Pesos (ARS)</option>
                <option value="BRL">Reales (BRL)</option>
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-2">
              <span className="block text-xs font-medium text-muted-foreground">
                Frecuencia
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {FREQUENCY_OPTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFrequency(f.id)}
                    className={cn(
                      "rounded-lg border px-2 py-2 text-[11px] font-semibold transition-colors",
                      frequency === f.id
                        ? "border-primary bg-secondary text-secondary-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="routine-time"
                className="text-xs font-medium text-muted-foreground"
              >
                Hora (24h)
              </label>
              <Input
                id="routine-time"
                type="time"
                value={timeHhmm}
                onChange={(e) => setTimeHhmm(e.target.value)}
                className="font-mono tabular-nums"
                disabled={busy}
              />
            </div>
          </div>

          <div className="surface-well flex items-start gap-2.5 rounded-xl p-3 text-xs text-muted-foreground">
            <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 leading-relaxed">
              Cuando llegue la hora recibirás una notificación para confirmar o
              omitir hoy. Respeta todas tus reglas en Rust e idempotencia diaria.
            </span>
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

          <DialogFooter className="pt-1">
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => onOpenChange(false)}
              className="w-full sm:w-auto"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={busy}
              className="w-full sm:w-auto"
            >
              <CalendarClock className="h-4 w-4 shrink-0" />
              <span>Guardar rutina</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
