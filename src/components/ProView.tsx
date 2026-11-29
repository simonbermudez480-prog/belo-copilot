import { useEffect, useState } from "react";
import { Check, Copy, KeyRound, RefreshCw, Shield, Sparkles, Terminal, Wifi } from "lucide-react";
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
  AssistantLlmProvider,
  Currency,
  DashboardSnapshot,
  LocalMcpCredentials,
  LocalMcpScope,
  PaymentRail,
  RuleUpdateRequest,
  SaveAssistantLlmConfigRequest,
} from "@/types/belo";
import { cn } from "@/lib/utils";

interface ProViewProps {
  snapshot: DashboardSnapshot;
  onUpdateRules: (patch: RuleUpdateRequest) => void;
  onToggleLocalMcp: (enabled: boolean) => void;
  onSetLocalMcpScope: (scope: LocalMcpScope) => void;
  onRotateLocalMcpToken: () => void;
  onGetLocalMcpCredentials: () => Promise<LocalMcpCredentials>;
  onSaveAssistantLlmConfig: (req: SaveAssistantLlmConfigRequest) => Promise<void>;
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

const DEFAULT_BASE_BY_PROVIDER: Record<AssistantLlmProvider, string> = {
  rustOnly: "https://generativelanguage.googleapis.com/v1beta/models",
  gemini: "https://generativelanguage.googleapis.com/v1beta/models",
  openAiCompatible: "https://api.openai.com/v1/chat/completions",
};

const DEFAULT_MODEL_BY_PROVIDER: Record<AssistantLlmProvider, string> = {
  rustOnly: "gemini-3.1-flash-lite",
  gemini: "gemini-3.1-flash-lite",
  openAiCompatible: "google/gemini-2.5-flash-lite",
};

export function ProView({
  snapshot,
  onUpdateRules,
  onToggleLocalMcp,
  onSetLocalMcpScope,
  onRotateLocalMcpToken,
  onGetLocalMcpCredentials,
  onSaveAssistantLlmConfig,
  onOpenConnect,
}: ProViewProps) {
  const { rules, mcpTraces, auditLog, oauthStatus, contacts, localMcpStatus, assistantLlm } =
    snapshot;
  const maxFee = Number.parseFloat(rules.maxFeePercent);
  const [copiedField, setCopiedField] = useState<"json" | "token" | null>(null);
  const [showConfigPreview, setShowConfigPreview] = useState(false);
  const [configJsonPreview, setConfigJsonPreview] = useState<string | null>(null);

  const [llmProvider, setLlmProvider] = useState<AssistantLlmProvider>(assistantLlm.provider);
  const [llmModel, setLlmModel] = useState(assistantLlm.model);
  const [llmFallbacks, setLlmFallbacks] = useState(
    (assistantLlm.fallbackModels ?? []).join(", ")
  );
  const [llmBaseUrl, setLlmBaseUrl] = useState(assistantLlm.baseUrl);
  const [llmApiKey, setLlmApiKey] = useState("");
  const [llmError, setLlmError] = useState<string | null>(null);
  const [llmSaving, setLlmSaving] = useState(false);

  useEffect(() => {
    setLlmProvider(assistantLlm.provider);
    setLlmModel(assistantLlm.model);
    setLlmFallbacks((assistantLlm.fallbackModels ?? []).join(", "));
    setLlmBaseUrl(assistantLlm.baseUrl);
    setLlmApiKey("");
  }, [assistantLlm]);

  const handleLlmProviderChange = (next: AssistantLlmProvider) => {
    setLlmProvider(next);
    setLlmError(null);
    if (llmModel === DEFAULT_MODEL_BY_PROVIDER[llmProvider] || !llmModel.trim()) {
      setLlmModel(DEFAULT_MODEL_BY_PROVIDER[next]);
    }
    if (llmBaseUrl === DEFAULT_BASE_BY_PROVIDER[llmProvider] || !llmBaseUrl.trim()) {
      setLlmBaseUrl(DEFAULT_BASE_BY_PROVIDER[next]);
    }
  };

  const handleSaveLlm = async (clearApiKey = false) => {
    setLlmError(null);
    setLlmSaving(true);
    try {
      const parsedFallbacks = llmFallbacks
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await onSaveAssistantLlmConfig({
        provider: clearApiKey ? "rustOnly" : llmProvider,
        model: llmModel.trim() || DEFAULT_MODEL_BY_PROVIDER[llmProvider],
        fallbackModels: parsedFallbacks,
        baseUrl: llmBaseUrl.trim() || DEFAULT_BASE_BY_PROVIDER[llmProvider],
        apiKey: clearApiKey ? null : llmApiKey.trim() || null,
        clearApiKey,
      });
      setLlmApiKey("");
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : String(err));
    } finally {
      setLlmSaving(false);
    }
  };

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

