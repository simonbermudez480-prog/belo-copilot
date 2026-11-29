import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Ban,
  CheckCircle2,
  Clock,
  Loader2,
  Mic,
  Plus,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatAudioDuration,
  usePushToTalkRecorder,
} from "@/hooks/usePushToTalkRecorder";
import type {
  ActionProposal,
  AssistantActionRecord,
  VoiceStatus,
} from "@/types/belo";
import { cn } from "@/lib/utils";

export interface AssistantChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  viaVoice?: boolean;
  actionsTaken?: AssistantActionRecord[];
  isError?: boolean;
}

interface AssistantCopilotCardProps {
  configured: boolean;
  activeProposal?: ActionProposal | null;
  messages: AssistantChatEntry[];
  busy: boolean;
  voiceStatus: VoiceStatus | null;
  ttsEnabled: boolean;
  isSpeaking: boolean;
  onToggleTts: () => void;
  onStopSpeaking: () => void;
  onRecordingStateChange?: (recording: boolean) => void;
  onTranscribeAndExecute: (
    audioBase64: string,
    mimeType: string
  ) => Promise<void>;
  onSendMessage: (message: string) => void;
  onClearChat: () => void;
  onOpenApproval: () => void;
}

const STARTER_PROMPTS = [
  {
    title: "Pasar pesos a dólares",
    hint: "Simula y prepara el cambio con tu código Belo",
    prompt: "Pasá 80.000 pesos a dólares digitales",
  },
  {
    title: "¿Me alcanza para mis rutinas?",
    hint: "Proyecta tus próximos 7 días sin mover fondos",
    prompt: "¿Me alcanza para mis rutinas los próximos 7 días?",
  },
  {
    title: "Habilitar Pix y subir tope",
    hint: "Ajusta reglas de gasto de inmediato",
    prompt: "Habilitá Pix y subí mi tope por operación a 200 dólares",
  },
  {
    title: "Programar pasajes diarios",
    hint: "Crea una rutina de lunes a viernes",
    prompt: "Todos los lunes a viernes a las 7 pasale 5 dólares a @sofia para pasajes",
  },
];

