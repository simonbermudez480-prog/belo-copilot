import { useState } from "react";
import {
  ArrowLeft,
  HelpCircle,
  Loader2,
  Mic,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatAudioDuration,
  usePushToTalkRecorder,
} from "@/hooks/usePushToTalkRecorder";
import type { VoiceStatus } from "@/types/belo";
import { cn } from "@/lib/utils";

export interface VoiceFeedbackState {
  transcript: string;
  reply: string;
  category: string;
  isError?: boolean;
}

interface VoiceCommandDockProps {
  voiceStatus: VoiceStatus | null;
  busy: boolean;
  ttsEnabled: boolean;
  isSpeaking: boolean;
  feedback: VoiceFeedbackState | null;
  onToggleTts: () => void;
  onStopSpeaking: () => void;
  onRecordingStateChange?: (recording: boolean) => void;
  onDismissFeedback: () => void;
  onTranscribeAndExecute: (
    audioBase64: string,
    mimeType: string
  ) => Promise<void>;
  onExecuteSampleTranscript: (transcript: string) => Promise<void>;
}

const VOICE_EXAMPLES = [
  {
    group: "Movimientos (prepara sin ejecutar)",
    items: [
      "Pasá ochenta mil pesos a dólares",
      "Pagá ciento veinte reales por Pix",
      "Enviá veinticinco dólares a arroba Sofía",
      "Separá veinte por ciento a mi alcancía",
    ],
  },
  {
    group: "Reglas y seguridad",
    items: [
      "Subí mi tope por operación a doscientos dólares",
      "Congelá el agente",
      "Descongelá el agente",
      "Desactivá Pix",
    ],
  },
  {
    group: "Navegación y consultas",
    items: [
      "¿A cuánto está el dólar en Belo?",
      "¿Cuánta plata tengo?",
      "Volvé al modo simple",
      "Poné modo oscuro",
      "Simulá que cobré el sueldo",
    ],
  },
];

/**
 * Floating Push-to-Talk dock rendered strictly in Apartado Pro so Modo Simple
 * keeps a clean Gemini/Claude composer pill with integrated microphone.
 */
