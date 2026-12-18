import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Call, Device } from "@twilio/voice-sdk";
import type {
  CallbackPlan,
  LineId,
  SessionState,
  TelemetryEvent,
  TranscriptEntry,
} from "@shared/types";
import { switchboardAudio } from "../audio/switchboardAudio";
import {
  bindTwilioCallLifecycle,
  DESK_MONITOR_FALLBACK_NOTICE,
  type TwilioCallLifecycleHandle,
} from "./twilioCallLifecycle";

const TAB_SESSION_STORAGE_KEY = "station9_tab_session_id";
const LEGACY_LOCAL_STORAGE_KEY = "station9_switchboard_session_id";

function langToLineId(lang?: string): LineId | null {
  if (!lang) return null;
  const normalized = lang.trim().toLowerCase();
  if (normalized === "en-us") return 1;
  if (normalized === "en-au") return 2;
  if (normalized === "en-in") return 3;
  if (normalized === "en-gb") return 4;
  return null;
}

function formatClockBrief(remainingSeconds: number): string {
  const clamped = Math.max(0, Math.min(780, Math.floor(remainingSeconds)));
  if (clamped === 0) return "00:00:00";
  const totalSec = 24 * 3600 - clamped;
  const h = Math.floor(totalSec / 3600) % 24;
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceTokenResponse {
  mode: "twilio" | "simulator";
  configured: boolean;
  publicTunnelReady?: boolean;
  liveVoiceReady?: boolean;
  identity: string;
  token?: string;
  phoneNumber?: string;
}

function getWsUrl(pathWithQuery: string): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${pathWithQuery}`;
}

export interface PickUpOptions {
  callbackPlan?: CallbackPlan | null;
  initialLine?: LineId;
  forceLocalConsole?: boolean;
}

export interface SwitchboardController {
  session: SessionState | null;
  displayTranscript: TranscriptEntry[];
  inCall: boolean;
  isSpeaking: boolean;
  isThinking: boolean;
  isListening: boolean;
  speechSupported: boolean;
  streamingText: string;
  streamingLineId: LineId | null;
  incomingRing: CallbackPlan | null;
  muted: boolean;
  trunkPhoneNumber: string | null;
  liveTrunkReady: boolean;
  consoleNotice: string | null;
  outboundNotice: { ok: boolean; text: string } | null;
  displayRemainingSeconds: number;
  showIntro: boolean;
  dismissIntro: () => void;
  pickUp: (opts?: PickUpOptions) => void;
  hangUp: () => void;
  sendPrompt: (text: string) => void;
  sendDtmf: (digit: string) => void;
  switchLine: (lineId: LineId) => void;
  dialSequence: (sequence: string) => void;
  sendInterrupt: () => void;
  toggleListening: () => void;
  toggleMute: () => void;
  answerIncoming: () => void;
  dismissIncoming: () => void;
  triggerOutboundCallback: (phoneNumber?: string, localOnly?: boolean) => Promise<void>;
  startNewShift: (showIntroCard?: boolean) => Promise<void>;
}

export function useSwitchboard(): SwitchboardController {
  const [session, setSession] = useState<SessionState | null>(null);
  const [optimisticEntry, setOptimisticEntry] = useState<TranscriptEntry | null>(
    null
  );
  const [inCall, setInCall] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingLineId, setStreamingLineId] = useState<LineId | null>(null);
  const [incomingRing, setIncomingRing] = useState<CallbackPlan | null>(null);
  const [muted, setMuted] = useState(false);
  const [trunkPhoneNumber, setTrunkPhoneNumber] = useState<string | null>(null);
  const [liveTrunkReady, setLiveTrunkReady] = useState(false);
  const [consoleNotice, setConsoleNotice] = useState<string | null>(null);
  const [outboundNotice, setOutboundNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [displayRemainingSeconds, setDisplayRemainingSeconds] = useState(780);
  const [showIntro, setShowIntro] = useState(true);

  const sessionRef = useRef<SessionState | null>(null);
  const lastSessionIdRef = useRef<string | null>(null);
  const displayRemainingRef = useRef(780);
  const relayActiveLineRef = useRef<LineId>(1);
  const queuedCallbackAfterHangupRef = useRef<CallbackPlan | null>(null);
  const relayWsRef = useRef<WebSocket | null>(null);
  const telemetryWsRef = useRef<WebSocket | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const currentUtteranceRef = useRef("");
  const ringTimerRef = useRef<number | null>(null);
  const dialTimersRef = useRef<number[]>([]);
  const inCallRef = useRef(false);

  // 真实 @twilio/voice-sdk 软电话引用（配置公网 HTTPS + Twilio 凭证时自动激活）
  const twilioDeviceRef = useRef<Device | null>(null);
  const activeTwilioCallRef = useRef<Call | null>(null);
  const activeTwilioLifecycleRef = useRef<TwilioCallLifecycleHandle | null>(null);
  const incomingTwilioCallRef = useRef<Call | null>(null);
  const twilioIdentityRef = useRef<string | null>(null);
  const twilioLiveVoiceReadyRef = useRef(false);
  const callAttemptIdRef = useRef(0);

  const speechSupported =
    typeof window !== "undefined" &&
    Boolean(
      (
        window as unknown as {
          SpeechRecognition?: unknown;
          webkitSpeechRecognition?: unknown;
        }
      ).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition
    );

  useEffect(() => {
    sessionRef.current = session;
    if (!session) return;
    relayActiveLineRef.current = session.activeLine;

    // 顶部倒计时严格单调推进向 00:00:00：同一局内只取 Math.min，仅在 New Shift / 重置新局时回满
    const isFreshSession =
      lastSessionIdRef.current !== session.sessionId ||
      (session.transcript.length === 0 &&
        session.callCount === 0 &&
        !session.ending);
    lastSessionIdRef.current = session.sessionId;
    setDisplayRemainingSeconds((prev) =>
      isFreshSession
        ? session.remainingSeconds
        : Math.min(prev, session.remainingSeconds)
    );
  }, [session]);

  useEffect(() => {
    displayRemainingRef.current = displayRemainingSeconds;
  }, [displayRemainingSeconds]);

  useEffect(() => {
    inCallRef.current = inCall;
  }, [inCall]);

  const displayTranscript = useMemo(() => {
    const base = session?.transcript || [];
    if (!optimisticEntry) return base;
    const recentDup = base
      .slice(-6)
      .some((e) => e.kind === "operator" && e.text === optimisticEntry.text);
    return recentDup ? base : [...base, optimisticEntry];
  }, [session?.transcript, optimisticEntry]);

  const clearDialTimers = useCallback(() => {
    for (const id of dialTimersRef.current) {
      window.clearTimeout(id);
    }
    dialTimersRef.current = [];
  }, []);

  const scheduleIncomingRing = useCallback((plan: CallbackPlan, delayMs: number) => {
    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    ringTimerRef.current = window.setTimeout(() => {
      if (inCallRef.current) return;
      setIncomingRing(plan);
      switchboardAudio.startRing();
    }, delayMs);
  }, []);

  const destroyTwilioDevice = useCallback(() => {
    activeTwilioLifecycleRef.current?.markManualEnd();
    activeTwilioLifecycleRef.current = null;
    try {
      activeTwilioCallRef.current?.disconnect();
    } catch {
      // 忽略断开清理异常
    }
    try {
      incomingTwilioCallRef.current?.reject();
    } catch {
      // 忽略拒接清理异常
    }
    activeTwilioCallRef.current = null;
    incomingTwilioCallRef.current = null;
    if (twilioDeviceRef.current) {
      try {
        twilioDeviceRef.current.destroy();
      } catch {
        // 忽略设备销毁异常
      }
      twilioDeviceRef.current = null;
    }
    twilioLiveVoiceReadyRef.current = false;
  }, []);

  const connectLocalConsoleCall = useCallback(
    (current: SessionState, targetLine: LineId, callbackPlan: CallbackPlan | null) => {
      if (relayWsRef.current) {
        const previousWs = relayWsRef.current;
        relayWsRef.current = null;
        previousWs.close();
      }

      const ws = new WebSocket(
        getWsUrl(
          `/ws/conversation-relay?sessionId=${encodeURIComponent(current.sessionId)}`
        )
      );
      relayWsRef.current = ws;
      relayActiveLineRef.current = targetLine;
      currentUtteranceRef.current = "";
      setStreamingText("");
      setStreamingLineId(targetLine);
      setIsThinking(false);

      ws.onopen = () => {
        if (relayWsRef.current !== ws) {
          ws.close();
          return;
        }
        inCallRef.current = true;
        setInCall(true);
        const customParameters: Record<string, string> = {
          sessionId: current.sessionId,
          callerId: `web:${current.sessionId}`,
          initialLine: String(targetLine),
          clientMode: "local",
        };
        if (callbackPlan) {
          customParameters.callback = "true";
          customParameters.npcId = callbackPlan.npcId;
        }

        ws.send(
          JSON.stringify({
            type: "setup",
            callSid: `ST9_${Date.now()}`,
            sessionId: current.sessionId,
            from: `web:${current.sessionId}`,
            to: "switchboard",
            customParameters,
          })
        );
      };

      ws.onmessage = (ev) => {
        if (relayWsRef.current !== ws) return;
        try {
          const frame = JSON.parse(ev.data) as {
            type: string;
            token?: string;
            last?: boolean;
            lang?: string;
            ttsLanguage?: string;
            lineId?: number;
          };
          if (frame.type === "language") {
            const mapped = langToLineId(frame.ttsLanguage);
            if (mapped) {
              relayActiveLineRef.current = mapped;
              setStreamingLineId(mapped);
            }
            return;
          }
          if (frame.type === "text") {
            const explicitLine = [1, 2, 3, 4].includes(Number(frame.lineId))
              ? (Number(frame.lineId) as LineId)
              : null;
            const resolvedLineId: LineId =
              explicitLine ||
              langToLineId(frame.lang) ||
              relayActiveLineRef.current ||
              sessionRef.current?.activeLine ||
              targetLine;
            relayActiveLineRef.current = resolvedLineId;

            if (frame.token) {
              setIsThinking(false);
              setStreamingLineId(resolvedLineId);
              currentUtteranceRef.current += frame.token;
              setStreamingText(currentUtteranceRef.current);
            }
            if (frame.last) {
              setIsThinking(false);
              const spoken = currentUtteranceRef.current.trim();
              currentUtteranceRef.current = "";
              setStreamingText("");
              setStreamingLineId(null);
              if (spoken) {
                setIsSpeaking(true);
                switchboardAudio.speakAsLine(resolvedLineId, spoken, () => {
                  setIsSpeaking(false);
                });
              }
            }
          }
        } catch {
          // 忽略非法帧
        }
      };

      ws.onclose = () => {
        if (relayWsRef.current !== ws) return;
        relayWsRef.current = null;
        inCallRef.current = false;
        setInCall(false);
        setIsSpeaking(false);
        setIsThinking(false);
        setStreamingText("");
        setStreamingLineId(null);
        switchboardAudio.stopSpeech();
      };
    },
    []
  );

  const fallbackToDeskMonitor = useCallback(
    (
      current: SessionState,
      targetLine: LineId,
      callbackPlan: CallbackPlan | null,
      attemptId: number
    ) => {
      if (attemptId !== callAttemptIdRef.current) return;
      twilioLiveVoiceReadyRef.current = false;
      activeTwilioCallRef.current = null;
      activeTwilioLifecycleRef.current = null;
      setConsoleNotice(DESK_MONITOR_FALLBACK_NOTICE);
      connectLocalConsoleCall(current, targetLine, callbackPlan);
    },
    [connectLocalConsoleCall]
  );

  const attachLiveTwilioCallHandlers = useCallback(
    (
      call: Call,
      fallbackContext: {
        session: SessionState;
        targetLine: LineId;
        callbackPlan: CallbackPlan | null;
        attemptId: number;
      }
    ) => {
      activeTwilioCallRef.current = call;

      const handle = bindTwilioCallLifecycle(call, {
        onAccepted: () => {
          if (fallbackContext.attemptId !== callAttemptIdRef.current) return;
          inCallRef.current = true;
          setInCall(true);
          setIsSpeaking(false);
          setConsoleNotice(null);
        },
        onPreAcceptFallback: () => {
          if (activeTwilioCallRef.current === call) {
            activeTwilioCallRef.current = null;
          }
          if (activeTwilioLifecycleRef.current === handle) {
            activeTwilioLifecycleRef.current = null;
          }
          fallbackToDeskMonitor(
            fallbackContext.session,
            fallbackContext.targetLine,
            fallbackContext.callbackPlan,
            fallbackContext.attemptId
          );
        },
        onEnded: () => {
          if (activeTwilioCallRef.current === call) {
            activeTwilioCallRef.current = null;
          }
          if (activeTwilioLifecycleRef.current === handle) {
            activeTwilioLifecycleRef.current = null;
          }
          if (relayWsRef.current) {
            return;
          }
          inCallRef.current = false;
          setInCall(false);
          setIsSpeaking(false);
          setStreamingText("");
        },
      });

      if (!handle.hasFallbackTriggered()) {
        activeTwilioLifecycleRef.current = handle;
      }
      return handle;
    },
    [fallbackToDeskMonitor]
  );

  /**
   * 当后端签发真实 Twilio Access Token 且具备公网 HTTPS 隧道时，
   * 自动初始化官方 @twilio/voice-sdk Device，监听真语音回拨 incoming 事件。
   */
  const initializeTwilioVoiceDevice = useCallback(
    async (sessionId: string) => {
      destroyTwilioDevice();
      const identity = `operator-${sessionId}`;
      twilioIdentityRef.current = identity;

      try {
        const tokenRes = await fetch("/api/voice-token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, identity }),
        });
        if (!tokenRes.ok) return;
        const tokenData = (await tokenRes.json()) as VoiceTokenResponse;
        twilioIdentityRef.current = tokenData.identity;

        if (
          tokenData.mode !== "twilio" ||
          !tokenData.liveVoiceReady ||
          !tokenData.token
        ) {
          return;
        }

        const { Device: TwilioDevice, Call: TwilioCall } = await import(
          "@twilio/voice-sdk"
        );
        const device = new TwilioDevice(tokenData.token, {
          logLevel: "silent",
          codecPreferences: [TwilioCall.Codec.Opus, TwilioCall.Codec.PCMU],
        });

        device.on("error", () => {
          // 静默捕获设备级错误，交由通话生命周期降级逻辑无缝切至总机台监控线路
        });

        device.on("incoming", (incomingCall: Call) => {
          incomingTwilioCallRef.current = incomingCall;
          const currentSession = sessionRef.current;
          const fallbackLine = currentSession?.activeLine || 1;
          const fallbackNpc = currentSession?.npcs[fallbackLine];

          const plan: CallbackPlan = currentSession?.pendingCallback || {
            id: `live_cb_${Date.now()}`,
            sessionId: currentSession?.sessionId || sessionId,
            npcId: fallbackNpc?.npcId || "vance",
            lineId: fallbackLine,
            npcName: fallbackNpc?.name || "Dr. Marcus Vance",
            reason: "Priority Station 9 line ringing directly at your desk.",
            openingLine: "Operator—pick up this trunk immediately!",
            createdAt: new Date().toISOString(),
            triggered: true,
            mode: "twilio",
          };

          if (ringTimerRef.current !== null) {
            window.clearTimeout(ringTimerRef.current);
            ringTimerRef.current = null;
          }
          setIncomingRing(plan);
          switchboardAudio.startRing();

          const clearIncoming = () => {
            if (incomingTwilioCallRef.current === incomingCall) {
              incomingTwilioCallRef.current = null;
              switchboardAudio.stopRing();
              setIncomingRing(null);
            }
          };
          incomingCall.on("cancel", clearIncoming);
          incomingCall.on("disconnect", clearIncoming);
        });

        device.on("tokenWillExpire", () => {
          void (async () => {
            try {
              const refreshRes = await fetch("/api/voice-token", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  sessionId,
                  identity: twilioIdentityRef.current || identity,
                }),
              });
              if (!refreshRes.ok) return;
              const fresh = (await refreshRes.json()) as VoiceTokenResponse;
              if (fresh.token) {
                device.updateToken(fresh.token);
              }
            } catch {
              // 静默等待下次续期
            }
          })();
        });

        await device.register();
        twilioDeviceRef.current = device;
        twilioLiveVoiceReadyRef.current = true;
      } catch {
        // 本地无麦克风或公网隧道不可达时无感保持本地交互台模式
        twilioLiveVoiceReadyRef.current = false;
      }
    },
    [destroyTwilioDevice]
  );

  const connectTelemetry = useCallback(
    (sessionId: string) => {
      if (telemetryWsRef.current) {
        telemetryWsRef.current.close();
        telemetryWsRef.current = null;
      }
      const ws = new WebSocket(
        getWsUrl(`/ws/telemetry?sessionId=${encodeURIComponent(sessionId)}`)
      );
      telemetryWsRef.current = ws;

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as TelemetryEvent;
          if (msg.type === "state_sync" && msg.payload.session) {
            const nextSession = msg.payload.session as SessionState;
            setSession(nextSession);
            setOptimisticEntry((prev) => {
              if (!prev) return null;
              const synced = nextSession.transcript
                .slice(-6)
                .some((e) => e.kind === "operator" && e.text === prev.text);
              return synced ? null : prev;
            });
          } else if (msg.type === "transcript" && msg.payload.entry) {
            const incomingEntry = msg.payload.entry as TranscriptEntry;
            setSession((prev) => {
              if (!prev) return prev;
              if (prev.transcript.some((e) => e.id === incomingEntry.id)) {
                return prev;
              }
              return {
                ...prev,
                transcript: [...prev.transcript, incomingEntry].slice(-160),
              };
            });
            if (incomingEntry.kind === "operator") {
              setOptimisticEntry((prev) =>
                prev && prev.text === incomingEntry.text ? null : prev
              );
            }
          } else if (
            msg.type === "token_chunk" &&
            (activeTwilioCallRef.current || !relayWsRef.current)
          ) {
            // 真 Twilio 语音通话中，实时把云端对话字幕流同步到 CRT 纸带（音频由 Twilio WebRTC 直出）
            const token = typeof msg.payload.token === "string" ? msg.payload.token : "";
            const isLast = Boolean(msg.payload.last);
            const chunkLine = Number(msg.payload.lineId);
            if ([1, 2, 3, 4].includes(chunkLine)) {
              setStreamingLineId(chunkLine as LineId);
            }
            if (token) {
              setIsThinking(false);
              currentUtteranceRef.current += token;
              setStreamingText(currentUtteranceRef.current);
              setIsSpeaking(true);
            }
            if (isLast) {
              setIsThinking(false);
              currentUtteranceRef.current = "";
              setStreamingText("");
              setStreamingLineId(null);
              setIsSpeaking(false);
            }
          } else if (msg.type === "callback_ready" && msg.payload.callbackPlan) {
            const plan = msg.payload.callbackPlan as CallbackPlan;
            // 若是本地回拨或尚未收到真 Twilio 来电，调度本地振铃提示
            if (!inCallRef.current && !incomingTwilioCallRef.current) {
              if (plan.mode === "local" || !twilioLiveVoiceReadyRef.current) {
                scheduleIncomingRing(plan, plan.triggered ? 350 : 2800);
              }
            }
          }
        } catch {
          // 忽略非法帧
        }
      };
    },
    [scheduleIncomingRing]
  );

  // 初始化当前标签页独立会话（彻底隔离新访客，绝不复用旧 localStorage 残留记录）
  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        window.localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
      } catch {
        // 忽略隐私模式异常
      }

      const tabSessionId =
        window.sessionStorage.getItem(TAB_SESSION_STORAGE_KEY) || "";

      const [sessionRes, healthRes] = await Promise.all([
        fetch("/api/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            tabSessionId ? { sessionId: tabSessionId } : { forceNew: true }
          ),
        }),
        fetch("/api/health"),
      ]);

      if (!active) return;

      if (healthRes.ok) {
        const health = (await healthRes.json()) as {
          neuralTtsReady?: boolean;
          twilioPhoneNumber?: string | null;
          twilioOutboundConfigured?: boolean;
          twilioVoiceConfigured?: boolean;
          twilioReady?: {
            voiceSdkLiveReady?: boolean;
            pstnNumberReady?: boolean;
            clientOutboundReady?: boolean;
          };
        };
        switchboardAudio.setNeuralTtsEnabled(Boolean(health.neuralTtsReady));
        setTrunkPhoneNumber(health.twilioPhoneNumber || null);
        setLiveTrunkReady(
          Boolean(
            health.twilioReady?.voiceSdkLiveReady ||
              health.twilioReady?.pstnNumberReady ||
              health.twilioReady?.clientOutboundReady ||
              health.twilioOutboundConfigured
          )
        );
      }

      if (sessionRes.ok) {
        const data = (await sessionRes.json()) as { session: SessionState };
        window.sessionStorage.setItem(
          TAB_SESSION_STORAGE_KEY,
          data.session.sessionId
        );
        setSession(data.session);
        setShowIntro(data.session.transcript.length === 0 && !data.session.ending);
        connectTelemetry(data.session.sessionId);
        void initializeTwilioVoiceDevice(data.session.sessionId);
      }
    }

    void bootstrap();

    return () => {
      active = false;
      clearDialTimers();
      if (ringTimerRef.current !== null) {
        window.clearTimeout(ringTimerRef.current);
      }
      switchboardAudio.stopRing();
      switchboardAudio.stopSpeech();
      destroyTwilioDevice();
      relayWsRef.current?.close();
      telemetryWsRef.current?.close();
    };
  }, [clearDialTimers, connectTelemetry, destroyTwilioDevice, initializeTwilioVoiceDevice]);

  // 通话中平滑推进顶部时钟显示
  useEffect(() => {
    if (!inCall || session?.ending) return;
    const timer = window.setInterval(() => {
      setDisplayRemainingSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [inCall, session?.ending]);

  const dismissIntro = useCallback(() => {
    setShowIntro(false);
  }, []);

  const pickUp = useCallback(
    (opts?: PickUpOptions) => {
      const current = sessionRef.current;
      if (!current) return;

      const attemptId = ++callAttemptIdRef.current;
      const callbackPlan = opts?.callbackPlan || null;
      const targetLine: LineId = callbackPlan
        ? callbackPlan.lineId
        : opts?.initialLine || current.activeLine;

      if (ringTimerRef.current !== null) {
        window.clearTimeout(ringTimerRef.current);
        ringTimerRef.current = null;
      }
      switchboardAudio.unlock();
      switchboardAudio.stopRing();
      setIncomingRing(null);
      setShowIntro(false);
      switchboardAudio.playPatchClick();

      // 若已就绪真实 Twilio Voice SDK 软电话且未强制走本地模式，直接通过 WebRTC 拨入 TwiML App
      const device = twilioDeviceRef.current;
      if (
        device &&
        twilioLiveVoiceReadyRef.current &&
        !opts?.forceLocalConsole &&
        !(callbackPlan && callbackPlan.mode === "local")
      ) {
        inCallRef.current = true;
        setInCall(true);
        void (async () => {
          try {
            const call = await device.connect({
              params: {
                sessionId: current.sessionId,
                callerId: `client:${twilioIdentityRef.current || `operator-${current.sessionId}`}`,
                lineId: String(targetLine),
              },
            });
            if (attemptId !== callAttemptIdRef.current) {
              try {
                call.disconnect();
              } catch {
                // 忽略过期通话清理异常
              }
              return;
            }
            attachLiveTwilioCallHandlers(call, {
              session: current,
              targetLine,
              callbackPlan,
              attemptId,
            });
          } catch {
            // 麦克风权限拒绝或公网隧道临时波动时，平滑降级本地交互台
            fallbackToDeskMonitor(current, targetLine, callbackPlan, attemptId);
          }
        })();
        return;
      }

      connectLocalConsoleCall(current, targetLine, callbackPlan);
    },
    [attachLiveTwilioCallHandlers, connectLocalConsoleCall, fallbackToDeskMonitor]
  );

  const hangUp = useCallback(() => {
    callAttemptIdRef.current += 1;
    clearDialTimers();
    switchboardAudio.playPatchClick();
    switchboardAudio.stopSpeech();
    setIsSpeaking(false);
    setIsThinking(false);
    setStreamingText("");
    setStreamingLineId(null);
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
    }
    if (activeTwilioLifecycleRef.current) {
      activeTwilioLifecycleRef.current.markManualEnd();
      activeTwilioLifecycleRef.current = null;
    }
    if (activeTwilioCallRef.current) {
      try {
        activeTwilioCallRef.current.disconnect();
      } catch {
        // 忽略断开异常
      }
      activeTwilioCallRef.current = null;
    }
    if (relayWsRef.current) {
      const ws = relayWsRef.current;
      relayWsRef.current = null;
      ws.close();
    }
    inCallRef.current = false;
    setInCall(false);

    if (queuedCallbackAfterHangupRef.current) {
      const queued = queuedCallbackAfterHangupRef.current;
      queuedCallbackAfterHangupRef.current = null;
      scheduleIncomingRing(queued, 350);
    }
  }, [clearDialTimers, scheduleIncomingRing]);

  const sendInterrupt = useCallback(() => {
    const ws = relayWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    switchboardAudio.stopSpeech();
    setIsSpeaking(false);
    setIsThinking(false);
    const partial = currentUtteranceRef.current;
    currentUtteranceRef.current = "";
    setStreamingText("");
    setStreamingLineId(null);
    ws.send(
      JSON.stringify({
        type: "interrupt",
        utteranceUntilInterrupt: partial,
        durationUntilInterruptMs: 650,
      })
    );
  }, []);

  const sendPrompt = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;
      const ws = relayWsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return;
      }
      if (isSpeaking) {
        sendInterrupt();
      } else {
        switchboardAudio.stopSpeech();
      }
      // 立即乐观回显玩家发言气泡并显示回应动效，消除慢模型首字空窗期
      setOptimisticEntry({
        id: `opt_${Date.now()}`,
        timestamp: new Date().toISOString(),
        stationClock: formatClockBrief(displayRemainingRef.current),
        kind: "operator",
        lineId: sessionRef.current?.activeLine,
        speaker: "OPERATOR",
        text,
      });
      setIsThinking(true);
      ws.send(
        JSON.stringify({
          type: "prompt",
          voicePrompt: text,
          lang: "en-US",
          last: true,
        })
      );
    },
    [isSpeaking, sendInterrupt]
  );

  const switchLine = useCallback(
    (lineId: LineId) => {
      clearDialTimers();
      switchboardAudio.unlock();
      switchboardAudio.playPatchClick();
      if (!inCallRef.current) {
        pickUp({ initialLine: lineId });
        return;
      }

      switchboardAudio.stopSpeech();
      setIsSpeaking(false);
      setIsThinking(false);
      currentUtteranceRef.current = "";
      setStreamingText("");
      relayActiveLineRef.current = lineId;
      setStreamingLineId(lineId);

      // 立即清空本地未完成拨号缓冲显示
      setSession((prev) => (prev ? { ...prev, dtmfBuffer: "" } : prev));

      if (activeTwilioCallRef.current) {
        try {
          const prefix = sessionRef.current?.dtmfBuffer ? "*" : "";
          activeTwilioCallRef.current.sendDigits(`${prefix}${lineId}`);
        } catch {
          // 忽略挂断瞬间调用
        }
        return;
      }

      const ws = relayWsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return;
      }
      ws.send(
        JSON.stringify({
          type: "switch_line",
          lineId,
        })
      );
    },
    [clearDialTimers, pickUp]
  );

  const sendDtmf = useCallback(
    (digit: string) => {
      switchboardAudio.unlock();
      switchboardAudio.playDtmf(digit);
      if (digit === "#") {
        switchboardAudio.playCalmChime();
      } else if (["1", "2", "3", "4"].includes(digit) && !sessionRef.current?.dtmfBuffer) {
        switchboardAudio.playPatchClick();
      }

      // 待机态点击拨号盘自动摘机接通（按 1-4 直接接入对应分机），避免无响应错觉
      if (!inCallRef.current) {
        const target = ["1", "2", "3", "4"].includes(digit)
          ? (Number(digit) as LineId)
          : undefined;
        pickUp(target ? { initialLine: target } : undefined);
        return;
      }

      // 真实 Twilio Voice SDK 通话中直接发送 RFC2833 真实 DTMF 音频信号
      if (activeTwilioCallRef.current) {
        try {
          activeTwilioCallRef.current.sendDigits(digit);
        } catch {
          // 忽略挂断瞬间的按键调用
        }
        return;
      }

      const ws = relayWsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return;
      }
      switchboardAudio.stopSpeech();
      setIsSpeaking(false);
      setIsThinking(false);
      currentUtteranceRef.current = "";
      setStreamingText("");
      setStreamingLineId(null);

      ws.send(
        JSON.stringify({
          type: "dtmf",
          digit,
        })
      );
    },
    [pickUp]
  );

  /**
   * 逐位播放真实 DTMF 双音多频拨号音并发送序列（如 "742#"）
   */
  const dialSequence = useCallback(
    (sequence: string) => {
      clearDialTimers();
      const digits = sequence.split("").filter((ch) => /^[0-9*#]$/.test(ch));
      digits.forEach((digit, idx) => {
        const timerId = window.setTimeout(() => {
          sendDtmf(digit);
        }, idx * 180);
        dialTimersRef.current.push(timerId);
      });
    },
    [clearDialTimers, sendDtmf]
  );

  const toggleListening = useCallback(() => {
    if (!speechSupported) return;
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    if (isSpeaking) {
      sendInterrupt();
    }

    const Ctor =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript?.trim();
      if (transcript) {
        sendPrompt(transcript);
      }
    };
    rec.onerror = () => {
      setIsListening(false);
    };
    rec.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  }, [isListening, isSpeaking, sendInterrupt, sendPrompt, speechSupported]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      switchboardAudio.setMuted(next);
      if (next) {
        setIsSpeaking(false);
      }
      if (activeTwilioCallRef.current) {
        try {
          activeTwilioCallRef.current.mute(next);
        } catch {
          // 忽略静音切换异常
        }
      }
      return next;
    });
  }, []);

  const answerIncoming = useCallback(() => {
    switchboardAudio.unlock();
    const plan = incomingRing;
    const current = sessionRef.current;
    // 若有真实 Twilio Voice Outbound 来电，直接接听真语音通话
    if (incomingTwilioCallRef.current && current) {
      const attemptId = ++callAttemptIdRef.current;
      const call = incomingTwilioCallRef.current;
      const targetLine: LineId = plan?.lineId || current.activeLine;
      incomingTwilioCallRef.current = null;
      switchboardAudio.stopRing();
      switchboardAudio.playPatchClick();
      setIncomingRing(null);
      setShowIntro(false);
      inCallRef.current = true;
      setInCall(true);
      attachLiveTwilioCallHandlers(call, {
        session: current,
        targetLine,
        callbackPlan: plan,
        attemptId,
      });
      try {
        call.accept();
      } catch {
        fallbackToDeskMonitor(current, targetLine, plan, attemptId);
      }
      return;
    }

    pickUp({ callbackPlan: plan, forceLocalConsole: plan?.mode === "local" });
  }, [attachLiveTwilioCallHandlers, fallbackToDeskMonitor, incomingRing, pickUp]);

  const dismissIncoming = useCallback(() => {
    if (incomingTwilioCallRef.current) {
      try {
        incomingTwilioCallRef.current.reject();
      } catch {
        // 忽略拒接异常
      }
      incomingTwilioCallRef.current = null;
    }
    switchboardAudio.stopRing();
    setIncomingRing(null);
  }, []);

  const triggerOutboundCallback = useCallback(
    async (phoneNumber?: string, localOnly = false) => {
      const current = sessionRef.current;
      if (!current) return;
      setOutboundNotice(null);

      if (localOnly && inCallRef.current) {
        hangUp();
      }

      const trimmedPhone = phoneNumber?.trim() || undefined;
      // 未填手机号但已连接公网真软电话时，自动走免漫游费的 client:operator-<sessionId> 真语音回拨
      const useBrowserTwilioCallback =
        !localOnly && !trimmedPhone && twilioLiveVoiceReadyRef.current;

      const res = await fetch("/api/outbound-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: current.sessionId,
          to: trimmedPhone,
          clientIdentity: useBrowserTwilioCallback
            ? twilioIdentityRef.current || `operator-${current.sessionId}`
            : undefined,
          localOnly,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        mode: "twilio" | "local";
        message: string;
        callbackPlan?: CallbackPlan;
      };
      if (data.ok && data.mode === "local" && data.callbackPlan) {
        if (!localOnly && inCallRef.current) {
          queuedCallbackAfterHangupRef.current = data.callbackPlan;
          setOutboundNotice({
            ok: true,
            text: `Callback from ${data.callbackPlan.npcName} queued — it will ring as soon as you end this call, or click Test Incoming Callback to switch now.`,
          });
        } else {
          setOutboundNotice({ ok: data.ok, text: data.message });
          scheduleIncomingRing(data.callbackPlan, 250);
        }
      } else {
        setOutboundNotice({ ok: data.ok, text: data.message });
      }
    },
    [hangUp, scheduleIncomingRing]
  );

  /**
   * 一键开启全新干净对局：服务端生成全新 sessionId 并彻底清空历史记录
   */
  const startNewShift = useCallback(
    async (showIntroCard = true) => {
      queuedCallbackAfterHangupRef.current = null;
      hangUp();
      if (ringTimerRef.current !== null) {
        window.clearTimeout(ringTimerRef.current);
        ringTimerRef.current = null;
      }
      switchboardAudio.stopRing();
      setIncomingRing(null);
      setConsoleNotice(null);
      setOutboundNotice(null);
      setOptimisticEntry(null);
      setIsThinking(false);

      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceNew: true }),
      });
      if (res.ok) {
        const data = (await res.json()) as { session: SessionState };
        window.sessionStorage.setItem(
          TAB_SESSION_STORAGE_KEY,
          data.session.sessionId
        );
        lastSessionIdRef.current = data.session.sessionId;
        setDisplayRemainingSeconds(data.session.remainingSeconds);
        setSession(data.session);
        setShowIntro(showIntroCard);
        connectTelemetry(data.session.sessionId);
        void initializeTwilioVoiceDevice(data.session.sessionId);
      }
    },
    [connectTelemetry, hangUp, initializeTwilioVoiceDevice]
  );

  return {
    session,
    displayTranscript,
    inCall,
    isSpeaking,
    isThinking,
    isListening,
    speechSupported,
    streamingText,
    streamingLineId,
    incomingRing,
    muted,
    trunkPhoneNumber,
    liveTrunkReady,
    consoleNotice,
    outboundNotice,
    displayRemainingSeconds,
    showIntro,
    dismissIntro,
    pickUp,
    hangUp,
    sendPrompt,
    sendDtmf,
    switchLine,
    dialSequence,
    sendInterrupt,
    toggleListening,
    toggleMute,
    answerIncoming,
    dismissIncoming,
    triggerOutboundCallback,
    startNewShift,
  };
}
