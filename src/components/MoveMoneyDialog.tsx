import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  PiggyBank,
  QrCode,
  Send,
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
import { Input } from "@/components/ui/input";
import { formatAmount, formatMoney } from "@/lib/format";
import type {
  Currency,
  DashboardSnapshot,
  OperationKind,
  StructuredActionRequest,
} from "@/types/belo";
import { cn } from "@/lib/utils";

export type MoveMoneyTab = "convert" | "send" | "pix" | "piggy";

interface MoveMoneyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab: MoveMoneyTab;
  snapshot: DashboardSnapshot;
  busy: boolean;
  error: string | null;
  onSubmit: (req: StructuredActionRequest) => Promise<void>;
}

type SendMethod = "belotag" | "cvu" | "crypto";

const USD_RATES: Record<Currency, number> = {
  USDC: 1,
  USDT: 1,
  ARS: 1 / 1180,
  BRL: 1 / 5.75,
  BTC: 92000,
  ETH: 3100,
};

function convertEstimate(amount: number, from: Currency, to: Currency): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (from === to) return amount;
  const usd = amount * USD_RATES[from];
  return usd / USD_RATES[to];
}

function currencyChipLabel(c: Currency): string {
  switch (c) {
    case "ARS":
      return "Pesos (ARS)";
    case "USDC":
      return "Dólares (USDC)";
    case "BRL":
      return "Reales (BRL)";
    default:
      return c;
  }
}