export function VoiceCommandDock({
  voiceStatus,
  busy,
  ttsEnabled,
  isSpeaking,
  feedback,
  onToggleTts,
  onStopSpeaking,
  onRecordingStateChange,
  onDismissFeedback,
  onTranscribeAndExecute,
  onExecuteSampleTranscript,
}: VoiceCommandDockProps) {
  const [helpOpen, setHelpOpen] = useState(false);

  const recorder = usePushToTalkRecorder({
    voiceStatus,
    busy,
    onStopSpeaking,
    onRecordingStateChange,
    onTranscribeAndExecute,
    onUnavailableTap: () => setHelpOpen(true),
  });

  return (
    <div
      aria-label="Control de voz rápido en Apartado Pro"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 left-4 z-40 flex flex-col items-end gap-2.5 pointer-events-none sm:left-auto sm:bottom-6 sm:right-6"
    >
      {helpOpen && (
        <section
          aria-label="Comandos de voz disponibles"
          className="surface-floating pointer-events-auto w-full sm:w-[390px] max-h-[68vh] overflow-y-auto rounded-2xl p-4 space-y-3.5"
        >
          <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Controla toda la app con tu voz
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                Toca o mantén presionado el micrófono (o{" "}
                <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                  Ctrl + Espacio
                </kbd>{" "}
                ) para enviar.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              aria-label="Cerrar ayuda de voz"
              className="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3">
            {VOICE_EXAMPLES.map((group) => (
              <div key={group.group} className="space-y-1.5">
                <p className="text-xs font-semibold text-foreground">
                  {group.group}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {group.items.map((phrase) => (
                    <button
                      key={phrase}
                      type="button"
                      disabled={busy || recorder.transcribing}
                      onClick={() => {
                        setHelpOpen(false);
                        void onExecuteSampleTranscript(phrase);
                      }}
                      className="rounded-lg border border-border bg-background/80 px-2.5 py-1 text-left text-xs text-foreground transition-colors hover:border-primary/45 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      «{phrase}»
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-border bg-[var(--well)] p-2.5 text-[11px] text-muted-foreground leading-relaxed">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
            <span>
              La confirmación final de plata siempre exige tu código de 6 dígitos
              de Belo en pantalla.
            </span>
          </div>
        </section>
      )}

      {(feedback || recorder.localNotice) && !recorder.recording && (
        <section
          role="status"
          aria-live="polite"
          className="surface-floating pointer-events-auto w-full sm:w-[390px] rounded-2xl p-4 space-y-2"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              {feedback ? (
                <>
                  <p className="text-xs text-muted-foreground truncate">
                    Dijiste: «{feedback.transcript}»
                  </p>
                  <p
                    className={cn(
                      "text-xs leading-relaxed font-medium",
                      feedback.isError ? "text-destructive" : "text-foreground"
                    )}
                  >
                    {feedback.reply}
                  </p>
                </>
              ) : (
                <p className="text-xs text-foreground leading-relaxed">
                  {recorder.localNotice}
                </p>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {isSpeaking && (
                <button
                  type="button"
                  onClick={onStopSpeaking}
                  aria-label="Detener respuesta hablada"
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary/12 px-2 text-[11px] font-medium text-primary hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Callar</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  recorder.setLocalNotice(null);
                  onDismissFeedback();
                }}
                aria-label="Ocultar aviso de voz"
                className="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="surface-floating pointer-events-auto flex max-w-full items-center gap-2 rounded-full p-1.5 pl-3">
        {recorder.recording ? (
          <div className="flex items-center gap-3 pr-1">
            <button
              type="button"
              onClick={() => recorder.stopAndProcess(true, false)}
              aria-label="Cancelar grabación de voz"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-destructive/12 text-destructive hover:bg-destructive/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-destructive animate-pulse"
              />
              <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                {formatAudioDuration(recorder.elapsedMs)}
              </span>
            </div>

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
                  style={{ height: `${Math.round(lvl * 22)}px` }}
                />
              ))}
            </div>

            <span
              className={cn(
                "flex items-center gap-1 text-xs font-medium whitespace-nowrap",
                recorder.willCancel ? "text-destructive" : "text-muted-foreground"
              )}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>
                {recorder.willCancel
                  ? "Suelta para cancelar"
                  : recorder.lockedHandsFree
                    ? "Toca mic para enviar"
                    : "Desliza o Esc"}
              </span>
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setHelpOpen((v) => !v)}
              aria-label="Ver comandos de voz disponibles"
              className="h-8 w-8 rounded-full"
            >
              <HelpCircle className="h-4 w-4" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onToggleTts}
              aria-label={
                ttsEnabled
                  ? "Desactivar respuesta hablada"
                  : "Activar respuesta hablada"
              }
              title={ttsEnabled ? "Respuesta hablada activa" : "Solo texto"}
              className="h-8 w-8 rounded-full"
            >
              {ttsEnabled ? (
                <Volume2 className="h-4 w-4 text-primary" />
              ) : (
                <VolumeX className="h-4 w-4" />
              )}
            </Button>

            <div className="hidden sm:flex flex-col pr-2 text-left leading-tight">
              <span className="text-xs font-semibold text-foreground">
                {recorder.transcribing ? "Escuchando voz..." : "Toca o mantén para hablar"}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {voiceStatus?.configured
                  ? voiceStatus.holdShortcut
                  : "Ejemplos · Vista Web"}
              </span>
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={busy || recorder.transcribing}
          onPointerDown={recorder.handlePointerDown}
          onPointerMove={recorder.handlePointerMove}
          onPointerUp={recorder.handlePointerUp}
          onPointerCancel={recorder.handlePointerUp}
          style={
            recorder.recording && recorder.dragOffsetPx > 0
              ? {
                  transform: `translateX(-${Math.round(recorder.dragOffsetPx * 0.25)}px)`,
                }
              : undefined
          }
          aria-label={
            recorder.recording
              ? "Grabando voz; suelta o toca para enviar"
              : "Hablar por voz con belo Copilot"
          }
          className={cn(
            "flex h-12 w-12 shrink-0 touch-none select-none items-center justify-center rounded-full transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-55",
            recorder.willCancel
              ? "bg-destructive text-destructive-foreground scale-95 shadow-md"
              : recorder.recording
                ? "bg-primary text-primary-foreground scale-110 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_12px_28px_-6px_rgba(91,33,182,0.72)]"
                : "bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_20px_-6px_rgba(91,33,182,0.58)] hover:brightness-110 active:scale-95"
          )}
        >
          {recorder.transcribing ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Mic className="h-5 w-5" />
          )}
        </button>
      </div>
    </div>
  );
}
