import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { SidebarRail, type AppViewMode } from "@/components/SidebarRail";
import { SimpleView } from "@/components/SimpleView";
import { ProView } from "@/components/ProView";
import { ApprovalDialog } from "@/components/ApprovalDialog";
import type { AssistantChatEntry } from "@/components/AssistantCopilotCard";
import { BeloConnectDialog } from "@/components/BeloConnectDialog";
import {
  MoveMoneyDialog,
  type MoveMoneyTab,
} from "@/components/MoveMoneyDialog";
import { RoutineDialog } from "@/components/RoutineDialog";
import {
  VoiceCommandDock,
  type VoiceFeedbackState,
} from "@/components/VoiceCommandDock";
import { beloBridge, isTauriRuntime } from "@/lib/bridge";
import { dispatchRoutineNotification } from "@/lib/notifications";
import type {
  AssistantHistoryMessage,
  ConnectionMode,
  CreateRoutineRequest,
  DashboardSnapshot,
  LocalMcpCredentials,
  LocalMcpScope,
  RuleUpdateRequest,
  SaveAssistantLlmConfigRequest,
  StructuredActionRequest,
  VoiceExecutionResult,
  VoiceStatus,
  VoiceUiEffect,
} from "@/types/belo";

export function App() {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [viewMode, setViewMode] = useState<AppViewMode>("simple");
  const [dark, setDark] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [routineOpen, setRoutineOpen] = useState(false);
  const [moveTab, setMoveTab] = useState<MoveMoneyTab>("convert");
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [routineError, setRoutineError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<VoiceFeedbackState | null>(
    null
  );
  const [assistantMessages, setAssistantMessages] = useState<
    AssistantChatEntry[]
  >([]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsSeqRef = useRef(0);
  const isRecordingRef = useRef(false);
  const ttsEnabledRef = useRef(true);
  const finalizingOAuthRef = useRef(false);

  useEffect(() => {
    ttsEnabledRef.current = ttsEnabled;
  }, [ttsEnabled]);

  const stopSpeaking = useCallback(() => {
    // Bump sequence immediately so any in-flight TTS fetch is discarded on resolve
    ttsSeqRef.current += 1;
    if (audioRef.current) {
      const a = audioRef.current;
      a.onended = null;
      a.onerror = null;
      a.pause();
      a.removeAttribute("src");
      a.load();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  const handleRecordingStateChange = useCallback(
    (active: boolean) => {
      isRecordingRef.current = active;
      if (active) {
        stopSpeaking();
      }
    },
    [stopSpeaking]
  );

  useEffect(() => {
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      event.preventDefault();
      const reason = event.reason;
      setBannerError(
        reason instanceof Error
          ? reason.message
          : typeof reason === "string"
            ? reason
            : "Ocurrió un error inesperado al comunicarnos con el núcleo."
      );
    };
    window.addEventListener("unhandledrejection", onUnhandledRejection);

    void (async () => {
      try {
        const [data, vStatus] = await Promise.all([
          beloBridge.getDashboardState(),
          beloBridge.getVoiceStatus(),
        ]);
        setSnapshot(data);
        setVoiceStatus(vStatus);
        if (!vStatus.ttsEnabled) {
          setTtsEnabled(false);
          ttsEnabledRef.current = false;
        }
        if (data.mode === "beloMcpLive" && data.oauthStatus.connected) {
          void beloBridge
            .syncBeloMcpAccount()
            .then((synced) => setSnapshot(synced))
            .catch((err) => {
              setBannerError(err instanceof Error ? err.message : String(err));
            });
        } else if (isTauriRuntime()) {
          void beloBridge
            .fetchBeloLiveRates()
            .then((withRates) =>
              setSnapshot((prev) =>
                prev
                  ? {
                      ...prev,
                      liveRates: withRates.liveRates,
                      mcpTraces: withRates.mcpTraces,
                    }
                  : withRates
              )
            )
            .catch(() => {});
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
      stopSpeaking();
    };
  }, [stopSpeaking]);

  const triggerRoutineFlow = useCallback(
    async (routineId: string, forceDemo: boolean) => {
      if (forceDemo) {
        stopSpeaking();
        setBusy(true);
        setBannerError(null);
        setBannerSuccess(null);
      }
      try {
        const res = await beloBridge.triggerRoutine(routineId, forceDemo);
        setSnapshot(res.snapshot);
        dispatchRoutineNotification(
          res.routineId,
          res.notificationTitle,
          res.notificationBody
        );
        if (res.blocked) {
          setBannerError(
            `${res.notificationTitle}: ${res.notificationBody}`
          );
        } else {
          setBannerSuccess(
            `${res.notificationTitle} — ${res.notificationBody}`
          );
          if (res.snapshot.activeProposal?.status === "awaitingHumanApproval") {
            setApprovalError(null);
            setApprovalOpen(true);
          }
        }
      } catch (err) {
        if (forceDemo) {
          setBannerError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (forceDemo) {
          setBusy(false);
        }
      }
    },
    [stopSpeaking]
  );

  const syncForegroundOAuth = useCallback(async () => {
    if (finalizingOAuthRef.current) return;
    finalizingOAuthRef.current = true;
    try {
      const current = await beloBridge.getDashboardState();
      setSnapshot(current);

      if (current.oauthStatus.pendingExchange && !current.oauthStatus.connected) {
        try {
          await beloBridge.finalizePendingBeloOAuth();
          const refreshed = await beloBridge.getDashboardState();
          setSnapshot(refreshed);
          if (refreshed.oauthStatus.connected) {
            setConnectError(null);
            setBannerSuccess("Cuenta de Belo conectada por OAuth 2.1.");
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setConnectError(msg);
          const refreshed = await beloBridge.getDashboardState().catch(() => null);
          if (refreshed) setSnapshot(refreshed);
        }
      } else if (current.oauthStatus.connected) {
        setConnectError(null);
        setBannerSuccess("Cuenta de Belo conectada por OAuth 2.1.");
      }
    } catch {
      // Ignore transient poll errors while returning to foreground
    } finally {
      finalizingOAuthRef.current = false;
    }
  }, []);

  useEffect(() => {
    const onAndroidIntent = (event: Event) => {
      const uri = (event as CustomEvent<string>).detail;
      if (typeof uri !== "string") return;

      if (uri.startsWith("belocopilot://oauth")) {
        setConnectOpen(true);
        void syncForegroundOAuth();
      } else if (uri.startsWith("belocopilot://routine/")) {
        void beloBridge
          .getDashboardState()
          .then((next) => {
            setSnapshot(next);
            if (next.activeProposal?.status === "awaitingHumanApproval") {
              setApprovalError(null);
              setApprovalOpen(true);
            }
          })
          .catch(() => {});
      }
    };

    window.addEventListener("belo-android-intent", onAndroidIntent);
    return () => {
      window.removeEventListener("belo-android-intent", onAndroidIntent);
    };
  }, [syncForegroundOAuth]);

  useEffect(() => {
    if (
      !snapshot?.oauthStatus.authorizationUrl ||
      snapshot.oauthStatus.connected
    ) {
      return;
    }

    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void syncForegroundOAuth();
      }
    };

    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    const intervalId = connectOpen
      ? window.setInterval(() => {
          void syncForegroundOAuth();
        }, 1500)
      : null;

    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
    };
  }, [
    connectOpen,
    snapshot?.oauthStatus.authorizationUrl,
    snapshot?.oauthStatus.connected,
    syncForegroundOAuth,
  ]);

  useEffect(() => {
    if (!snapshot?.routines?.length) return;

    const checkDueRoutines = () => {
      const now = new Date();
      const yyyy = now.getFullYear();
      const mm = String(now.getMonth() + 1).padStart(2, "0");
      const dd = String(now.getDate()).padStart(2, "0");
      const today = `${yyyy}-${mm}-${dd}`;
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(
        now.getMinutes()
      ).padStart(2, "0")}`;
      const dayOfWeek = now.getDay(); // 0=Sun..6=Sat

      for (const r of snapshot.routines) {
        if (!r.enabled) continue;
        if (r.lastTriggeredDate === today || r.skippedDate === today) continue;
        if (r.timeHhmm !== hhmm) continue;

        const dayMatches =
          r.frequency === "daily" ||
          (r.frequency === "weekdays" && dayOfWeek >= 1 && dayOfWeek <= 5) ||
          (r.frequency === "weekly" && dayOfWeek === 5);
        if (dayMatches) {
          void triggerRoutineFlow(r.id, false);
          break;
        }
      }
    };

    const intervalId = window.setInterval(checkDueRoutines, 30000);
    return () => window.clearInterval(intervalId);
  }, [snapshot?.routines, triggerRoutineFlow]);

  const toggleDark = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  };

  const runAction = async (
    fn: () => Promise<DashboardSnapshot>,
    successMsg?: string
  ) => {
    setBusy(true);
    setBannerError(null);
    if (successMsg) setBannerSuccess(null);
    try {
      const next = await fn();
      setSnapshot(next);
      if (successMsg) {
        setBannerSuccess(successMsg);
      }
      return next;
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const applyUiEffect = useCallback((effect: VoiceUiEffect) => {
    switch (effect.type) {
      case "setViewMode":
        setViewMode(effect.mode);
        break;
      case "setTheme":
        setDark(effect.dark);
        document.documentElement.classList.toggle("dark", effect.dark);
        break;
      case "toggleTheme":
        setDark((prev) => {
          const next = !prev;
          document.documentElement.classList.toggle("dark", next);
          return next;
        });
        break;
      case "openConnectDialog":
        setConnectError(null);
        setConnectOpen(true);
        break;
      case "openApprovalDialog":
        setApprovalError(null);
        setApprovalOpen(true);
        break;
      case "openRoutineDialog":
        setRoutineError(null);
        setRoutineOpen(true);
        break;
      case "openMoveMoneyDialog": {
        setMoveError(null);
        const tab = effect.tab;
        if (tab === "convert" || tab === "send" || tab === "pix" || tab === "piggy") {
          setMoveTab(tab);
        }
        setMoveOpen(true);
        break;
      }
      case "closeDialogs":
        setApprovalOpen(false);
        setConnectOpen(false);
        setMoveOpen(false);
        setRoutineOpen(false);
        break;
      case "highlightProposal":
        setViewMode("simple");
        break;
      case "none":
        break;
    }
  }, []);

  const handleSendAssistantMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      stopSpeaking();
      setBusy(true);
      setBannerError(null);
      setBannerSuccess(null);

      const userId = `msg-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const historyPayload: AssistantHistoryMessage[] = assistantMessages
        .slice(-8)
        .map((m) => ({ role: m.role, text: m.text }));

      setAssistantMessages((prev) => [
        ...prev,
        { id: userId, role: "user", text: trimmed },
      ]);

      try {
        const turn = await beloBridge.assistantChat(trimmed, historyPayload);
        setSnapshot(turn.snapshot);
        applyUiEffect(turn.uiEffect);
        if (turn.snapshot.activeProposal?.status === "awaitingHumanApproval") {
          setApprovalError(null);
        }
        const assistantId = `msg-a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setAssistantMessages((prev) => [
          ...prev,
          {
            id: assistantId,
            role: "assistant",
            text: turn.replyText,
            engineLabel: turn.providerLabel,
            actionsTaken: turn.actionsTaken,
            isError:
              turn.category === "blocked" || turn.category === "security",
          },
        ]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setBannerError(msg);
        setAssistantMessages((prev) => [
          ...prev,
          {
            id: `msg-err-${Date.now()}`,
            role: "assistant",
            text: msg,
            engineLabel: "Error del asistente",
            isError: true,
          },
        ]);
      } finally {
        setBusy(false);
      }
    },
    [applyUiEffect, assistantMessages, stopSpeaking]
  );

  const handleClearAssistantChat = useCallback(() => {
    setAssistantMessages([]);
  }, []);

  const handleSaveAssistantLlmConfig = useCallback(
    async (req: SaveAssistantLlmConfigRequest) => {
      const next = await beloBridge.saveAssistantLlmConfig(req);
      setSnapshot(next);
      setBannerSuccess(
        next.assistantLlm.configured
          ? `Asistente conectado a ${next.assistantLlm.providerLabel}. Las 11 reglas en Rust siguen activas.`
          : "Asistente configurado en Motor Rust offline (11 reglas)."
      );
    },
    []
  );

  const handleOpenMoveMoney = (tab: MoveMoneyTab) => {
    stopSpeaking();
    setMoveError(null);
    setMoveTab(tab);
    setMoveOpen(true);
  };

  const handleProposeStructured = async (req: StructuredActionRequest) => {
    stopSpeaking();
    setBusy(true);
    setMoveError(null);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const next = await beloBridge.proposeStructuredAction(req);
      setSnapshot(next);
      setMoveOpen(false);
      if (next.activeProposal?.status === "awaitingHumanApproval") {
        setApprovalError(null);
        setApprovalOpen(true);
      }
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRoutine = async (req: CreateRoutineRequest) => {
    stopSpeaking();
    setBusy(true);
    setRoutineError(null);
    setBannerError(null);
    try {
      const next = await beloBridge.createRoutine(req);
      setSnapshot(next);
      setRoutineOpen(false);
      setBannerSuccess(
        `Rutina «${req.label}» guardada (${req.timeHhmm} hs) con aviso push y aprobación Belo.`
      );
    } catch (err) {
      setRoutineError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRoutine = async (routineId: string, enabled: boolean) => {
    await runAction(() => beloBridge.toggleRoutine(routineId, enabled));
  };

  const handleSkipRoutineToday = async (routineId: string) => {
    await runAction(
      () => beloBridge.skipRoutineToday(routineId),
      "Rutina omitida por hoy. Volverá en la próxima fecha programada."
    );
  };

  const handleDeleteRoutine = async (routineId: string) => {
    await runAction(
      () => beloBridge.deleteRoutine(routineId),
      "Rutina eliminada."
    );
  };

  const handleApprove = async (proposalId: string, otpCode: string) => {
    setBusy(true);
    setApprovalError(null);
    try {
      const next = await beloBridge.approveProposal(proposalId, otpCode);
      setSnapshot(next);
      setApprovalOpen(false);
      setBannerSuccess(
        "Operación confirmada con código Belo. Saldo y registro actualizados."
      );
    } catch (err) {
      setApprovalError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (proposalId: string) => {
    await runAction(
      () => beloBridge.rejectProposal(proposalId),
      "Operación descartada. No se movió plata."
    );
    setApprovalOpen(false);
  };

  const handleUpdateRules = async (patch: RuleUpdateRequest) => {
    await runAction(() => beloBridge.updateRules(patch));
  };

  const handleTogglePanic = async () => {
    if (!snapshot) return;
    const nextFrozen = !snapshot.rules.panicFrozen;
    await runAction(
      () => beloBridge.togglePanicFreeze(nextFrozen),
      nextFrozen
        ? "Agente congelado inmediatamente."
        : "Escudo reactivado bajo tus límites."
    );
  };

  const handleSimulateSalary = async () => {
    stopSpeaking();
    const next = await runAction(
      () => beloBridge.simulateIncomeDeposit(),
      "Ingresaron $250.000 ARS. El copiloto preparó tu ahorro automático para aprobar."
    );
    if (next?.activeProposal?.status === "awaitingHumanApproval") {
      setApprovalError(null);
    }
  };

  const handleSyncBeloAccount = useCallback(async () => {
    setBusy(true);
    setConnectError(null);
    setBannerError(null);
    try {
      const next = await beloBridge.syncBeloMcpAccount();
      setSnapshot(next);
      setBannerSuccess(
        `Cuenta de Belo sincronizada (USD ${next.totalUsdDisplay}).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setConnectError(msg);
      setBannerError(msg);
    } finally {
      setBusy(false);
    }
  }, []);

  const handleFetchLiveRates = useCallback(async (silent = false) => {
    setRatesLoading(true);
    if (!silent) {
      setBannerError(null);
    }
    try {
      const next = await beloBridge.fetchBeloLiveRates();
      setSnapshot(next);
      if (!silent) {
        setBannerSuccess(
          next.liveRates?.isLive
            ? "Cotizaciones reales actualizadas desde Belo (sin fondear)."
            : "Cotizaciones de referencia cargadas."
        );
      }
    } catch (err) {
      if (!silent) {
        setBannerError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setRatesLoading(false);
    }
  }, []);

  const handleToggleLocalMcp = async (enabled: boolean) => {
    await runAction(
      () =>
        enabled
          ? beloBridge.startLocalMcpServer()
          : beloBridge.stopLocalMcpServer(),
      enabled
        ? "Servidor MCP de belo Copilot encendido en 127.0.0.1:43822."
        : "Servidor MCP de belo Copilot detenido."
    );
  };

  const handleSetLocalMcpScope = async (scope: LocalMcpScope) => {
    await runAction(
      () => beloBridge.setLocalMcpScope(scope),
      scope === "readOnly"
        ? "MCP local restringido a Solo lectura."
        : "MCP local habilitado para Lectura + Proponer (OTP siempre obligatorio)."
    );
  };

  const handleRotateLocalMcpToken = async () => {
    await runAction(
      () => beloBridge.rotateLocalMcpToken(),
      "Token Bearer del MCP local rotado. El token anterior dejó de funcionar."
    );
  };

  const handleGetLocalMcpCredentials = useCallback(async (): Promise<LocalMcpCredentials> => {
    return beloBridge.getLocalMcpCredentials();
  }, []);

  const handleDisconnectBelo = async () => {
    setBusy(true);
    setConnectError(null);
    setBannerError(null);
    try {
      const next = await beloBridge.disconnectBeloOAuth();
      setSnapshot(next);
      setConnectOpen(false);
      setBannerSuccess(
        "Sesión de Belo MCP desconectada. Volviste al entorno de demostración."
      );
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSelectMode = async (mode: ConnectionMode) => {
    setConnectError(null);
    const next = await runAction(() => beloBridge.setConnectionMode(mode));
    if (mode === "beloMcpLive" && next?.oauthStatus.connected) {
      await handleSyncBeloAccount();
    }
  };

  const handleStartOAuth = async (allowOperate: boolean) => {
    setBusy(true);
    setConnectError(null);
    setBannerError(null);
    try {
      const oauthStatus = await beloBridge.startBeloOAuth(allowOperate);
      const updated = await beloBridge.setConnectionMode("beloMcpLive");
      setSnapshot({ ...updated, mode: "beloMcpLive", oauthStatus });
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const playVoiceReply = useCallback(
    async (text: string) => {
      if (
        !ttsEnabledRef.current ||
        !voiceStatus?.ttsEnabled ||
        isRecordingRef.current
      ) {
        return;
      }

      stopSpeaking();
      const mySeq = ++ttsSeqRef.current;

      try {
        const res = await beloBridge.synthesizeVoiceReply(text);
        if (
          mySeq !== ttsSeqRef.current ||
          isRecordingRef.current ||
          !ttsEnabledRef.current
        ) {
          return;
        }

        const binary = window.atob(res.audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: res.mimeType });
        const url = URL.createObjectURL(blob);

        if (
          mySeq !== ttsSeqRef.current ||
          isRecordingRef.current ||
          !ttsEnabledRef.current
        ) {
          URL.revokeObjectURL(url);
          return;
        }

        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => stopSpeaking();
        audio.onerror = () => stopSpeaking();
        setIsSpeaking(true);
        await audio.play();

        if (mySeq !== ttsSeqRef.current || isRecordingRef.current) {
          stopSpeaking();
        }
      } catch {
        if (mySeq === ttsSeqRef.current) {
          stopSpeaking();
        }
      }
    },
    [stopSpeaking, voiceStatus?.ttsEnabled]
  );

  const applyVoiceExecutionResult = useCallback(
    (result: VoiceExecutionResult) => {
      setSnapshot(result.snapshot);
      setBannerError(null);
      setBannerSuccess(null);

      applyUiEffect(result.uiEffect);

      setVoiceFeedback({
        transcript: result.transcript,
        reply: result.replyText,
        category: result.category,
        isError: result.category === "blocked" || result.category === "security",
      });

      const stamp = Date.now();
      setAssistantMessages((prev) => [
        ...prev,
        {
          id: `msg-vu-${stamp}`,
          role: "user",
          text: result.transcript,
          viaVoice: true,
        },
        {
          id: `msg-va-${stamp}`,
          role: "assistant",
          text: result.replyText,
          viaVoice: true,
          engineLabel: "Voz + Motor Rust",
          isError:
            result.category === "blocked" || result.category === "security",
        },
      ]);

      void playVoiceReply(result.replyText);
    },
    [applyUiEffect, playVoiceReply]
  );

  const handleTranscribeAndExecute = useCallback(
    async (audioBase64: string, mimeType: string) => {
      setBusy(true);
      setBannerError(null);
      try {
        const stt = await beloBridge.transcribeVoice(audioBase64, mimeType);
        const execResult = await beloBridge.executeVoiceCommand(stt.transcript);
        applyVoiceExecutionResult(execResult);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setVoiceFeedback({
          transcript: "Audio grabado",
          reply: message,
          category: "error",
          isError: true,
        });
      } finally {
        setBusy(false);
      }
    },
    [applyVoiceExecutionResult]
  );

  const handleExecuteSampleTranscript = useCallback(
    async (transcript: string) => {
      setBusy(true);
      setBannerError(null);
      try {
        const execResult = await beloBridge.executeVoiceCommand(transcript);
        applyVoiceExecutionResult(execResult);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setVoiceFeedback({
          transcript,
          reply: message,
          category: "error",
          isError: true,
        });
      } finally {
        setBusy(false);
      }
    },
    [applyVoiceExecutionResult]
  );

  if (!snapshot) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background text-foreground">
        <p className="text-sm text-muted-foreground">
          Cargando belo Copilot...
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-clip bg-background text-foreground lg:flex-row">
      <SidebarRail
        snapshot={snapshot}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        connectionMode={snapshot.mode}
        oauthConnected={snapshot.oauthStatus.connected}
        panicFrozen={snapshot.rules.panicFrozen}
        dark={dark}
        runtimeLabel={beloBridge.runtimeLabel()}
        onOpenConnect={() => {
          stopSpeaking();
          setConnectError(null);
          setConnectOpen(true);
        }}
        onTogglePanic={handleTogglePanic}
        onToggleDark={toggleDark}
      />

      <main className="min-w-0 flex-1 px-4 pt-5 pb-24 sm:px-8 lg:px-10 lg:pt-8 lg:pb-24">
        <div className="mx-auto max-w-6xl space-y-6">
          {bannerError && (
            <div
              role="alert"
              className="flex items-center gap-2.5 rounded-xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-sm text-foreground"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
              <span className="min-w-0 break-words">{bannerError}</span>
            </div>
          )}

          {bannerSuccess && (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-xl border border-success/35 bg-success/10 px-4 py-3 text-sm text-foreground"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
              <span className="min-w-0 break-words">{bannerSuccess}</span>
            </div>
          )}

          {viewMode === "simple" ? (
            <SimpleView
              snapshot={snapshot}
              busy={busy}
              ratesLoading={ratesLoading}
              assistantMessages={assistantMessages}
              onSendAssistantMessage={(msg) => {
                void handleSendAssistantMessage(msg);
              }}
              onClearAssistantChat={handleClearAssistantChat}
              onSaveAssistantLlmConfig={handleSaveAssistantLlmConfig}
              onOpenMoveMoney={handleOpenMoveMoney}
              onOpenRoutineDialog={() => {
                stopSpeaking();
                setRoutineError(null);
                setRoutineOpen(true);
              }}
              onToggleRoutine={handleToggleRoutine}
              onSkipRoutineToday={handleSkipRoutineToday}
              onDeleteRoutine={handleDeleteRoutine}
              onTriggerRoutine={(routineId) => {
                void triggerRoutineFlow(routineId, true);
              }}
              onOpenApproval={() => {
                setApprovalError(null);
                setApprovalOpen(true);
              }}
              onRejectProposal={handleReject}
              onUpdateRules={handleUpdateRules}
              onSimulateSalary={handleSimulateSalary}
              onOpenPro={() => setViewMode("pro")}
              onSyncBeloAccount={() => {
                void handleSyncBeloAccount();
              }}
              onRefreshLiveRates={() => {
                void handleFetchLiveRates(false);
              }}
              onOpenConnect={() => {
                stopSpeaking();
                setConnectError(null);
                setConnectOpen(true);
              }}
            />
          ) : (
            <ProView
              snapshot={snapshot}
              onUpdateRules={handleUpdateRules}
              onToggleLocalMcp={(enabled) => {
                void handleToggleLocalMcp(enabled);
              }}
              onSetLocalMcpScope={(scope) => {
                void handleSetLocalMcpScope(scope);
              }}
              onRotateLocalMcpToken={() => {
                void handleRotateLocalMcpToken();
              }}
              onGetLocalMcpCredentials={handleGetLocalMcpCredentials}
              onOpenConnect={() => {
                stopSpeaking();
                setConnectError(null);
                setConnectOpen(true);
              }}
            />
          )}
        </div>
      </main>

      <MoveMoneyDialog
        open={moveOpen}
        onOpenChange={setMoveOpen}
        initialTab={moveTab}
        snapshot={snapshot}
        busy={busy}
        error={moveError}
        onSubmit={handleProposeStructured}
      />

      <RoutineDialog
        open={routineOpen}
        onOpenChange={setRoutineOpen}
        snapshot={snapshot}
        busy={busy}
        error={routineError}
        onSubmit={handleCreateRoutine}
      />

      <ApprovalDialog
        open={approvalOpen}
        onOpenChange={setApprovalOpen}
        proposal={snapshot.activeProposal}
        mode={snapshot.mode}
        busy={busy}
        error={approvalError}
        onConfirm={handleApprove}
        onDiscard={handleReject}
      />

      <BeloConnectDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        mode={snapshot.mode}
        oauthStatus={snapshot.oauthStatus}
        busy={busy}
        error={connectError}
        onSelectMode={handleSelectMode}
        onStartOAuth={handleStartOAuth}
        onSyncAccount={() => {
          void handleSyncBeloAccount();
        }}
        onDisconnect={() => {
          void handleDisconnectBelo();
        }}
      />

      <VoiceCommandDock
        voiceStatus={voiceStatus}
        busy={busy}
        ttsEnabled={ttsEnabled}
        isSpeaking={isSpeaking}
        feedback={voiceFeedback}
        onToggleTts={() => {
          setTtsEnabled((v) => {
            const next = !v;
            ttsEnabledRef.current = next;
            if (!next) stopSpeaking();
            return next;
          });
        }}
        onStopSpeaking={stopSpeaking}
        onRecordingStateChange={handleRecordingStateChange}
        onDismissFeedback={() => {
          stopSpeaking();
          setVoiceFeedback(null);
        }}
        onTranscribeAndExecute={handleTranscribeAndExecute}
        onExecuteSampleTranscript={handleExecuteSampleTranscript}
      />
    </div>
  );
}

export default App;
