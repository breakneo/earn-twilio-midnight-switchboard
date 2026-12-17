import type { WebSocket } from "ws";
import type {
  LineId,
  NpcId,
  SessionState,
  TelemetryEvent,
} from "../../shared/types.js";
import type { AppConfig } from "../config.js";
import {
  isTwilioClientOutboundConfigured,
  isTwilioOutboundConfigured,
} from "../config.js";
import {
  analyzeOperatorPrompt,
  appendTranscript,
  applyLlmStateDelta,
  createNewSession,
  handleDirectLineSwitch,
  handleDtmfSequence,
  handleInterrupt,
  planCallbackOnDisconnect,
} from "../game/engine.js";
import type { EngineMutation } from "../game/engine.js";
import { NPC_BY_ID, NPC_PROFILES } from "../game/npcs.js";
import { streamNpcReply } from "../llm/provider.js";
import { isExternalCallerId } from "../store/sessionStore.js";
import type { SessionStore } from "../store/sessionStore.js";
import { resolveNpcRelayVoice } from "./twiml.js";

/**
 * 实时遥测广播中心（向前端总机伴随台推送状态与事件）
 */
export class TelemetryHub {
  private readonly clientsBySession = new Map<string, Set<WebSocket>>();
  private readonly globalClients = new Set<WebSocket>();

  subscribe(ws: WebSocket, sessionId?: string): void {
    if (sessionId) {
      let bucket = this.clientsBySession.get(sessionId);
      if (!bucket) {
        bucket = new Set();
        this.clientsBySession.set(sessionId, bucket);
      }
      bucket.add(ws);
    } else {
      this.globalClients.add(ws);
    }

    ws.on("close", () => {
      if (sessionId) {
        const bucket = this.clientsBySession.get(sessionId);
        bucket?.delete(ws);
        if (bucket && bucket.size === 0) {
          this.clientsBySession.delete(sessionId);
        }
      }
      this.globalClients.delete(ws);
    });
  }

  broadcast(event: TelemetryEvent): void {
    const serialized = JSON.stringify(event);
    const targets = new Set<WebSocket>(this.globalClients);
    const sessionSockets = this.clientsBySession.get(event.sessionId);
    if (sessionSockets) {
      for (const s of sessionSockets) targets.add(s);
    }
    for (const socket of targets) {
      if (socket.readyState === socket.OPEN) {
        socket.send(serialized);
      }
    }
  }
}

interface RelayInboundMessage {
  type: "setup" | "prompt" | "dtmf" | "switch_line" | "interrupt" | "error" | string;
  callSid?: string;
  sessionId?: string;
  from?: string;
  to?: string;
  voicePrompt?: string;
  digit?: string;
  lineId?: number;
  utteranceUntilInterrupt?: string;
  durationUntilInterruptMs?: number;
  description?: string;
  customParameters?: Record<string, string>;
}

function sendJson(ws: WebSocket, data: Record<string, unknown>): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

/**
 * 处理单条 Twilio ConversationRelay WebSocket 连接（同时兼容真电话与前端伴随台直连）
 */
