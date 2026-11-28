import { useState } from "react";
import { Check, Copy, KeyRound, RefreshCw, Shield, Terminal, Wifi } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import {
  currencyFriendlyName,
  formatAmount,
  formatTimeShort,
  railLabel,
  statusLabel,
} from "@/lib/format";
import type {
  Currency,
  DashboardSnapshot,
  LocalMcpCredentials,
  LocalMcpScope,
  PaymentRail,
  RuleUpdateRequest,
} from "@/types/belo";
import { cn } from "@/lib/utils";

interface ProViewProps {
  snapshot: DashboardSnapshot;
  onUpdateRules: (patch: RuleUpdateRequest) => void;
  onToggleLocalMcp: (enabled: boolean) => void;
  onSetLocalMcpScope: (scope: LocalMcpScope) => void;
  onRotateLocalMcpToken: () => void;
  onGetLocalMcpCredentials: () => Promise<LocalMcpCredentials>;
  onOpenConnect: () => void;
}

const ALL_RAILS: PaymentRail[] = [
  "internalSwap",
  "piggyBank",
  "belotag",
  "cvuAlias",
  "pix",
  "crypto",
];

const ALL_CURRENCIES: Currency[] = ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"];

export function ProView({
  snapshot,
  onUpdateRules,
  onToggleLocalMcp,
  onSetLocalMcpScope,
  onRotateLocalMcpToken,
  onGetLocalMcpCredentials,
  onOpenConnect,
}: ProViewProps) {
  const { rules, mcpTraces, auditLog, oauthStatus, contacts, localMcpStatus } =
    snapshot;
  const maxFee = Number.parseFloat(rules.maxFeePercent);
  const [copiedField, setCopiedField] = useState<"json" | "token" | null>(null);
  const [showConfigPreview, setShowConfigPreview] = useState(false);
  const [configJsonPreview, setConfigJsonPreview] = useState<string | null>(null);

  const handleCopyCredentials = async (kind: "json" | "token") => {
    try {
      const creds = await onGetLocalMcpCredentials();
      setConfigJsonPreview(creds.claudeConfigJson);
      const value = kind === "json" ? creds.claudeConfigJson : creds.bearerToken;
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(value);
      }
      setCopiedField(kind);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Silently ignore clipboard denial in headless browsers
    }
  };

  const handleTogglePreview = async () => {
    if (!showConfigPreview && !configJsonPreview) {
      try {
        const creds = await onGetLocalMcpCredentials();
        setConfigJsonPreview(creds.claudeConfigJson);
      } catch {
        // Ignore
      }
    }
    setShowConfigPreview((prev) => !prev);
  };

  const toggleRail = (rail: PaymentRail, enabled: boolean) => {
    const next = enabled
      ? Array.from(new Set([...rules.allowedRails, rail]))
      : rules.allowedRails.filter((r) => r !== rail);
    onUpdateRules({ allowedRails: next });
  };

  const toggleCurrency = (currency: Currency, enabled: boolean) => {
    const next = enabled
      ? Array.from(new Set([...rules.allowedCurrencies, currency]))
      : rules.allowedCurrencies.filter((c) => c !== currency);
    if (next.length === 0) return;
    onUpdateRules({ allowedCurrencies: next });
  };

  return (
    <div className="space-y-8">
      {/* Calm Operate Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Apartado Pro
          </h2>
          <p className="max-w-[66ch] text-sm text-muted-foreground">
            Controles técnicos separados del Modo Simple para habilitar redes
            on-chain, revisar trazas JSON-RPC de Belo MCP y auditar cada firma.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onOpenConnect}>
          <Wifi className="h-4 w-4 text-primary" />
          <span>Conexión Belo MCP</span>
        </Button>
      </div>

      {/* Two-Column Hairline Policies */}
      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left: Rails & Currencies */}
        <section className="surface-sheet min-w-0 rounded-2xl p-6 space-y-6 lg:col-span-6">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Rieles y monedas autorizadas
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              La red cripto on-chain arranca desactivada para evitar errores
              irreversibles en personas nuevas.
            </p>
          </div>

          <div className="divide-y divide-border border-y border-border">
            {ALL_RAILS.map((rail) => {
              const enabled = rules.allowedRails.includes(rail);
              return (
                <div
                  key={rail}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {railLabel(rail)}
                    </p>
                    {rail === "crypto" && (
                      <p className="text-xs text-muted-foreground">
                        Transferencias on-chain irreversibles
                      </p>
                    )}
                  </div>
                  <Switch
                    checked={enabled}
                    aria-label={`Habilitar ${railLabel(rail)}`}
                    onCheckedChange={(val) => toggleRail(rail, val)}
                  />
                </div>
              );
            })}
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-muted-foreground">
              Monedas permitidas
            </p>
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {ALL_CURRENCIES.map((cur) => {
                const enabled = rules.allowedCurrencies.includes(cur);
                return (
                  <div
                    key={cur}
                    className="flex items-center justify-between gap-2 border-b border-border py-2"
                  >
                    <span className="text-xs font-medium text-foreground">
                      {currencyFriendlyName(cur)}
                    </span>
                    <Switch
                      checked={enabled}
                      aria-label={`Habilitar moneda ${cur}`}
                      onCheckedChange={(val) => toggleCurrency(cur, val)}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Advanced Policies & Live MCP Metadata */}
        <section className="surface-sheet min-w-0 rounded-2xl p-6 space-y-6 lg:col-span-6">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Políticas avanzadas y OAuth Belo MCP
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Validaciones ejecutadas en Rust antes de generar cotizaciones.
            </p>
          </div>

          <div className="divide-y divide-border border-y border-border">
            <div className="flex items-center justify-between gap-3 py-3.5">
              <div>
                <p className="text-sm font-medium text-foreground">
                  Solo enviar a contactos de confianza
                </p>
                <p className="text-xs text-muted-foreground">
                  Agenda verificada: {contacts.map((c) => c.handle).join(", ")}
                </p>
              </div>
              <Switch
                checked={rules.trustedContactsOnly}
                aria-label="Restringir envíos solo a contactos de confianza"
                onCheckedChange={(val) =>
                  onUpdateRules({ trustedContactsOnly: val })
                }
              />
            </div>

            <div className="space-y-2.5 py-4">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-foreground">
                  Techo máximo de comisión
                </span>
                <span className="font-mono text-sm font-semibold text-primary tabular-nums">
                  {formatAmount(maxFee)}%
                </span>
              </div>
              <Slider
                value={[maxFee]}
                min={0.25}
                max={3.0}
                step={0.25}
                aria-label="Techo máximo de comisión en porcentaje"
                onValueChange={(vals) => {
                  if (vals[0] !== undefined) {
                    onUpdateRules({ maxFeePercent: String(vals[0]) });
                  }
                }}
              />
            </div>
          </div>

          {/* Recessed MCP Well */}
          <div className="surface-well min-w-0 space-y-2.5 rounded-xl p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                Servidor MCP de Belo
              </span>
              <Badge variant={oauthStatus.connected ? "success" : "secondary"}>
                {oauthStatus.connected
                  ? "OAuth conectado"
                  : snapshot.mode === "simulated"
                    ? "Modo Simulado"
                    : "Listo para OAuth PKCE"}
              </Badge>
            </div>
            <p className="font-mono text-foreground break-all">{oauthStatus.mcpUrl}</p>
            <p className="text-muted-foreground leading-relaxed break-words">
              {oauthStatus.note}
            </p>
            <p className="font-mono text-[11px] text-muted-foreground pt-1 break-words">
              OAuth 2.1 DCR + PKCE S256 | Backoff 429 (3 reintentos) | Scopes:{" "}
              {oauthStatus.grantedScopes.join(", ")}
            </p>
          </div>
        </section>
      </div>

      {/* Official Local MCP Gateway Server (MCP-over-MCP Firewall) */}
      <section
        aria-label="Servidor MCP de belo Copilot"
        className="surface-sheet min-w-0 rounded-2xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Shield className="h-4 w-4 text-primary shrink-0" />
              <h3 className="text-base font-semibold text-foreground">
                Servidor MCP de belo Copilot (para IAs externas)
              </h3>
              <Badge variant={localMcpStatus.running ? "success" : "secondary"}>
                {localMcpStatus.running ? "Activo" : "Apagado"}
              </Badge>
            </div>
            <p className="max-w-[70ch] text-xs text-muted-foreground leading-relaxed">
              Conecta Claude, ChatGPT, Cursor o cualquier cliente MCP compatible.
              Todas las llamadas pasan por el guardián determinístico en Rust
              antes de tocar tu cuenta Belo.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-xs font-medium text-foreground">
              {localMcpStatus.running ? "Encendido" : "Apagado"}
            </span>
            <Switch
              checked={localMcpStatus.running}
              aria-label="Activar servidor MCP de belo Copilot"
              onCheckedChange={onToggleLocalMcp}
            />
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          {/* Endpoint, Token & Copy Controls */}
          <div className="surface-well min-w-0 space-y-3 rounded-xl p-4 text-xs lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                Endpoint HTTP Streamable (solo loopback)
              </span>
              <span className="font-mono text-[11px] text-primary tabular-nums">
                {localMcpStatus.toolCount} herramientas ·{" "}
                {localMcpStatus.resourceCount} recursos ·{" "}
                {localMcpStatus.promptCount} prompts ·{" "}
                {localMcpStatus.requestsServed} pedidos
              </span>
            </div>

            <p className="font-mono text-foreground break-all">
              {localMcpStatus.endpointUrl}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <KeyRound className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="font-mono text-foreground break-all">
                  {localMcpStatus.tokenPreview}
                </span>
              </div>
              {localMcpStatus.lastClientName && (
                <span className="text-[11px] text-muted-foreground">
                  Último cliente: {localMcpStatus.lastClientName}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => {
                  void handleCopyCredentials("json");
                }}
              >
                {copiedField === "json" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>
                  {copiedField === "json" ? "Config copiada" : "Copiar config JSON"}
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => {
                  void handleCopyCredentials("token");
                }}
              >
                {copiedField === "token" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>
                  {copiedField === "token" ? "Token copiado" : "Copiar token"}
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={onRotateLocalMcpToken}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Rotar token</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => {
                  void handleTogglePreview();
                }}
              >
                {showConfigPreview ? "Ocultar JSON" : "Ver JSON"}
              </Button>
            </div>

            {showConfigPreview && configJsonPreview && (
              <pre className="mt-2 max-w-full overflow-x-auto rounded-lg border border-border bg-background/80 p-3 font-mono text-[11px] text-foreground">
                {configJsonPreview}
              </pre>
            )}

            <p className="text-muted-foreground leading-relaxed break-words">
              {localMcpStatus.note}
            </p>
          </div>

          {/* Scope & Non-Bypass Security Guarantee */}
          <div className="surface-well min-w-0 space-y-3 rounded-xl p-4 text-xs lg:col-span-5">
            <span className="block font-semibold text-foreground">
              Permisos del agente externo
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              <button
                type="button"
                onClick={() => onSetLocalMcpScope("readOnly")}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left transition-colors",
                  localMcpStatus.scope === "readOnly"
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="block font-semibold text-foreground">
                  Solo lectura + simulaciones
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  Saldos, tasas en vivo, forecast, reglas y dry-run.
                </span>
              </button>
              <button
                type="button"
                onClick={() => onSetLocalMcpScope("proposeOnly")}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left transition-colors",
                  localMcpStatus.scope === "proposeOnly"
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="block font-semibold text-foreground">
                  Lectura + Proponer (OTP obligatorio)
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  Prepara movimientos y rutinas; jamás ejecuta sin tu código.
                </span>
              </button>
            </div>

            <div className="rounded-lg border border-border bg-background/60 px-3 py-2.5 text-[11px] text-muted-foreground leading-relaxed">
              <strong className="text-foreground">Frontera inviolable:</strong>{" "}
              Solo escucha en <span className="font-mono">127.0.0.1</span>.
              Ninguna IA externa puede aprobar códigos OTP, subir topes ni
              descongelar el escudo.
            </div>
          </div>
        </div>
      </section>

      {/* Live MCP Trace Inspector */}
      <section className="surface-sheet rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-primary" />
          <h3 className="text-base font-semibold text-foreground">
            Inspector de llamadas MCP (JSON-RPC)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2.5 pr-4 font-semibold">Hora</th>
                <th className="py-2.5 pr-4 font-semibold">Herramienta</th>
                <th className="py-2.5 pr-4 font-semibold">Estado</th>
                <th className="py-2.5 pr-4 font-semibold">Latencia</th>
                <th className="py-2.5 pr-4 font-semibold">Parámetros</th>
                <th className="py-2.5 font-semibold">Respuesta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono">
              {mcpTraces.map((tr) => (
                <tr key={tr.id} className="align-top transition-colors hover:bg-muted/35">
                  <td className="py-3 pr-4 whitespace-nowrap text-muted-foreground tabular-nums">
                    {formatTimeShort(tr.timestamp)}
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap font-medium text-primary">
                    {tr.toolName}
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    <Badge
                      variant={
                        tr.status.includes("FROZEN") ? "destructive" : "success"
                      }
                    >
                      {tr.status}
                    </Badge>
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap text-muted-foreground tabular-nums">
                    {tr.latencyMs} ms
                  </td>
                  <td className="py-3 pr-4 text-foreground/85">
                    {tr.requestSummary}
                  </td>
                  <td className="py-3 text-muted-foreground">
                    {tr.responseSummary}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Deterministic Audit Ledger */}
      <section className="surface-sheet rounded-2xl p-6 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-foreground">
            Libro de auditoría determinístico
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Registro completo con clave de idempotencia, regla aplicada y
            método de confirmación.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2.5 pr-4 font-semibold">Idempotencia</th>
                <th className="py-2.5 pr-4 font-semibold">Operación</th>
                <th className="py-2.5 pr-4 font-semibold">Estado</th>
                <th className="py-2.5 pr-4 font-semibold">Montos</th>
                <th className="py-2.5 pr-4 font-semibold">Comisión</th>
                <th className="py-2.5 font-semibold">Regla y verificación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {auditLog.map((row) => {
                const meta = statusLabel(row.status);
                return (
                  <tr key={row.id} className="align-top transition-colors hover:bg-muted/35">
                    <td className="py-3 pr-4 font-mono text-muted-foreground whitespace-nowrap">
                      {row.idempotencyKey}
                    </td>
                    <td className="py-3 pr-4 font-medium text-foreground">
                      {row.actionTitle}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <Badge variant={meta.badgeVariant}>{meta.text}</Badge>
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums whitespace-nowrap">
                      {row.amountDisplay}
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums whitespace-nowrap text-muted-foreground">
                      {row.feeDisplay}
                    </td>
                    <td className="py-3 text-muted-foreground">
                      {row.ruleSummary} — {row.approvalMethod}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
