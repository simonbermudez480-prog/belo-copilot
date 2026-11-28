import type { Currency, PaymentRail, ProposalStatus } from "@/types/belo";

export function formatAmount(value: string | number, decimals = 2): string {
  const num = typeof value === "string" ? Number.parseFloat(value) : value;
  if (!Number.isFinite(num)) return "0.00";
  return new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

export function formatMoney(value: string | number, currency: Currency): string {
  const decimals = currency === "BTC" || currency === "ETH" ? 6 : 2;
  const formatted = formatAmount(value, decimals);
  switch (currency) {
    case "ARS":
      return `$ ${formatted} ARS`;
    case "USDC":
    case "USDT":
      return `USD ${formatted}`;
    case "BRL":
      return `R$ ${formatted} BRL`;
    case "BTC":
      return `${formatted} BTC`;
    case "ETH":
      return `${formatted} ETH`;
  }
}

export function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return new Intl.DateTimeFormat("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function railLabel(rail: PaymentRail): string {
  switch (rail) {
    case "internalSwap":
      return "Cambio interno Belo";
    case "piggyBank":
      return "Alcancía con rendimiento";
    case "belotag":
      return "Transferencia @belotag";
    case "cvuAlias":
      return "CVU / CBU / Alias";
    case "pix":
      return "Retiro por Pix (Brasil)";
    case "crypto":
      return "Red Cripto on-chain";
  }
}

export function currencyFriendlyName(currency: Currency): string {
  switch (currency) {
    case "ARS":
      return "Pesos argentinos (ARS)";
    case "USDC":
      return "Dólares digitales (USDC)";
    case "USDT":
      return "Dólares digitales (USDT)";
    case "BRL":
      return "Reales para Pix (BRL)";
    case "BTC":
      return "Bitcoin (BTC)";
    case "ETH":
      return "Ethereum (ETH)";
  }
}

export function statusLabel(status: ProposalStatus): {
  text: string;
  badgeVariant: "success" | "warning" | "destructive" | "secondary" | "outline";
} {
  switch (status) {
    case "executed":
      return { text: "Ejecutada con tu permiso", badgeVariant: "success" };
    case "awaitingHumanApproval":
      return { text: "Esperando tu código Belo", badgeVariant: "warning" };
    case "blockedByPolicy":
      return { text: "Frenada por tus reglas", badgeVariant: "destructive" };
    case "rejectedByUser":
      return { text: "Descartada por ti", badgeVariant: "secondary" };
    case "expired":
      return { text: "Cotización vencida", badgeVariant: "outline" };
  }
}
