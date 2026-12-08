import { useCallback, useEffect, useRef, useState } from "react";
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

function getWsUrl(pathWithQuery: string): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${pathWithQuery}`;
}

export interface PickUpOptions {
  callbackPlan?: CallbackPlan | null;
  initialLine?: LineId;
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

  const speechSupported =
    typeof window !== "undefined" &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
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
          } else if (msg.type === "callback_ready" && msg.payload.callbackPlan) {
            const plan = msg.payload.callbackPlan as CallbackPlan;
            if (!inCallRef.current) {
              scheduleIncomingRing(plan, plan.triggered ? 350 : 2800);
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
      // 清除早期版本的全局 localStorage 键，防止老数据污染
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
        };
        setTrunkPhoneNumber(health.twilioPhoneNumber || null);
        setLiveTrunkReady(
          Boolean(health.twilioOutboundConfigured || health.twilioVoiceConfigured)
        );
      }

      if (sessionRes.ok) {
        const data = (await sessionRes.json()) as { session: SessionState };
        window.sessionStorage.setItem(
          TAB_SESSION_STORAGE_KEY,
          data.session.sessionId
        );
        setSession(data.session);
        // 仅当是全新未通话局时展示开场简报遮罩
        setShowIntro(data.session.transcript.length === 0 && !data.session.ending);
        connectTelemetry(data.session.sessionId);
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
      relayWsRef.current?.close();
      telemetryWsRef.current?.close();
    };
  }, [clearDialTimers, connectTelemetry]);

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

  const pickUp = useCallback((opts?: PickUpOptions) => {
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
  }, []);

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
      return next;
    });
  }, []);

  const answerIncoming = useCallback(() => {
    const plan = incomingRing;
    pickUp({ callbackPlan: plan });
  }, [incomingRing, pickUp]);

  const dismissIncoming = useCallback(() => {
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

      const res = await fetch("/api/outbound-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: current.sessionId,
          to: phoneNumber?.trim() || undefined,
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
      }
    },
    [connectTelemetry, hangUp]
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
