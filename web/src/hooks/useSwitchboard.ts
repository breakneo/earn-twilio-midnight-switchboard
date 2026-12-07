import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CallbackPlan,
  LineId,
  SessionState,
  TelemetryEvent,
} from "@shared/types";
import { switchboardAudio } from "../audio/switchboardAudio";

const SESSION_STORAGE_KEY = "station9_switchboard_session_id";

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
  pickUp: (callbackPlan?: CallbackPlan | null) => void;
  hangUp: () => void;
  sendPrompt: (text: string) => void;
  sendDtmf: (digit: string) => void;
  sendInterrupt: () => void;
  toggleListening: () => void;
  toggleMute: () => void;
  answerIncoming: () => void;
  dismissIncoming: () => void;
  triggerOutboundCallback: (phoneNumber?: string, localOnly?: boolean) => Promise<void>;
  resetShift: () => Promise<void>;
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

  const sessionRef = useRef<SessionState | null>(null);
  const relayWsRef = useRef<WebSocket | null>(null);
  const telemetryWsRef = useRef<WebSocket | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const currentUtteranceRef = useRef("");
  const ringTimerRef = useRef<number | null>(null);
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

  // 初始化会话与站内遥测通道
  useEffect(() => {
    let active = true;

    async function bootstrap() {
      const savedId = window.localStorage.getItem(SESSION_STORAGE_KEY) || "";
      const [sessionRes, healthRes] = await Promise.all([
        fetch("/api/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: savedId || undefined }),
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
        window.localStorage.setItem(SESSION_STORAGE_KEY, data.session.sessionId);
        setSession(data.session);

        // 连接遥测总线
        const ws = new WebSocket(
          getWsUrl(`/ws/telemetry?sessionId=${encodeURIComponent(data.session.sessionId)}`)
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
                scheduleIncomingRing(plan, plan.triggered ? 400 : 3200);
              }
            }
          } catch {
            // 忽略非法帧
          }
        };
      }
    }

    void bootstrap();

    return () => {
      active = false;
      if (ringTimerRef.current !== null) {
        window.clearTimeout(ringTimerRef.current);
      }
      switchboardAudio.stopRing();
      switchboardAudio.stopSpeech();
      relayWsRef.current?.close();
      telemetryWsRef.current?.close();
    };
  }, [scheduleIncomingRing]);

  // 通话中平滑推进顶部时钟显示
  useEffect(() => {
    if (!inCall || session?.ending) return;
    const timer = window.setInterval(() => {
      setDisplayRemainingSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [inCall, session?.ending]);

  const pickUp = useCallback((callbackPlan?: CallbackPlan | null) => {
    const current = sessionRef.current;
    if (!current) return;

    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    switchboardAudio.stopRing();
    setIncomingRing(null);
    switchboardAudio.playPatchClick();

    // 若已有旧连接先关闭
    if (relayWsRef.current) {
      relayWsRef.current.close();
      relayWsRef.current = null;
    }

    const ws = new WebSocket(
      getWsUrl(`/ws/conversation-relay?sessionId=${encodeURIComponent(current.sessionId)}`)
    );
    relayWsRef.current = ws;
    currentUtteranceRef.current = "";
    setStreamingText("");

    ws.onopen = () => {
      setInCall(true);
      const customParameters: Record<string, string> = {
        sessionId: current.sessionId,
        callerId: current.callerId || "station9-desk",
        initialLine: String(callbackPlan ? callbackPlan.lineId : current.activeLine),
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
          from: "station9-console",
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
              const lineId: LineId = sessionRef.current?.activeLine || 1;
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
  }, []);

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

  const toggleListening = useCallback(() => {
    if (!speechSupported) return;
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    // 说话前若 NPC 仍在播报则自动打断
    if (isSpeaking) {
      sendInterrupt();
    }

    const Ctor = (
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
    pickUp(plan);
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

      // 若正在通话中演练本地回拨，先挂断当前听筒以便铃声弹出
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
        scheduleIncomingRing(data.callbackPlan, 300);
      }
    },
    [hangUp, scheduleIncomingRing]
  );

  const resetShift = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    hangUp();
    switchboardAudio.stopRing();
    setIncomingRing(null);
    setOutboundNotice(null);

    const res = await fetch(
      `/api/session/${encodeURIComponent(current.sessionId)}/reset`,
      { method: "POST" }
    );
    if (res.ok) {
      const data = (await res.json()) as { session: SessionState };
      setSession(data.session);
    }
  }, [hangUp]);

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
    pickUp,
    hangUp,
    sendPrompt,
    sendDtmf,
    sendInterrupt,
    toggleListening,
    toggleMute,
    answerIncoming,
    dismissIncoming,
    triggerOutboundCallback,
    resetShift,
  };
}
