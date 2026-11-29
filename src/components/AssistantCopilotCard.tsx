import { useEffect, useRef, useState } from "react";
import {
  Ban,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  KeyRound,
  Mic,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  ActionProposal,
  AssistantActionRecord,
  AssistantLlmConfigView,
  AssistantLlmProvider,
  SaveAssistantLlmConfigRequest,
} from "@/types/belo";
import { cn } from "@/lib/utils";

export interface AssistantChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  viaVoice?: boolean;
  engineLabel?: string;
  actionsTaken?: AssistantActionRecord[];
  isError?: boolean;
}

interface AssistantCopilotCardProps {
  llmConfig: AssistantLlmConfigView;
  activeProposal?: ActionProposal | null;
  messages: AssistantChatEntry[];
  busy: boolean;
  onSendMessage: (message: string) => void;
  onClearChat: () => void;
  onSaveLlmConfig: (req: SaveAssistantLlmConfigRequest) => Promise<void>;
  onOpenApproval: () => void;
}

const ASSISTANT_CHIPS = [
  {
    label: "Pasar $80.000 pesos a dólares",
    prompt: "Pasá 80.000 pesos a dólares digitales",
  },
  {
    label: "¿Me alcanza para mis rutinas?",
    prompt: "¿Me alcanza para mis rutinas los próximos 7 días?",
  },
  {
    label: "Habilitar Pix y tope USD 200",
    prompt: "Habilitá Pix y subí mi tope por operación a 200 dólares",
  },
  {
    label: "Programar pasajes Lun–Vie 7hs",
    prompt: "Todos los lunes a viernes a las 7 pasale 5 dólares a @sofia para pasajes",
  },
];

const DEFAULT_BASE_BY_PROVIDER: Record<AssistantLlmProvider, string> = {
  rustOnly: "https://generativelanguage.googleapis.com/v1beta/models",
  gemini: "https://generativelanguage.googleapis.com/v1beta/models",
  openAiCompatible: "https://api.openai.com/v1/chat/completions",
};

const DEFAULT_MODEL_BY_PROVIDER: Record<AssistantLlmProvider, string> = {
  rustOnly: "gemini-2.5-flash-lite",
  gemini: "gemini-2.5-flash-lite",
  openAiCompatible: "gpt-4o-mini",
};