export function attachConversationRelaySocket(
  ws: WebSocket,
  config: AppConfig,
  store: SessionStore,
  telemetry: TelemetryHub,
  initialQuerySessionId?: string
): void {
  let session: SessionState | null = null;
  let activeTurnGeneration = 0;
  let isLocalConsole = false;

  const emitTelemetry = (
    type: TelemetryEvent["type"],
    payload: Record<string, unknown>
  ): void => {
    if (!session) return;
    telemetry.broadcast({
      type,
      sessionId: session.sessionId,
      timestamp: new Date().toISOString(),
      payload,
    });
  };

  const syncState = (): void => {
    if (!session) return;
    store.save(session);
    emitTelemetry("state_sync", { session });
  };

  const broadcastMutationEvents = (mutation: EngineMutation): void => {
    for (const ev of mutation.events) {
      emitTelemetry(ev.type, ev.payload);
    }
  };

  const sendRelayLanguageAndVoiceConfig = (targetSession: SessionState): void => {
    const activeNpc = targetSession.npcs[targetSession.activeLine];
    const profile = NPC_PROFILES[targetSession.activeLine];
    const activeVoiceId = resolveNpcRelayVoice(profile, config.twilioTtsProvider);
    activeNpc.voiceId = activeVoiceId;
    store.save(targetSession);
    // 标准 Twilio ConversationRelay 动态语言与声线切换消息
    sendJson(ws, {
      type: "language",
      ttsLanguage: profile.ttsLanguage,
      transcriptionLanguage: "en-US",
    });
    // 伴随台/增强遥测先于语音推流同步当前线路、声线与打断模式，彻底杜绝切线串声
    emitTelemetry("state_sync", {
      session: targetSession,
      relayConfig: {
        lineId: activeNpc.lineId,
        voiceId: activeVoiceId,
        ttsLanguage: profile.ttsLanguage,
        interruptible: activeNpc.interruptible,
      },
    });
  };

  const buildRelayTextFrame = (
    lineId: LineId,
    ttsLanguage: string,
    token: string,
    last: boolean,
    interruptible: boolean
  ): Record<string, unknown> => {
    const frame: Record<string, unknown> = {
      type: "text",
      token,
      lang: ttsLanguage,
      last,
      interruptible,
    };
    // 本地浏览器控制台额外携带显式 lineId，彻底消除跨 WebSocket 竞态串声；Twilio 真电话严格保持标准字段
    if (isLocalConsole) {
      frame.lineId = lineId;
    }
    return frame;
  };

  const streamTextToRelay = async (
    targetSession: SessionState,
    text: string,
    generation: number
  ): Promise<void> => {
    const activeNpc = targetSession.npcs[targetSession.activeLine];
    const profile = NPC_PROFILES[targetSession.activeLine];
    const allowVoiceInterrupt = activeNpc.interruptible !== "dtmf";

    const words = text.split(/(\s+)/);
    for (let i = 0; i < words.length; i += 4) {
      if (generation !== activeTurnGeneration) {
        return; // 被玩家打断，立即停止推送剩余 token
      }
      const token = words.slice(i, i + 4).join("");
      if (!token) continue;
      sendJson(
        ws,
        buildRelayTextFrame(
          activeNpc.lineId,
          profile.ttsLanguage,
          token,
          false,
          allowVoiceInterrupt
        )
      );
      emitTelemetry("token_chunk", {
        lineId: activeNpc.lineId,
        npcId: activeNpc.npcId,
        token,
        last: false,
      });
    }

    if (generation !== activeTurnGeneration) return;

    sendJson(
      ws,
      buildRelayTextFrame(
        activeNpc.lineId,
        profile.ttsLanguage,
        "",
        true,
        allowVoiceInterrupt
      )
    );
    emitTelemetry("token_chunk", {
      lineId: activeNpc.lineId,
      npcId: activeNpc.npcId,
      token: "",
      last: true,
    });

    const entry = appendTranscript(targetSession, {
      kind: "npc",
      lineId: activeNpc.lineId,
      npcId: activeNpc.npcId,
      speaker: activeNpc.name,
      text,
      meta: {
        voiceId: activeNpc.voiceId,
        interruptible: activeNpc.interruptible,
      },
    });
    emitTelemetry("transcript", { entry });
  };

  const ensureSession = (msg?: RelayInboundMessage): SessionState => {
    if (session) return session;

    const custom = msg?.customParameters || {};
    const requestedSessionId =
      custom.sessionId || msg?.sessionId || initialQuerySessionId;
    const rawCallerId = custom.callerId || msg?.from || "";
    const callerId =
      rawCallerId ||
      (requestedSessionId ? `web:${requestedSessionId}` : "local-operator");

    let loaded = requestedSessionId ? store.get(requestedSessionId) : undefined;
    if (!loaded && !requestedSessionId && isExternalCallerId(callerId)) {
      loaded = store.getByCallerId(callerId);
    }

    if (!loaded) {
      loaded = createNewSession(requestedSessionId, callerId);
    }

    loaded.inCall = true;
    loaded.callCount += 1;
    session = loaded;
    store.save(session);
    return session;
  };

  ws.on("message", async (rawData) => {
    let msg: RelayInboundMessage;
    try {
      msg = JSON.parse(rawData.toString("utf-8")) as RelayInboundMessage;
    } catch {
      return;
    }

    if (msg.type === "setup") {
      const current = ensureSession(msg);
      const custom = msg.customParameters || {};
      isLocalConsole =
        custom.clientMode === "local" ||
        (msg.from || "").startsWith("web:") ||
        (msg.callSid || "").startsWith("ST9_");
      const isCallback = custom.callback === "true";
      const requestedNpcId = custom.npcId as NpcId | undefined;
      const requestedLineRaw = Number(custom.initialLine);

      let initialLine: LineId = current.activeLine;
      if (requestedNpcId && NPC_BY_ID[requestedNpcId]) {
        initialLine = NPC_BY_ID[requestedNpcId].lineId;
      } else if ([1, 2, 3, 4].includes(requestedLineRaw)) {
        initialLine = requestedLineRaw as LineId;
      }
      current.activeLine = initialLine;

      const activeNpc = current.npcs[initialLine];
      const connEntry = appendTranscript(current, {
        kind: "system",
        lineId: initialLine,
        speaker: "SWITCHBOARD",
        text: isCallback
          ? `[INCOMING CALLBACK CONNECTED] ${activeNpc.name} patched directly into your desk.`
          : `[TRUNK CONNECTED] Call #${current.callCount} established on Line ${initialLine} (${activeNpc.name}).`,
        meta: { callSid: msg.callSid || "local-trunk", isCallback },
      });

      emitTelemetry("call_connected", {
        callSid: msg.callSid || "local-trunk",
        isCallback,
        lineId: initialLine,
      });
      emitTelemetry("transcript", { entry: connEntry });

      const customOpeningLine = (custom.openingLine || "").trim();
      const greeting = customOpeningLine
        ? customOpeningLine
        : isCallback && current.pendingCallback
          ? current.pendingCallback.openingLine
          : current.callCount > 1 && current.pendingCallback
            ? current.pendingCallback.openingLine
            : NPC_PROFILES[initialLine].greeting;

      if (isCallback && current.pendingCallback) {
        current.pendingCallback.triggered = true;
      }

      // 务必先同步角色语言与 state_sync，再流式单次播报开场白（消除双重开场白与开场串声）
      sendRelayLanguageAndVoiceConfig(current);

      const gen = ++activeTurnGeneration;
      await streamTextToRelay(current, greeting, gen);
      syncState();
      return;
    }

    const current = ensureSession(msg);

    if (msg.type === "switch_line") {
      const targetLine = Number(msg.lineId);
      if (![1, 2, 3, 4].includes(targetLine)) return;

      activeTurnGeneration += 1;
      const gen = activeTurnGeneration;
      const mutation = handleDirectLineSwitch(current, targetLine as LineId);
      broadcastMutationEvents(mutation);
      sendRelayLanguageAndVoiceConfig(current);

      if (mutation.spokenResponse) {
        await streamTextToRelay(current, mutation.spokenResponse, gen);
      }

      syncState();
      return;
    }

    if (msg.type === "interrupt") {
      activeTurnGeneration += 1;
      const mutation = handleInterrupt(current, msg.utteranceUntilInterrupt);
      broadcastMutationEvents(mutation);
      if (mutation.spokenResponse) {
        const gen = ++activeTurnGeneration;
        await streamTextToRelay(current, mutation.spokenResponse, gen);
      }
      syncState();
      return;
    }

    if (msg.type === "dtmf") {
      const digitInput = (msg.digit || "").trim();
      if (!digitInput) return;

      activeTurnGeneration += 1;
      const gen = activeTurnGeneration;
      const mutation = handleDtmfSequence(current, digitInput);
      broadcastMutationEvents(mutation);

      if (mutation.switchedLine || mutation.interruptibleChanged) {
        sendRelayLanguageAndVoiceConfig(current);
      }

      if (mutation.spokenResponse) {
        await streamTextToRelay(current, mutation.spokenResponse, gen);
      }

      syncState();
      return;
    }

    if (msg.type === "prompt") {
      const voicePrompt = (msg.voicePrompt || "").trim();
      if (!voicePrompt) return;

      const gen = ++activeTurnGeneration;
      const mutation = analyzeOperatorPrompt(current, voicePrompt);
      broadcastMutationEvents(mutation);

      if (mutation.switchedLine || mutation.interruptibleChanged) {
        sendRelayLanguageAndVoiceConfig(current);
      }

      if (mutation.spokenResponse) {
        await streamTextToRelay(current, mutation.spokenResponse, gen);
        syncState();
        return;
      }

      if (mutation.shouldCallLlm) {
        // 先同步玩家发言与状态变更到伴随台，避免慢模型首字期间画面滞后
        syncState();
        const activeNpc = current.npcs[current.activeLine];
        const profile = NPC_PROFILES[current.activeLine];
        const allowVoiceInterrupt = activeNpc.interruptible !== "dtmf";

        const reply = await streamNpcReply({
          config,
          session: current,
          lineId: current.activeLine,
          userPrompt: voicePrompt,
          onToken: (token) => {
            if (gen !== activeTurnGeneration) return;
            sendJson(
              ws,
              buildRelayTextFrame(
                activeNpc.lineId,
                profile.ttsLanguage,
                token,
                false,
                allowVoiceInterrupt
              )
            );
            emitTelemetry("token_chunk", {
              lineId: activeNpc.lineId,
              npcId: activeNpc.npcId,
              token,
              last: false,
            });
          },
        });

        if (gen === activeTurnGeneration) {
          sendJson(
            ws,
            buildRelayTextFrame(
              activeNpc.lineId,
              profile.ttsLanguage,
              "",
              true,
              allowVoiceInterrupt
            )
          );
          emitTelemetry("token_chunk", {
            lineId: activeNpc.lineId,
            npcId: activeNpc.npcId,
            token: "",
            last: true,
          });

          if (reply.text) {
            const npcEntry = appendTranscript(current, {
              kind: "npc",
              lineId: activeNpc.lineId,
              npcId: activeNpc.npcId,
              speaker: activeNpc.name,
              text: reply.text,
              meta: {
                voiceId: activeNpc.voiceId,
                interruptible: activeNpc.interruptible,
                provider: reply.provider,
                latencyMs: reply.latencyMs,
              },
            });
            emitTelemetry("transcript", { entry: npcEntry });
          }

          if (reply.stateDelta) {
            const deltaMutation = applyLlmStateDelta(
              current,
              activeNpc.lineId,
              reply.stateDelta
            );
            broadcastMutationEvents(deltaMutation);
            if (deltaMutation.switchedLine || deltaMutation.interruptibleChanged) {
              sendRelayLanguageAndVoiceConfig(current);
            }
          }
        }
      }

      syncState();
      return;
    }

    if (msg.type === "error") {
      const errEntry = appendTranscript(current, {
        kind: "system",
        lineId: current.activeLine,
        speaker: "SWITCHBOARD",
        text: `[LINE INTERFERENCE] ${msg.description || "Signal degradation detected."}`,
      });
      emitTelemetry("transcript", { entry: errEntry });
      syncState();
    }
  });

  ws.on("close", () => {
    if (!session) return;
    activeTurnGeneration += 1;
    const callbackMode =
      isTwilioOutboundConfigured(config) ||
      isTwilioClientOutboundConfigured(config)
        ? "twilio"
        : "local";
    const plan = planCallbackOnDisconnect(session, callbackMode);

    const endEntry = appendTranscript(session, {
      kind: "system",
      speaker: "SWITCHBOARD",
      text: `[TRUNK DISCONNECTED] Receiver hung up. Outbound callback queued from ${plan.npcName}.`,
      meta: { callbackNpc: plan.npcId },
    });
    store.save(session);

    emitTelemetry("transcript", { entry: endEntry });
    emitTelemetry("call_ended", { sessionId: session.sessionId });
    emitTelemetry("callback_ready", { callbackPlan: plan });
    emitTelemetry("state_sync", { session });
  });
}