export function MoveMoneyDialog({
  open,
  onOpenChange,
  initialTab,
  snapshot,
  busy,
  error,
  onSubmit,
}: MoveMoneyDialogProps) {
  const [tab, setTab] = useState<MoveMoneyTab>(initialTab);
  const [sourceCurrency, setSourceCurrency] = useState<Currency>("ARS");
  const [targetCurrency, setTargetCurrency] = useState<Currency>("USDC");
  const [sendMethod, setSendMethod] = useState<SendMethod>("belotag");
  const [amount, setAmount] = useState("50000");
  const [recipient, setRecipient] = useState("@sofia");
  const [piggyBankId, setPiggyBankId] = useState(
    snapshot.piggyBanks[0]?.id ?? "pb-tranquilidad"
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const resetForTab = (nextTab: MoveMoneyTab) => {
    setTab(nextTab);
    setLocalError(null);
    if (nextTab === "convert") {
      setSourceCurrency("ARS");
      setTargetCurrency("USDC");
      setAmount("80000");
    } else if (nextTab === "send") {
      setSourceCurrency("USDC");
      setTargetCurrency("USDC");
      setSendMethod("belotag");
      setAmount("25");
      setRecipient("@sofia");
    } else if (nextTab === "pix") {
      setSourceCurrency("BRL");
      setTargetCurrency("BRL");
      setAmount("120");
      setRecipient("cafe.paulista@pix.br");
    } else {
      setSourceCurrency("ARS");
      setTargetCurrency("USDC");
      setAmount("50000");
      setPiggyBankId(snapshot.piggyBanks[0]?.id ?? "pb-tranquilidad");
    }
  };

  useEffect(() => {
    if (open) {
      resetForTab(initialTab);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab]);

  const balanceEntry = snapshot.balances.find((b) => b.currency === sourceCurrency);
  const availableAmount = balanceEntry ? Number.parseFloat(balanceEntry.amount) : 0;
  const perTxLimitUsd = Number.parseFloat(snapshot.rules.perTxLimitUsd);
  const parsedAmount = Number.parseFloat(amount.trim().replace(",", "."));
  const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;

  const effectiveTarget: Currency =
    tab === "convert"
      ? targetCurrency
      : tab === "pix"
        ? "BRL"
        : tab === "piggy"
          ? "USDC"
          : sourceCurrency;

  const feePercent =
    tab === "convert"
      ? 0.35
      : tab === "pix"
        ? 0.5
        : tab === "send" && sendMethod === "crypto"
          ? 0.4
          : 0;

  const estimatedTarget = convertEstimate(
    validAmount * (1 - feePercent / 100),
    sourceCurrency,
    effectiveTarget
  );
  const estimatedUsd = validAmount * USD_RATES[sourceCurrency];
  const exceedsPerTxCap = validAmount > 0 && estimatedUsd > perTxLimitUsd;
  const exceedsBalance = validAmount > availableAmount;

  const fillFraction = (fraction: number) => {
    setLocalError(null);
    const val = Math.floor(availableAmount * fraction * 100) / 100;
    setAmount(val > 0 ? String(val) : "0");
  };

  const fillMaxSafeCap = () => {
    setLocalError(null);
    const maxInSource = perTxLimitUsd / USD_RATES[sourceCurrency];
    const safeCap = Math.min(availableAmount, maxInSource * 0.99);
    const rounded =
      sourceCurrency === "ARS"
        ? Math.floor(safeCap)
        : Math.floor(safeCap * 100) / 100;
    setAmount(rounded > 0 ? String(rounded) : "0");
  };

  const handleSwapCurrencies = () => {
    const prevSrc = sourceCurrency;
    const prevTgt = targetCurrency;
    setSourceCurrency(prevTgt);
    setTargetCurrency(prevSrc);
    if (prevTgt === "ARS") setAmount("80000");
    else if (prevTgt === "USDC") setAmount("50");
    else setAmount("120");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setLocalError("Ingresa un monto numérico mayor a cero.");
      return;
    }

    let kind: OperationKind = "convertCurrency";
    let finalTarget: Currency = targetCurrency;
    let finalRecipient = recipient.trim();

    if (tab === "convert") {
      if (sourceCurrency === targetCurrency) {
        setLocalError("Elige dos monedas distintas para cambiar.");
        return;
      }
      kind = "convertCurrency";
      finalTarget = targetCurrency;
      finalRecipient = "";
    } else if (tab === "piggy") {
      kind = "fundPiggyBank";
      finalTarget = "USDC";
      finalRecipient = "";
    } else if (tab === "pix") {
      if (!finalRecipient) {
        setLocalError("Ingresa la clave Pix o comercio de Brasil.");
        return;
      }
      kind = "withdrawPix";
      finalTarget = "BRL";
    } else {
      if (!finalRecipient) {
        setLocalError("Ingresa el destinatario antes de continuar.");
        return;
      }
      kind =
        sendMethod === "cvu"
          ? "transferCvu"
          : sendMethod === "crypto"
            ? "transferCrypto"
            : "transferBelotag";
      finalTarget = sourceCurrency;
    }

    await onSubmit({
      kind,
      sourceCurrency,
      targetCurrency: finalTarget,
      amount: String(parsedAmount),
      recipientLabel: finalRecipient,
      piggyBankId: tab === "piggy" ? piggyBankId : null,
    });
  };

  const cryptoAllowed = snapshot.rules.allowedRails.includes("crypto");
  const visibleError = localError ?? error;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="surface-sheet max-w-lg rounded-2xl p-4 sm:p-6">
        <DialogHeader className="min-w-0">
          <DialogTitle className="pr-7 text-lg sm:text-xl tracking-tight">
            Mover plata
          </DialogTitle>
          <DialogDescription>
            Elige el movimiento, revisa tus límites en Rust y confírmalo con tu
            código Belo.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="min-w-0 space-y-4">
          {/* 4-action mode switcher */}
          <div
            role="tablist"
            aria-label="Tipo de movimiento"
            className="surface-well grid grid-cols-2 gap-1 rounded-xl p-1 sm:grid-cols-4"
          >
            {[
              { id: "convert" as const, label: "Cambiar", icon: ArrowLeftRight },
              { id: "send" as const, label: "Enviar", icon: Send },
              { id: "pix" as const, label: "Pagar Pix", icon: QrCode },
              { id: "piggy" as const, label: "Alcancía", icon: PiggyBank },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => resetForTab(item.id)}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Convert currencies selector */}
          {tab === "convert" && (
            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
              <div className="min-w-0 space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Desde
                </label>
                <select
                  aria-label="Moneda de origen"
                  value={sourceCurrency}
                  onChange={(e) => {
                    const next = e.target.value as Currency;
                    setSourceCurrency(next);
                    if (next === targetCurrency) {
                      setTargetCurrency(next === "ARS" ? "USDC" : "ARS");
                    }
                  }}
                  className="h-10 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {(["ARS", "USDC", "BRL"] as Currency[]).map((c) => (
                    <option key={c} value={c}>
                      {currencyChipLabel(c)}
                    </option>
                  ))}
                </select>
              </div>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleSwapCurrencies}
                aria-label="Invertir monedas"
                className="h-10 w-10 shrink-0 rounded-xl"
              >
                <ArrowLeftRight className="h-4 w-4 text-primary" />
              </Button>

              <div className="min-w-0 space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Hacia
                </label>
                <select
                  aria-label="Moneda destino"
                  value={targetCurrency}
                  onChange={(e) => {
                    const next = e.target.value as Currency;
                    setTargetCurrency(next);
                    if (next === sourceCurrency) {
                      setSourceCurrency(next === "ARS" ? "USDC" : "ARS");
                    }
                  }}
                  className="h-10 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {(["USDC", "ARS", "BRL"] as Currency[]).map((c) => (
                    <option key={c} value={c}>
                      {currencyChipLabel(c)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Send destination options */}
          {tab === "send" && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: "belotag" as const, label: "@belotag" },
                  { id: "cvu" as const, label: "CVU / Alias" },
                  {
                    id: "crypto" as const,
                    label: cryptoAllowed ? "Cripto" : "Cripto (OFF)",
                  },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSendMethod(m.id);
                      if (m.id === "belotag") setRecipient("@sofia");
                      else if (m.id === "cvu") setRecipient("alquiler.depto.belo");
                      else setRecipient("0x71C...9A4");
                    }}
                    className={cn(
                      "rounded-xl border px-2 py-2 text-xs font-semibold transition-colors",
                      sendMethod === m.id
                        ? "border-primary bg-secondary text-secondary-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Moneda
                  </label>
                  <select
                    aria-label="Moneda para enviar"
                    value={sourceCurrency}
                    onChange={(e) => setSourceCurrency(e.target.value as Currency)}
                    className="h-10 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {(["USDC", "ARS", "BRL"] as Currency[]).map((c) => (
                      <option key={c} value={c}>
                        {currencyChipLabel(c)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <label
                    htmlFor="move-recipient-input"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Destinatario
                  </label>
                  <Input
                    id="move-recipient-input"
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                    placeholder={
                      sendMethod === "cvu"
                        ? "alias.cvu.belo"
                        : sendMethod === "crypto"
                          ? "0x..."
                          : "@usuario"
                    }
                    className="surface-well h-10 rounded-xl text-xs"
                  />
                </div>
              </div>

              {sendMethod !== "crypto" && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    Agenda:
                  </span>
                  {snapshot.contacts
                    .filter((c) =>
                      sendMethod === "belotag"
                        ? c.rail === "belotag"
                        : c.rail === "cvuAlias"
                    )
                    .map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setRecipient(c.handle)}
                        className="rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary/45"
                      >
                        {c.name} ({c.handle})
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Pix payment options */}
          {tab === "pix" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Pagar desde
                </label>
                <select
                  aria-label="Moneda para pagar Pix"
                  value={sourceCurrency}
                  onChange={(e) => setSourceCurrency(e.target.value as Currency)}
                  className="h-10 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="BRL">Reales (BRL)</option>
                  <option value="USDC">Dólares (USDC)</option>
                </select>
              </div>
              <div className="min-w-0 space-y-1.5">
                <label
                  htmlFor="move-pix-input"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Clave Pix o comercio
                </label>
                <Input
                  id="move-pix-input"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder="comercio@pix.br"
                  className="surface-well h-10 rounded-xl text-xs"
                />
              </div>
            </div>
          )}

          {/* Piggy bank options */}
          {tab === "piggy" && (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {snapshot.piggyBanks.map((pb) => {
                  const selected = pb.id === piggyBankId;
                  return (
                    <button
                      key={pb.id}
                      type="button"
                      onClick={() => setPiggyBankId(pb.id)}
                      className={cn(
                        "min-w-0 rounded-xl border p-3 text-left transition-colors",
                        selected
                          ? "border-primary bg-secondary/75"
                          : "border-border bg-background/60 hover:bg-accent/40"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-foreground">
                          {pb.name}
                        </span>
                        <span className="shrink-0 text-[11px] font-semibold text-success tabular-nums">
                          {pb.annualYieldPercent}%
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                        USD {formatAmount(pb.balance)} de USD{" "}
                        {formatAmount(pb.goal)}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Separar desde
                </label>
                <select
                  aria-label="Moneda para ahorrar en alcancía"
                  value={sourceCurrency}
                  onChange={(e) => setSourceCurrency(e.target.value as Currency)}
                  className="h-10 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="ARS">Pesos (ARS)</option>
                  <option value="USDC">Dólares digitales (USDC)</option>
                </select>
              </div>
            </div>
          )}

          {/* Amount input + Quick fraction helpers */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label
                htmlFor="move-amount-input"
                className="font-semibold text-foreground"
              >
                Monto en {sourceCurrency}
              </label>
              <span className="text-muted-foreground tabular-nums">
                Disponible: {formatMoney(availableAmount, sourceCurrency)}
              </span>
            </div>

            <Input
              id="move-amount-input"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Ej: 50000"
              className="surface-well h-12 rounded-xl font-mono text-lg font-semibold tabular-nums"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => fillFraction(0.25)}
                className="rounded-lg border border-border bg-background/70 px-2.5 py-1 text-xs font-medium text-foreground hover:border-primary/45"
              >
                25%
              </button>
              <button
                type="button"
                onClick={() => fillFraction(0.5)}
                className="rounded-lg border border-border bg-background/70 px-2.5 py-1 text-xs font-medium text-foreground hover:border-primary/45"
              >
                50%
              </button>
              <button
                type="button"
                onClick={fillMaxSafeCap}
                className="rounded-lg border border-border bg-background/70 px-2.5 py-1 text-xs font-medium text-primary hover:border-primary/45"
              >
                Máx tope (USD {formatAmount(perTxLimitUsd, 0)})
              </button>
            </div>
          </div>

          {/* Transparent live estimate */}
          <div className="space-y-1.5 border-y border-border py-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Recibe / acredita aprox.</span>
              <span className="font-semibold text-primary tabular-nums">
                {formatMoney(estimatedTarget, effectiveTarget)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Comisión estimada</span>
              <span className="font-medium text-foreground tabular-nums">
                {feePercent === 0 ? "0,00% (Gratis)" : `${feePercent.toFixed(2)}%`}
              </span>
            </div>
            {(exceedsPerTxCap || exceedsBalance) && (
              <p className="pt-1 text-[11px] font-medium text-warning">
                {exceedsBalance
                  ? "Supera tu saldo disponible actual — el escudo en Rust lo detendrá al verificar."
                  : `Equivale a ~USD ${formatAmount(estimatedUsd)} y supera tu tope por operación (USD ${formatAmount(perTxLimitUsd, 0)}) — el escudo en Rust lo revisará.`}
              </p>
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

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              className="w-full sm:w-auto"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={busy || validAmount <= 0}
              className="w-full sm:w-auto"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Verificar reglas y continuar</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
