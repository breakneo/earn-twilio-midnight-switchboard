import { useCallback, useEffect, useRef, useState } from "react";
import type { Call, Device } from "@twilio/voice-sdk";
import type {
  CallbackPlan,
  LineId,
  SessionState,
  TelemetryEvent,
} from "@shared/types";
import { switchboardAudio } from "../audio/switchboardAudio";

const TAB_SESSION_STORAGE_KEY = "station9_tab_session_id";
const LEGACY_LOCAL_STORAGE_KEY = "station9_switchboard_session_id";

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
  inCall: boolean;
  isSpeaking: boolean;
  isListening: boolean;
  speechSupported: boolean;
  streamingText: string;
  incomingRing: CallbackPlan | null;
  muted: boolean;
  trunkPhoneNumber: string | null;
  liveTrunkReady: boolean;
  outboundNotice: { ok: boolean; text: string } | null;
  displayRemainingSeconds: number;
  showIntro: boolean;
  dismissIntro: () => void;
  pickUp: (opts?: PickUpOptions) => void;
  hangUp: () => void;
  sendPrompt: (text: string) => void;
  sendDtmf: (digit: string) => void;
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
  const [inCall, setInCall] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [incomingRing, setIncomingRing] = useState<CallbackPlan | null>(null);
  const [muted, setMuted] = useState(false);
  const [trunkPhoneNumber, setTrunkPhoneNumber] = useState<string | null>(null);
  const [liveTrunkReady, setLiveTrunkReady] = useState(false);
  const [outboundNotice, setOutboundNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [displayRemainingSeconds, setDisplayRemainingSeconds] = useState(780);
  const [showIntro, setShowIntro] = useState(true);

  const sessionRef = useRef<SessionState | null>(null);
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
  const incomingTwilioCallRef = useRef<Call | null>(null);
  const twilioIdentityRef = useRef<string | null>(null);
  const twilioLiveVoiceReadyRef = useRef(false);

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
    if (session) {
      setDisplayRemainingSeconds(session.remainingSeconds);
    }
  }, [session]);

  useEffect(() => {
    inCallRef.current = inCall;
  }, [inCall]);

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

  const attachLiveTwilioCallHandlers = useCallback((call: Call) => {
    activeTwilioCallRef.current = call;

    call.on("accept", () => {
      setInCall(true);
      setIsSpeaking(false);
    });

    const handleEnd = () => {
      if (activeTwilioCallRef.current === call) {
        activeTwilioCallRef.current = null;
      }
      setInCall(false);
      setIsSpeaking(false);
      setStreamingText("");
    };

    call.on("disconnect", handleEnd);
    call.on("cancel", handleEnd);
    call.on("reject", handleEnd);
    call.on("error", handleEnd);
  }, []);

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
          logLevel: 1,
          codecPreferences: [TwilioCall.Codec.Opus, TwilioCall.Codec.PCMU],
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
            setSession(msg.payload.session as SessionState);
          } else if (msg.type === "token_chunk" && activeTwilioCallRef.current) {
            // 真 Twilio 语音通话中，实时把云端对话字幕流同步到 CRT 纸带（音频由 Twilio WebRTC 直出）
            const token = typeof msg.payload.token === "string" ? msg.payload.token : "";
            const isLast = Boolean(msg.payload.last);
            if (token) {
              currentUtteranceRef.current += token;
              setStreamingText(currentUtteranceRef.current);
              setIsSpeaking(true);
            }
            if (isLast) {
              currentUtteranceRef.current = "";
              setStreamingText("");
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
          twilioPhoneNumber?: string | null;
          twilioOutboundConfigured?: boolean;
          twilioVoiceConfigured?: boolean;
          twilioReady?: {
            voiceSdkLiveReady?: boolean;
            pstnNumberReady?: boolean;
            clientOutboundReady?: boolean;
          };
        };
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

  const connectLocalConsoleCall = useCallback(
    (current: SessionState, targetLine: LineId, callbackPlan: CallbackPlan | null) => {
      if (relayWsRef.current) {
        relayWsRef.current.close();
        relayWsRef.current = null;
      }

      const ws = new WebSocket(
        getWsUrl(
          `/ws/conversation-relay?sessionId=${encodeURIComponent(current.sessionId)}`
        )
      );
      relayWsRef.current = ws;
      currentUtteranceRef.current = "";
      setStreamingText("");

      ws.onopen = () => {
        setInCall(true);
        const customParameters: Record<string, string> = {
          sessionId: current.sessionId,
          callerId: `web:${current.sessionId}`,
          initialLine: String(targetLine),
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
        try {
          const frame = JSON.parse(ev.data) as {
            type: string;
            token?: string;
            last?: boolean;
          };
          if (frame.type === "text") {
            if (frame.token) {
              currentUtteranceRef.current += frame.token;
              setStreamingText(currentUtteranceRef.current);
            }
            if (frame.last) {
              const spoken = currentUtteranceRef.current.trim();
              currentUtteranceRef.current = "";
              setStreamingText("");
              if (spoken) {
                const lineId: LineId = sessionRef.current?.activeLine || targetLine;
                setIsSpeaking(true);
                switchboardAudio.speakAsLine(lineId, spoken, () => {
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
        setInCall(false);
        setIsSpeaking(false);
        setStreamingText("");
        switchboardAudio.stopSpeech();
        if (relayWsRef.current === ws) {
          relayWsRef.current = null;
        }
      };
    },
    []
  );

  const pickUp = useCallback(
    (opts?: PickUpOptions) => {
      const current = sessionRef.current;
      if (!current) return;

      const callbackPlan = opts?.callbackPlan || null;
      const targetLine: LineId = callbackPlan
        ? callbackPlan.lineId
        : opts?.initialLine || current.activeLine;

      if (ringTimerRef.current !== null) {
        window.clearTimeout(ringTimerRef.current);
        ringTimerRef.current = null;
      }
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
        void (async () => {
          try {
            const call = await device.connect({
              params: {
                sessionId: current.sessionId,
                callerId: `client:${twilioIdentityRef.current || `operator-${current.sessionId}`}`,
                lineId: String(targetLine),
              },
            });
            attachLiveTwilioCallHandlers(call);
            setInCall(true);
          } catch {
            // 麦克风权限拒绝或公网隧道临时波动时，平滑降级本地交互台
            connectLocalConsoleCall(current, targetLine, callbackPlan);
          }
        })();
        return;
      }

      connectLocalConsoleCall(current, targetLine, callbackPlan);
    },
    [attachLiveTwilioCallHandlers, connectLocalConsoleCall]
  );

  const hangUp = useCallback(() => {
    clearDialTimers();
    switchboardAudio.playPatchClick();
    switchboardAudio.stopSpeech();
    setIsSpeaking(false);
    setStreamingText("");
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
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
      relayWsRef.current.close();
      relayWsRef.current = null;
    }
    setInCall(false);
  }, [clearDialTimers]);

  const sendInterrupt = useCallback(() => {
    const ws = relayWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    switchboardAudio.stopSpeech();
    setIsSpeaking(false);
    const partial = currentUtteranceRef.current;
    currentUtteranceRef.current = "";
    setStreamingText("");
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
      }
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

  const sendDtmf = useCallback((digit: string) => {
    switchboardAudio.playDtmf(digit);
    if (digit === "#") {
      switchboardAudio.playCalmChime();
    } else if (["1", "2", "3", "4"].includes(digit) && !sessionRef.current?.dtmfBuffer) {
      switchboardAudio.playPatchClick();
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
    currentUtteranceRef.current = "";
    setStreamingText("");

    ws.send(
      JSON.stringify({
        type: "dtmf",
        digit,
      })
    );
  }, []);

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
    // 若有真实 Twilio Voice Outbound 来电，直接接听真语音通话
    if (incomingTwilioCallRef.current) {
      const call = incomingTwilioCallRef.current;
      incomingTwilioCallRef.current = null;
      switchboardAudio.stopRing();
      switchboardAudio.playPatchClick();
      setIncomingRing(null);
      setShowIntro(false);
      attachLiveTwilioCallHandlers(call);
      call.accept();
      setInCall(true);
      return;
    }

    const plan = incomingRing;
    pickUp({ callbackPlan: plan, forceLocalConsole: plan?.mode === "local" });
  }, [attachLiveTwilioCallHandlers, incomingRing, pickUp]);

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
      setOutboundNotice({ ok: data.ok, text: data.message });

      if (data.ok && data.mode === "local" && data.callbackPlan) {
        scheduleIncomingRing(data.callbackPlan, 250);
      }
    },
    [hangUp, scheduleIncomingRing]
  );

  /**
   * 一键开启全新干净对局：服务端生成全新 sessionId 并彻底清空历史记录
   */
  const startNewShift = useCallback(
    async (showIntroCard = true) => {
      hangUp();
      if (ringTimerRef.current !== null) {
        window.clearTimeout(ringTimerRef.current);
        ringTimerRef.current = null;
      }
      switchboardAudio.stopRing();
      setIncomingRing(null);
      setOutboundNotice(null);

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
    inCall,
    isSpeaking,
    isListening,
    speechSupported,
    streamingText,
    incomingRing,
    muted,
    trunkPhoneNumber,
    liveTrunkReady,
    outboundNotice,
    displayRemainingSeconds,
    showIntro,
    dismissIntro,
    pickUp,
    hangUp,
    sendPrompt,
    sendDtmf,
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