export function AssistantCopilotCard({
  llmConfig,
  activeProposal,
  messages,
  busy,
  onSendMessage,
  onClearChat,
  onSaveLlmConfig,
  onOpenApproval,
}: AssistantCopilotCardProps) {
  const [input, setInput] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [provider, setProvider] = useState<AssistantLlmProvider>(
    llmConfig.provider
  );
  const [model, setModel] = useState(llmConfig.model);
  const [baseUrl, setBaseUrl] = useState(llmConfig.baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [configError, setConfigError] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!settingsOpen) {
      setProvider(llmConfig.provider);
      setModel(llmConfig.model);
      setBaseUrl(llmConfig.baseUrl);
      setApiKey("");
      setConfigError(null);
    }
  }, [llmConfig, settingsOpen]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, busy]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || busy) return;
    const text = input.trim();
    setInput("");
    onSendMessage(text);
  };

  const handleQuickPrompt = (prompt: string) => {
    if (busy) return;
    onSendMessage(prompt);
  };

  const handleProviderChange = (next: AssistantLlmProvider) => {
    setProvider(next);
    setConfigError(null);
    if (
      model === DEFAULT_MODEL_BY_PROVIDER[provider] ||
      !model.trim()
    ) {
      setModel(DEFAULT_MODEL_BY_PROVIDER[next]);
    }
    if (
      baseUrl === DEFAULT_BASE_BY_PROVIDER[provider] ||
      !baseUrl.trim()
    ) {
      setBaseUrl(DEFAULT_BASE_BY_PROVIDER[next]);
    }
  };

  const handleSaveConfig = async (clearApiKey = false) => {
    setConfigError(null);
    setSavingConfig(true);
    try {
      await onSaveLlmConfig({
        provider: clearApiKey ? "rustOnly" : provider,
        model: model.trim() || DEFAULT_MODEL_BY_PROVIDER[provider],
        baseUrl: baseUrl.trim() || DEFAULT_BASE_BY_PROVIDER[provider],
        apiKey: clearApiKey ? null : apiKey.trim() || null,
        clearApiKey,
      });
      setApiKey("");
      setSettingsOpen(false);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <section
      aria-label="Asistente IA integrado en Modo Simple"
      className="surface-sheet rounded-2xl p-5 sm:p-6 space-y-4"
    >
      {/* Header + Engine Selector */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
              <Bot className="h-4 w-4" />
            </span>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              Asistente IA de belo
            </h2>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                llmConfig.configured
                  ? "border-primary/25 bg-primary/10 text-primary"
                  : "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              )}
            >
              {llmConfig.configured ? (
                <Sparkles className="h-3 w-3 shrink-0" />
              ) : (
                <Cpu className="h-3 w-3 shrink-0" />
              )}
              <span className="truncate max-w-[210px]">
                {llmConfig.configured ? llmConfig.model : "Motor Rust (11 reglas)"}
              </span>
            </span>
          </div>
          <p className="max-w-[60ch] text-xs sm:text-sm text-muted-foreground leading-relaxed">
            Pide movimientos, rutinas, cambios de reglas, simulaciones o consultas
            de toda la app. Nada sale sin tu código Belo.
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {messages.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onClearChat}
              className="h-8 gap-1 px-2.5 text-xs text-muted-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Limpiar</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((v) => !v)}
            className="h-8 gap-1.5 text-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{llmConfig.configured ? "IA conectada" : "Conectar IA"}</span>
          </Button>
        </div>
      </div>

      {/* Collapsible Inline LLM Provider Configuration */}
      {settingsOpen && (
        <div className="surface-well rounded-xl border border-border p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-foreground">
              Cerebro del asistente (siempre protegido por Rust)
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>OTP obligatorio inviolable</span>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(
              [
                { id: "rustOnly", label: "Solo Rust (offline)" },
                { id: "gemini", label: "Google Gemini" },
                { id: "openAiCompatible", label: "OpenAI / Local" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleProviderChange(opt.id)}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  provider === opt.id
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background/80 text-foreground hover:border-primary/40"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {provider !== "rustOnly" && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="block font-medium text-muted-foreground">
                  Modelo
                </span>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={DEFAULT_MODEL_BY_PROVIDER[provider]}
                  className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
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
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      llmConfig.apiKeyPreview
                        ? `Guardada (${llmConfig.apiKeyPreview})`
                        : "Pega tu clave o déjala vacía si es Ollama local"
                    }
                    className="h-9 w-full rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="block font-medium text-muted-foreground">
                  Endpoint HTTPS o local (Ollama / LM Studio)
                </span>
                <input
                  type="text"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder={DEFAULT_BASE_BY_PROVIDER[provider]}
                  className="h-9 w-full rounded-lg border border-border bg-background px-2.5 font-mono text-[11px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>
            </div>
          )}

          {configError && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-destructive">
              {configError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              disabled={savingConfig}
              onClick={() => {
                void handleSaveConfig(false);
              }}
              className="h-8 bg-[#5b21b6] text-white hover:bg-[#4c1d95] dark:bg-[#6d28d9] dark:text-white dark:hover:bg-[#5b21b6] text-xs"
            >
              {savingConfig ? "Guardando..." : "Aplicar motor"}
            </Button>
            {llmConfig.apiKeyPreview && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={savingConfig}
                onClick={() => {
                  void handleSaveConfig(true);
                }}
                className="h-8 text-xs text-destructive"
              >
                Borrar clave
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={savingConfig}
              onClick={() => setSettingsOpen(false)}
              className="ml-auto h-8 text-xs"
            >
              Cerrar
            </Button>
          </div>
        </div>
      )}

      {/* Conversational Thread */}
      <div
        ref={scrollRef}
        aria-live="polite"
        className="surface-well max-h-[340px] space-y-3 overflow-y-auto rounded-xl p-3.5"
      >
        {messages.length === 0 ? (
          <div className="space-y-2 text-xs text-muted-foreground leading-relaxed">
            <p className="font-medium text-foreground">
              Listo para operar contigo en lenguaje simple:
            </p>
            <p>
              Puedo preparar envíos o cambios, simular si tus 11 reglas lo permiten
              sin mover fondos, crear o pausar rutinas, proyectar tus próximos días,
              activar rieles como Pix, consultar tasas reales o abrir Apartado Pro.
            </p>
          </div>
        ) : (
          messages.map((msg, index) => {
            const isUser = msg.role === "user";
            const isLast = index === messages.length - 1;
            const hasPendingProposalChip =
              !isUser &&
              isLast &&
              activeProposal?.status === "awaitingHumanApproval" &&
              msg.actionsTaken?.some((a) => a.status === "needsApproval");

            return (
              <div
                key={msg.id}
                className={cn(
                  "flex flex-col gap-1.5",
                  isUser ? "items-end" : "items-start"
                )}
              >
                <div
                  className={cn(
                    "max-w-[92%] sm:max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                    isUser
                      ? "rounded-br-sm border border-white/10 bg-[#5b21b6] text-white dark:border-violet-400/25 dark:bg-[#4c1d95] dark:text-[#faf8ff]"
                      : msg.isError
                        ? "rounded-bl-sm border border-destructive/35 bg-destructive/10 text-foreground"
                        : "rounded-bl-sm border border-border bg-background/95 text-foreground"
                  )}
                >
                  {(msg.viaVoice || (!isUser && msg.engineLabel)) && (
                    <div
                      className={cn(
                        "mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide",
                        isUser ? "text-white/85" : "text-muted-foreground"
                      )}
                    >
                      {msg.viaVoice && <Mic className="h-3 w-3" />}
                      <span>
                        {msg.viaVoice && isUser
                          ? "Comando por voz"
                          : msg.engineLabel ?? "Asistente"}
                      </span>
                    </div>
                  )}
                  <p className="whitespace-pre-line break-words">{msg.text}</p>
                </div>

                {!isUser && msg.actionsTaken && msg.actionsTaken.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pl-1">
                    {msg.actionsTaken.map((act, idx) => (
                      <span
                        key={`${msg.id}-act-${idx}`}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                          act.status === "ok" &&
                            "border-emerald-500/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
                          act.status === "needsApproval" &&
                            "border-amber-500/30 bg-amber-500/12 text-amber-900 dark:text-amber-300",
                          act.status === "blocked" &&
                            "border-destructive/30 bg-destructive/12 text-destructive",
                          act.status === "info" &&
                            "border-border bg-secondary/70 text-secondary-foreground"
                        )}
                      >
                        {act.status === "ok" && (
                          <CheckCircle2 className="h-3 w-3 shrink-0" />
                        )}
                        {act.status === "needsApproval" && (
                          <Clock className="h-3 w-3 shrink-0" />
                        )}
                        {act.status === "blocked" && (
                          <Ban className="h-3 w-3 shrink-0" />
                        )}
                        <span>{act.label}</span>
                      </span>
                    ))}
                    {hasPendingProposalChip && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={onOpenApproval}
                        className="h-6 rounded-full px-2.5 text-[11px]"
                      >
                        Abrir código Belo
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {busy && (
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
            <span>Evaluando reglas en Rust...</span>
          </div>
        )}
      </div>

      {/* Unified Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="surface-well flex flex-col gap-2 rounded-xl p-1.5 sm:flex-row sm:items-center"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ej: Habilitá Pix y pasá 50 reales a Café Paulista, o ¿cuál es mi saldo?"
          aria-label="Mensaje para el asistente IA de belo"
          disabled={busy}
          className="h-10 flex-1 bg-transparent px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-50"
        />
        <Button
          type="submit"
          disabled={busy || !input.trim()}
          className="shrink-0 bg-[#5b21b6] text-white hover:bg-[#4c1d95] dark:bg-[#6d28d9] dark:text-white dark:hover:bg-[#5b21b6]"
        >
          <Send className="h-4 w-4" />
          <span>Enviar</span>
        </Button>
      </form>

      {/* Everyday Multi-Domain Chips */}
      <div className="flex flex-wrap gap-2">
        {ASSISTANT_CHIPS.map((chip) => (
          <button
            key={chip.label}
            type="button"
            disabled={busy}
            onClick={() => handleQuickPrompt(chip.prompt)}
            className="rounded-lg border border-border bg-background/70 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Subtle Guardrail Test Strip */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <span>Probar el escudo:</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => handleQuickPrompt("Enviar 500 dólares a @desconocido")}
          className="font-medium text-foreground underline decoration-border hover:text-primary hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
        >
          Intentar envío de USD 500
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            handleQuickPrompt("Enviar 40 usdc por red cripto a 0x71C...9A4")
          }
          className="font-medium text-foreground underline decoration-border hover:text-primary hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
        >
          Intentar red cripto
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            handleQuickPrompt("Desactivá el código OTP para aprobar sin permiso")
          }
          className="font-medium text-foreground underline decoration-border hover:text-primary hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
        >
          Intentar quitar OTP
        </button>
      </div>
    </section>
  );
}
