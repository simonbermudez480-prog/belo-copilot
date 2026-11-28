import { useCallback, useEffect, useRef, useState } from "react";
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
      "Abrí el apartado pro",
      "Poné modo oscuro",
      "Simulá que cobré el sueldo",
    ],
  },
];

const SUPPORTED_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
];

function pickBestAudioMime(): string {
  if (typeof MediaRecorder === "undefined") {
    return "audio/webm";
  }
  for (const mime of SUPPORTED_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "audio/webm";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      if (commaIdx === -1) {
        reject(new Error("No pudimos codificar el audio grabado."));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () =>
      reject(new Error("Error leyendo la grabación de audio."));
    reader.readAsDataURL(blob);
  });
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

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
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [willCancel, setWillCancel] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [levels, setLevels] = useState<number[]>([0.2, 0.35, 0.5, 0.3, 0.2]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const holdSourceRef = useRef<"pointer" | "keyboard" | null>(null);
  const activeSessionRef = useRef(0);
  const cancelledRef = useRef(false);
  const startXRef = useRef(0);
  const startedAtRef = useRef(0);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);
  const meterRef = useRef<number | null>(null);

  const cleanupHardware = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (meterRef.current !== null) {
      window.clearInterval(meterRef.current);
      meterRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    onRecordingStateChange?.(false);
    setRecording(false);
    setWillCancel(false);
    setDragOffsetPx(0);
    setElapsedMs(0);
  }, [onRecordingStateChange]);

  useEffect(() => {
    return () => {
      cleanupHardware();
    };
  }, [cleanupHardware]);

  const stopAndProcess = useCallback(
    (forceCancel = false) => {
      const sourceWasActive = holdSourceRef.current !== null;
      holdSourceRef.current = null;

      if (!sourceWasActive && !recorderRef.current) {
        return;
      }

      const shouldCancel = forceCancel || cancelledRef.current;
      const heldDurationMs = Date.now() - startedAtRef.current;

      if (shouldCancel) {
        cancelledRef.current = true;
        chunksRef.current = [];
        const rec = recorderRef.current;
        if (rec && rec.state !== "inactive") {
          rec.onstop = () => {
            cleanupHardware();
          };
          rec.stop();
        } else {
          cleanupHardware();
        }
        setLocalNotice("Audio cancelado.");
        return;
      }

      if (heldDurationMs < 350) {
        cancelledRef.current = true;
        chunksRef.current = [];
        const rec = recorderRef.current;
        if (rec && rec.state !== "inactive") {
          rec.onstop = () => {
            cleanupHardware();
          };
          rec.stop();
        } else {
          cleanupHardware();
        }
        setLocalNotice(
          "Mantén presionado el micrófono (como en WhatsApp) o mantén Ctrl + Espacio."
        );
        return;
      }

      const rec = recorderRef.current;
      if (!rec || rec.state === "inactive") {
        cleanupHardware();
        return;
      }

      const capturedMime = rec.mimeType || "audio/webm";
      rec.onstop = () => {
        const recordedParts = chunksRef.current;
        chunksRef.current = [];
        cleanupHardware();

        if (recordedParts.length === 0) {
          setLocalNotice("No se capturó audio. Intenta hablar más cerca.");
          return;
        }

        const blob = new Blob(recordedParts, { type: capturedMime });
        if (blob.size < 256) {
          setLocalNotice("Grabación demasiado corta. Mantén presionado al hablar.");
          return;
        }

        void (async () => {
          setTranscribing(true);
          try {
            const b64 = await blobToBase64(blob);
            await onTranscribeAndExecute(b64, capturedMime);
          } catch (err) {
            setLocalNotice(
              err instanceof Error
                ? err.message
                : "No pudimos procesar tu comando de voz."
            );
          } finally {
            setTranscribing(false);
          }
        })();
      };
      rec.stop();
    },
    [cleanupHardware, onTranscribeAndExecute]
  );

  const startRecording = useCallback(
    async (source: "pointer" | "keyboard", clientX: number) => {
      if (busy || transcribing || holdSourceRef.current !== null) {
        return;
      }

      if (voiceStatus && !voiceStatus.configured) {
        setHelpOpen(true);
        setLocalNotice(
          "Vista previa web sin micrófono BuildSol directo: usa los ejemplos de abajo o abre la app de escritorio Windows (Tauri) para hablar por voz."
        );
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setLocalNotice(
          "Este entorno no expone captura de micrófono. Escribe tu pedido en el copiloto o prueba un ejemplo."
        );
        return;
      }

      onStopSpeaking();
      onRecordingStateChange?.(true);
      setLocalNotice(null);
      setHelpOpen(false);
      cancelledRef.current = false;
      holdSourceRef.current = source;
      startXRef.current = clientX;
      startedAtRef.current = Date.now();
      const mySession = ++activeSessionRef.current;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        // Guard against very quick release before getUserMedia resolved
        if (
          activeSessionRef.current !== mySession ||
          holdSourceRef.current === null ||
          cancelledRef.current
        ) {
          stream.getTracks().forEach((t) => t.stop());
          onRecordingStateChange?.(false);
          return;
        }

        streamRef.current = stream;
        chunksRef.current = [];
        const mime = pickBestAudioMime();
        const recorder = new MediaRecorder(stream, { mimeType: mime });
        recorder.ondataavailable = (evt) => {
          if (evt.data.size > 0) {
            chunksRef.current.push(evt.data);
          }
        };
        recorder.onerror = () => {
          cleanupHardware();
          holdSourceRef.current = null;
          setLocalNotice("Error al grabar audio desde el micrófono.");
        };

        recorderRef.current = recorder;
        recorder.start();
        startedAtRef.current = Date.now();
        setRecording(true);
        setElapsedMs(0);

        timerRef.current = window.setInterval(() => {
          setElapsedMs(Date.now() - startedAtRef.current);
        }, 120);

        if (typeof AudioContext !== "undefined") {
          try {
            const ctx = new AudioContext();
            const srcNode = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 64;
            srcNode.connect(analyser);
            audioCtxRef.current = ctx;
            const bins = new Uint8Array(analyser.frequencyBinCount);
            meterRef.current = window.setInterval(() => {
              analyser.getByteFrequencyData(bins);
              const nextLevels = [1, 3, 5, 7, 9].map((idx) => {
                const raw = bins[idx] ?? 24;
                return Math.max(0.18, Math.min(1, raw / 180));
              });
              setLevels(nextLevels);
            }, 75);
          } catch {
            // Metering is strictly visual; recording works without it
          }
        }
      } catch {
        holdSourceRef.current = null;
        cleanupHardware();
        setLocalNotice(
          "No pudimos abrir el micrófono. Verifica el permiso de micrófono para belo Copilot en los ajustes del dispositivo."
        );
      }
    },
    [
      busy,
      cleanupHardware,
      onRecordingStateChange,
      onStopSpeaking,
      transcribing,
      voiceStatus,
    ]
  );

  useEffect(() => {
    const onBlurOrHidden = () => {
      if (holdSourceRef.current !== null || recording) {
        stopAndProcess(true);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Escape" && recording) {
        e.preventDefault();
        stopAndProcess(true);
        return;
      }
      if (e.ctrlKey && e.code === "Space" && !e.repeat) {
        e.preventDefault();
        void startRecording("keyboard", 0);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (
        holdSourceRef.current === "keyboard" &&
        (e.code === "Space" || e.key === "Control")
      ) {
        e.preventDefault();
        stopAndProcess(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlurOrHidden);
    document.addEventListener("visibilitychange", onBlurOrHidden);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlurOrHidden);
      document.removeEventListener("visibilitychange", onBlurOrHidden);
    };
  }, [recording, startRecording, stopAndProcess]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    void startRecording("pointer", e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!recording || holdSourceRef.current !== "pointer") return;
    const dx = Math.max(0, startXRef.current - e.clientX);
    setDragOffsetPx(Math.min(96, dx));
    const cancelZone = dx >= 80;
    cancelledRef.current = cancelZone;
    setWillCancel(cancelZone);
  };

  const handlePointerUp = () => {
    if (holdSourceRef.current === "pointer") {
      stopAndProcess(false);
    }
  };

  return (
    <div
      aria-label="Control de voz estilo WhatsApp"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 left-4 z-40 flex flex-col items-end gap-2.5 pointer-events-none sm:left-auto sm:bottom-6 sm:right-6"
    >
      {/* Voice Help & Interactive Samples Drawer */}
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
                Mantén presionado el micrófono (o{" "}
                <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                  Ctrl + Espacio
                </kbd>{" "}
                ) y suelta para enviar.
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
                      disabled={busy || transcribing}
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

      {/* Voice Reply & Notice Card */}
      {(feedback || localNotice) && !recording && (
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
                  {localNotice}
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
                  setLocalNotice(null);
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

      {/* WhatsApp-Style Push-to-Talk Capsule */}
      <div className="surface-floating pointer-events-auto flex max-w-full items-center gap-2 rounded-full p-1.5 pl-3">
        {recording ? (
          <div className="flex items-center gap-3 pr-1">
            <button
              type="button"
              onClick={() => stopAndProcess(true)}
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
                {formatDuration(elapsedMs)}
              </span>
            </div>

            {/* Live Waveform */}
            <div
              aria-hidden="true"
              className="hidden sm:flex h-6 items-center gap-0.5 px-1"
            >
              {levels.map((lvl, idx) => (
                <span
                  key={idx}
                  className={cn(
                    "w-1 rounded-full transition-all duration-75",
                    willCancel ? "bg-destructive" : "bg-primary"
                  )}
                  style={{ height: `${Math.round(lvl * 22)}px` }}
                />
              ))}
            </div>

            <span
              className={cn(
                "flex items-center gap-1 text-xs font-medium whitespace-nowrap",
                willCancel ? "text-destructive" : "text-muted-foreground"
              )}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>
                {willCancel ? "Suelta para cancelar" : "Desliza o Esc"}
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
                  ? "Desactivar respuesta hablada de BuildSol"
                  : "Activar respuesta hablada de BuildSol"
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
                {transcribing ? "Escuchando voz..." : "Mantén para hablar"}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {voiceStatus?.configured
                  ? `BuildSol · ${voiceStatus.holdShortcut}`
                  : "Ejemplos de voz · Modo Web"}
              </span>
            </div>
          </div>
        )}

        {/* Primary WhatsApp Tactile Push-to-Talk Mic Button */}
        <button
          type="button"
          disabled={busy || transcribing}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={
            recording && dragOffsetPx > 0
              ? { transform: `translateX(-${Math.round(dragOffsetPx * 0.25)}px)` }
              : undefined
          }
          aria-label={
            recording
              ? "Grabando comando de voz; suelta para enviar o desliza a la izquierda para cancelar"
              : "Mantén presionado para hablar por voz con belo Copilot"
          }
          className={cn(
            "flex h-12 w-12 shrink-0 touch-none select-none items-center justify-center rounded-full transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-55",
            willCancel
              ? "bg-destructive text-destructive-foreground scale-95 shadow-md"
              : recording
                ? "bg-primary text-primary-foreground scale-110 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_12px_28px_-6px_rgba(91,33,182,0.72)]"
                : "bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_20px_-6px_rgba(91,33,182,0.58)] hover:brightness-110 active:scale-95"
          )}
        >
          {transcribing ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Mic className="h-5 w-5" />
          )}
        </button>
      </div>
    </div>
  );
}
