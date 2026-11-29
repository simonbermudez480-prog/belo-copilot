import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceStatus } from "@/types/belo";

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

export function formatAudioDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

interface UsePushToTalkOptions {
  voiceStatus: VoiceStatus | null;
  busy: boolean;
  onStopSpeaking: () => void;
  onRecordingStateChange?: (recording: boolean) => void;
  onTranscribeAndExecute: (
    audioBase64: string,
    mimeType: string
  ) => Promise<void>;
  onUnavailableTap?: () => void;
}

/**
 * Shared microphone capture supporting both WhatsApp-style push-to-talk (hold >= 350ms)
 * and Gemini/Claude-style hands-free tap-to-record (quick tap < 350ms, tap again to send).
 */
export function usePushToTalkRecorder({
  voiceStatus,
  busy,
  onStopSpeaking,
  onRecordingStateChange,
  onTranscribeAndExecute,
  onUnavailableTap,
}: UsePushToTalkOptions) {
  const [recording, setRecording] = useState(false);
  const [lockedHandsFree, setLockedHandsFree] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [willCancel, setWillCancel] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [levels, setLevels] = useState<number[]>([0.2, 0.35, 0.5, 0.3, 0.2]);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const holdSourceRef = useRef<"pointer" | "keyboard" | null>(null);
  const lockedRef = useRef(false);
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
    lockedRef.current = false;
    onRecordingStateChange?.(false);
    setRecording(false);
    setLockedHandsFree(false);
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
    (forceCancel = false, allowQuickTapLock = false) => {
      const sourceWasActive = holdSourceRef.current !== null || lockedRef.current;
      const wasLocked = lockedRef.current;

      if (!sourceWasActive && !recorderRef.current) {
        return;
      }

      const shouldCancel = forceCancel || cancelledRef.current;
      const heldDurationMs = Date.now() - startedAtRef.current;

      if (shouldCancel) {
        holdSourceRef.current = null;
        cancelledRef.current = true;
        chunksRef.current = [];
        const rec = recorderRef.current;
        if (rec && rec.state !== "inactive") {
          rec.onstop = () => cleanupHardware();
          rec.stop();
        } else {
          cleanupHardware();
        }
        setLocalNotice("Grabación cancelada.");
        return;
      }

      // Quick tap transitions smoothly into hands-free mode (tap again to finish & send)
      if (allowQuickTapLock && !wasLocked && heldDurationMs < 350) {
        holdSourceRef.current = null;
        lockedRef.current = true;
        setLockedHandsFree(true);
        return;
      }

      holdSourceRef.current = null;

      if (heldDurationMs < 320 && !wasLocked) {
        cancelledRef.current = true;
        chunksRef.current = [];
        const rec = recorderRef.current;
        if (rec && rec.state !== "inactive") {
          rec.onstop = () => cleanupHardware();
          rec.stop();
        } else {
          cleanupHardware();
        }
        setLocalNotice("Habla al menos un instante o mantén presionado.");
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
          setLocalNotice("Audio muy corto. Intenta hablar un segundo completo.");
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
      if (busy || transcribing) {
        return;
      }
      if (lockedRef.current) {
        if (source === "pointer") {
          stopAndProcess(false, false);
        }
        return;
      }
      if (holdSourceRef.current !== null) {
        return;
      }

      if (voiceStatus && !voiceStatus.configured) {
        onUnavailableTap?.();
        setLocalNotice(
          "Vista previa web: escribe o elige un ejemplo; en la app nativa el micrófono graba directo."
        );
        return;
      }

      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      ) {
        setLocalNotice(
          "Este entorno no expone captura de micrófono. Escribe tu pedido o prueba un ejemplo."
        );
        return;
      }

      onStopSpeaking();
      onRecordingStateChange?.(true);
      setLocalNotice(null);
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

        if (
          activeSessionRef.current !== mySession ||
          (holdSourceRef.current === null && !lockedRef.current) ||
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
            // Metering is strictly visual
          }
        }
      } catch {
        holdSourceRef.current = null;
        cleanupHardware();
        setLocalNotice(
          "No pudimos abrir el micrófono. Verifica el permiso de micrófono para belo Copilot."
        );
      }
    },
    [
      busy,
      cleanupHardware,
      onRecordingStateChange,
      onStopSpeaking,
      onUnavailableTap,
      stopAndProcess,
      transcribing,
      voiceStatus,
    ]
  );

  useEffect(() => {
    const onBlurOrHidden = () => {
      if (holdSourceRef.current !== null || recording) {
        stopAndProcess(true, false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Escape" && recording) {
        e.preventDefault();
        stopAndProcess(true, false);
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
        stopAndProcess(false, false);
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
    if (lockedRef.current) {
      stopAndProcess(false, false);
      return;
    }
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
      stopAndProcess(false, true);
    }
  };

  return {
    recording,
    lockedHandsFree,
    transcribing,
    elapsedMs,
    willCancel,
    dragOffsetPx,
    levels,
    localNotice,
    setLocalNotice,
    stopAndProcess,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
  };
}