      {/* Advanced AI Provider & Fallback Cascade (kept out of Simple Mode) */}
      <section
        aria-label="Motor de IA y cascada de modelos"
        className="surface-sheet min-w-0 rounded-2xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary shrink-0" />
              <h3 className="text-base font-semibold text-foreground">
                Motor de IA y cascada de modelos (avanzado)
              </h3>
              <Badge variant={assistantLlm.configured ? "success" : "secondary"}>
                {assistantLlm.configured ? "Cascada IA activa" : "Solo sin conexión"}
              </Badge>
            </div>
            <p className="max-w-[72ch] text-xs text-muted-foreground leading-relaxed">
              Configuración técnica separada del Modo Simple. Si el modelo principal
              alcanza cuota o falla, Rust avanza automáticamente por toda la cascada
              de respaldo sin exponérselo al usuario final y manteniendo inviolables
              las 11 reglas + OTP.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
          {(
            [
              { id: "gemini", label: "Proveedor Google AI (Gemini)" },
              { id: "openAiCompatible", label: "OpenAI / Compatible / Local" },
              { id: "rustOnly", label: "Solo modo sin conexión (Rust)" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleLlmProviderChange(opt.id)}
              className={cn(
                "rounded-xl border px-3.5 py-2.5 text-left font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                llmProvider === opt.id
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-background/70 text-foreground hover:border-primary/40"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {llmProvider !== "rustOnly" && (
          <div className="space-y-3 text-xs">
            {llmProvider === "openAiCompatible" && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Presets rápidos:
                </span>
                {(
                  [
                    {
                      label: "OpenRouter (Cascada)",
                      base: "https://openrouter.ai/api/v1/chat/completions",
                      model: "google/gemini-2.5-flash-lite",
                      fallbacks:
                        "nvidia/nemotron-3.5-lightning:free, qwen/qwen3.5-flash-02-23, qwen/qwen3.7-flash",
                    },
                    {
                      label: "OpenAI",
                      base: "https://api.openai.com/v1/chat/completions",
                      model: "gpt-4o-mini",
                      fallbacks: "gpt-4.1-mini",
                    },
                    {
                      label: "Ollama local",
                      base: "http://127.0.0.1:11434/v1/chat/completions",
                      model: "llama3.1:8b",
                      fallbacks: "",
                    },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setLlmBaseUrl(preset.base);
                      setLlmModel(preset.model);
                      setLlmFallbacks(preset.fallbacks);
                    }}
                    className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="block font-medium text-muted-foreground">
                  Modelo principal
                </span>
                <input
                  type="text"
                  value={llmModel}
                  onChange={(e) => setLlmModel(e.target.value)}
                  placeholder={DEFAULT_MODEL_BY_PROVIDER[llmProvider]}
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1">
                <span className="block font-medium text-muted-foreground">
                  API Key (solo en backend Rust)
                </span>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                  <input
                    type="password"
                    value={llmApiKey}
                    onChange={(e) => setLlmApiKey(e.target.value)}
                    placeholder={
                      assistantLlm.apiKeyPreview
                        ? `Guardada (${assistantLlm.apiKeyPreview})`
                        : "Pega tu clave o déjala vacía si es endpoint local"
                    }
                    className="h-9 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="block font-medium text-muted-foreground">
                  Cascada de respaldo (modelos en orden separados por coma)
                </span>
                <input
                  type="text"
                  value={llmFallbacks}
                  onChange={(e) => setLlmFallbacks(e.target.value)}
                  placeholder="gemini-3.1-flash-lite, gemini-3.5-flash, gemini-2.5-flash-lite"
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 font-mono text-[11px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="block font-medium text-muted-foreground">
                  Endpoint HTTPS o local (Ollama / LM Studio)
                </span>
                <input
                  type="text"
                  value={llmBaseUrl}
                  onChange={(e) => setLlmBaseUrl(e.target.value)}
                  placeholder={DEFAULT_BASE_BY_PROVIDER[llmProvider]}
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 font-mono text-[11px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>
            </div>
          </div>
        )}

        {llmError && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {llmError}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            disabled={llmSaving}
            onClick={() => {
              void handleSaveLlm(false);
            }}
            className="h-8 bg-[#5b21b6] text-white hover:bg-[#4c1d95] dark:bg-[#6d28d9] dark:text-white dark:hover:bg-[#5b21b6] text-xs"
          >
            {llmSaving ? "Guardando..." : "Aplicar configuración"}
          </Button>
          {assistantLlm.apiKeyPreview && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={llmSaving}
              onClick={() => {
                void handleSaveLlm(true);
              }}
              className="h-8 text-xs text-destructive"
            >
              Borrar clave
            </Button>
          )}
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