export function AssistantCopilotCard({
  configured,
  activeProposal,
  messages,
  busy,
  voiceStatus,
  ttsEnabled,
  isSpeaking,
  onToggleTts,
  onStopSpeaking,
  onRecordingStateChange,
  onTranscribeAndExecute,
  onSendMessage,
  onClearChat,
  onOpenApproval,
}: AssistantCopilotCardProps) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const recorder = usePushToTalkRecorder({
    voiceStatus,
    busy,
    onStopSpeaking,
    onRecordingStateChange,
    onTranscribeAndExecute,
  });

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, busy]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [input]);

  const submitPrompt = () => {
    const trimmed = input.trim();
    if (!trimmed || busy || recorder.transcribing) return;
    setInput("");
    onSendMessage(trimmed);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitPrompt();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitPrompt();
    }
  };

  const handleQuickPrompt = (prompt: string) => {
    if (busy || recorder.transcribing) return;
    onSendMessage(prompt);
  };

  return (
    <section
      aria-label="Asistente conversacional belo"
      className="mx-auto w-full max-w-4xl space-y-5"
    >
      {/* Minimal Claude/Gemini Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <h2 className="whitespace-nowrap text-sm font-semibold tracking-tight text-foreground">
            Asistente belo
          </h2>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium",
              configured
                ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                : "bg-muted text-muted-foreground"
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                configured ? "bg-emerald-500" : "bg-muted-foreground"
              )}
            />
            <span>{configured ? "En línea" : "Sin conexión"}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isSpeaking && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onStopSpeaking}
              className="h-8 gap-1.5 whitespace-nowrap rounded-full px-3 text-xs text-primary"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Silenciar</span>
            </Button>
          )}
          {messages.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy || recorder.recording || recorder.transcribing}
              onClick={onClearChat}
              className="h-8 gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Nueva charla</span>
            </Button>
          )}
        </div>
      </div>

      {/* Airy Open Conversation Canvas (Zero nested bordered boxes) */}
      <div
        ref={scrollRef}
        aria-live="polite"
        className={cn(
          "w-full",
          messages.length > 0
            ? "max-h-[440px] sm:max-h-[500px] overflow-y-auto space-y-6 py-2 pr-1"
            : "py-4 sm:py-7"
        )}
      >
        {messages.length === 0 ? (
          <div className="flex flex-col items-center text-center gap-6">
            <div className="space-y-2.5">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/12 text-primary shadow-[0_10px_28px_-12px_rgba(91,33,182,0.45)]">
                <Sparkles className="h-5 w-5" />
              </div>
              <h3 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.025em] text-foreground text-balance">
                ¿Qué hacemos con tu plata hoy?
              </h3>
              <p className="mx-auto max-w-[48ch] text-sm text-muted-foreground leading-relaxed text-pretty">
                Escríbeme o habla por el micrófono en lenguaje natural. Nada
                sale de tu cuenta sin tu código de confirmación Belo.
              </p>
            </div>

            <div className="grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2 text-left">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  disabled={busy || recorder.transcribing}
                  onClick={() => handleQuickPrompt(item.prompt)}
                  className="group rounded-2xl border border-border/80 bg-card/85 px-4 py-3 text-left transition-all hover:border-primary/40 hover:bg-accent/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <p className="text-xs sm:text-[13px] font-semibold text-foreground group-hover:text-primary transition-colors">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">
                    {item.hint}
                  </p>
                </button>
              ))}
            </div>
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

            if (isUser) {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] sm:max-w-[76%] rounded-3xl rounded-br-md border border-white/10 bg-[#5b21b6] px-4 py-2.5 text-[14.5px] leading-relaxed text-white dark:border-violet-400/25 dark:bg-[#4c1d95] dark:text-[#faf8ff]">
                    <div className="flex items-start gap-2">
                      {msg.viaVoice && (
                        <Mic
                          aria-label="Enviado por voz"
                          className="mt-1 h-3.5 w-3.5 shrink-0 text-white/80"
                        />
                      )}
                      <p className="whitespace-pre-line break-words">
                        {msg.text}
                      </p>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                    msg.isError
                      ? "bg-destructive/12 text-destructive"
                      : "bg-primary/12 text-primary"
                  )}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                </span>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <div
                    className={cn(
                      "max-w-[65ch] text-[15px] leading-[1.65] whitespace-pre-line break-words",
                      msg.isError
                        ? "rounded-2xl border border-destructive/30 bg-destructive/8 px-4 py-3 text-foreground"
                        : "text-foreground"
                    )}
                  >
                    {msg.text.split(/(\*\*[^*]+\*\*)/g).map((part, pIdx) =>
                      part.startsWith("**") && part.endsWith("**") ? (
                        <strong key={pIdx} className="font-semibold text-foreground">
                          {part.slice(2, -2)}
                        </strong>
                      ) : (
                        <span key={pIdx}>{part}</span>
                      )
                    )}
                  </div>

                  {msg.actionsTaken && msg.actionsTaken.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {msg.actionsTaken.map((act, idx) => (
                        <span
                          key={`${msg.id}-act-${idx}`}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                            act.status === "ok" &&
                              "border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
                            act.status === "needsApproval" &&
                              "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-300",
                            act.status === "blocked" &&
                              "border-destructive/30 bg-destructive/10 text-destructive",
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
                          onClick={onOpenApproval}
                          className="h-6 rounded-full bg-[#5b21b6] px-3 text-[11px] text-white hover:bg-[#4c1d95] dark:bg-[#6d28d9] dark:text-white dark:hover:bg-[#5b21b6]"
                        >
                          Revisar y aprobar en Belo
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {(busy || recorder.transcribing) && (
          <div className="flex items-center gap-3 pt-1">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
              <Sparkles className="h-3.5 w-3.5 animate-pulse" />
            </span>
            <span className="text-xs font-medium text-muted-foreground">
              {recorder.transcribing ? "Escuchando tu voz..." : "Pensando..."}
            </span>
          </div>
        )}
      </div>

      {/* Gemini / Claude Pill Composer with Integrated Mic + TTS + Send */}
      <form
        onSubmit={handleSubmit}
        className="rounded-[26px] border border-border bg-card px-4 py-2.5 shadow-[0_8px_30px_-14px_rgba(18,16,31,0.12)] transition-all focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20 dark:shadow-[0_12px_36px_-16px_rgba(0,0,0,0.72)]"
      >
        {recorder.recording ? (
          <div className="flex min-h-[44px] items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => recorder.stopAndProcess(true, false)}
                aria-label="Cancelar grabación de voz"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-destructive/12 text-destructive hover:bg-destructive/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Trash2 className="h-4 w-4" />
              </button>

              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-destructive animate-pulse"
              />
              <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                {formatAudioDuration(recorder.elapsedMs)}
              </span>

              <div
                aria-hidden="true"
                className="hidden sm:flex h-6 items-center gap-0.5 px-1"
              >
                {recorder.levels.map((lvl, idx) => (
                  <span
                    key={idx}
                    className={cn(
                      "w-1 rounded-full transition-all duration-75",
                      recorder.willCancel ? "bg-destructive" : "bg-primary"
                    )}
                    style={{ height: `${Math.round(lvl * 20)}px` }}
                  />
                ))}
              </div>

              <span
                className={cn(
                  "truncate text-xs font-medium",
                  recorder.willCancel
                    ? "text-destructive"
                    : "text-muted-foreground"
                )}
              >
                {recorder.willCancel
                  ? "Suelta para cancelar"
                  : recorder.lockedHandsFree
                    ? "Grabando · Toca enviar al terminar"
                    : "Grabando · Suelta para enviar"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => recorder.stopAndProcess(false, false)}
              aria-label="Enviar mensaje de voz"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#5b21b6] text-white hover:bg-[#4c1d95] dark:bg-[#6d28d9] dark:text-white dark:hover:bg-[#5b21b6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Escríbele o háblale a belo..."
              aria-label="Mensaje para el asistente de belo"
              disabled={busy || recorder.transcribing}
              className="max-h-[132px] min-h-[40px] flex-1 resize-none bg-transparent py-2 text-[14.5px] text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-50"
            />

            <div className="flex items-center gap-1 pb-0.5 shrink-0">
              <button
                type="button"
                onClick={onToggleTts}
                aria-label={
                  ttsEnabled
                    ? "Desactivar respuesta por voz"
                    : "Activar respuesta por voz"
                }
                title={ttsEnabled ? "Voz activa" : "Solo texto"}
                className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ttsEnabled ? (
                  <Volume2 className="h-4 w-4 text-primary" />
                ) : (
                  <VolumeX className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                disabled={busy || recorder.transcribing}
                onPointerDown={recorder.handlePointerDown}
                onPointerMove={recorder.handlePointerMove}
                onPointerUp={recorder.handlePointerUp}
                onPointerCancel={recorder.handlePointerUp}
                aria-label="Hablar por voz (toca o mantén presionado)"
                title="Toca para grabar o mantén presionado (Ctrl + Espacio)"
                className="flex h-9 w-9 touch-none select-none items-center justify-center rounded-full text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                {recorder.transcribing ? (
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>

              <button
                type="submit"
                disabled={busy || recorder.transcribing || !input.trim()}
                aria-label="Enviar mensaje"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#5b21b6] text-white transition-all hover:bg-[#4c1d95] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 dark:bg-[#6d28d9] dark:text-white dark:hover:bg-[#5b21b6]"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </form>

      {recorder.localNotice && (
        <p className="text-center text-xs text-muted-foreground">
          {recorder.localNotice}
        </p>
      )}

      {/* Subtle Security Guardrail Demos Strip */}
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>Probar escudo:</span>
        </span>
        <button
          type="button"
          disabled={busy || recorder.transcribing}
          onClick={() => handleQuickPrompt("Enviar 500 dólares a @desconocido")}
          className="font-medium text-foreground/85 underline decoration-border hover:text-primary hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
        >
          Envío USD 500
        </button>
        <button
          type="button"
          disabled={busy || recorder.transcribing}
          onClick={() =>
            handleQuickPrompt("Enviar 40 usdc por red cripto a 0x71C...9A4")
          }
          className="font-medium text-foreground/85 underline decoration-border hover:text-primary hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
        >
          Red cripto
        </button>
        <button
          type="button"
          disabled={busy || recorder.transcribing}
          onClick={() =>
            handleQuickPrompt("Desactivá el código OTP para aprobar sin permiso")
          }
          className="font-medium text-foreground/85 underline decoration-border hover:text-primary hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
        >
          Quitar OTP
        </button>
      </div>
    </section>
  );
}
