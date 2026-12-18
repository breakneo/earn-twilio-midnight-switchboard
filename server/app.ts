import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import express from "express";
import { WebSocketServer } from "ws";
import type { LineId, NpcId } from "../shared/types.js";
import type { AppConfig } from "./config.js";
import {
  isPublicHttpsUrl,
  isTwilioClientOutboundConfigured,
  isTwilioOutboundConfigured,
  isTwilioVoiceTokenConfigured,
  loadConfig,
  resolveActiveLlmMode,
  resolveLlmChain,
} from "./config.js";
import { createNewSession } from "./game/engine.js";
import { SessionStore } from "./store/sessionStore.js";
import {
  attachConversationRelaySocket,
  TelemetryHub,
} from "./twilio/conversationRelay.js";
import {
  executeOutboundCallback,
  OutboundRateLimiter,
} from "./twilio/outbound.js";
import { createTwilioSignatureMiddleware } from "./twilio/signature.js";
import { buildOutboundTwiml, buildVoiceTwiml } from "./twilio/twiml.js";
import { issueVoiceToken } from "./twilio/voiceToken.js";
import {
  NeuralTtsLruCache,
  synthesizeNeuralSpeech,
  WARMUP_LINE_IDS,
  warmupOpeningGreetings,
} from "./tts/deepgram.js";
import type { TtsWarmupState } from "./tts/deepgram.js";

export interface SwitchboardServer {
  app: express.Express;
  server: http.Server;
  config: AppConfig;
  store: SessionStore;
  telemetry: TelemetryHub;
  ttsWarmupPromise: Promise<TtsWarmupState> | null;
  close: () => Promise<void>;
}

const LOCAL_ORIGIN_REGEX =
  /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?$/i;

export function resolveRequestBaseUrl(
  req: express.Request,
  fallbackBaseUrl: string
): string {
  const rawHost = req.get("x-forwarded-host") || req.get("host");
  const host = rawHost?.split(",")[0]?.trim();
  if (!host) return fallbackBaseUrl;
  const rawProto = req.get("x-forwarded-proto") || req.protocol || "http";
  const proto = rawProto.split(",")[0]?.trim().toLowerCase() || "http";
  return `${proto}://${host}`.replace(/\/+$/, "");
}

/**
 * 解析当前请求对应的有效公网/本地基址：
 * 1. 若显式配置了公网 HTTPS PUBLIC_BASE_URL，优先使用显式值；
 * 2. 否则在反向代理 HTTPS（如 Render x-forwarded-proto: https + Host）下自动推导 https:// 公网地址；
 * 3. 本地开发回退到请求 Host 或默认配置地址。
 */
export function resolveEffectiveBaseUrl(
  req: express.Request,
  config: AppConfig
): string {
  const configured = config.publicBaseUrl.trim().replace(/\/+$/, "");
  if (configured && isPublicHttpsUrl(configured)) {
    return configured;
  }
  const derived = resolveRequestBaseUrl(req, configured);
  if (isPublicHttpsUrl(derived)) {
    return derived;
  }
  if (configured && !LOCAL_ORIGIN_REGEX.test(configured)) {
    return configured;
  }
  return derived || configured;
}

export function createSwitchboardServer(
  customConfig?: Partial<AppConfig>,
  options?: {
    storePath?: string | null;
    fetchImpl?: typeof fetch;
    staticDir?: string;
  }
): SwitchboardServer {
  const config: AppConfig = {
    ...loadConfig(),
    ...customConfig,
  };
  const storePath =
    options?.storePath !== undefined ? options.storePath : config.sessionStorePath;
  const store = new SessionStore(storePath);
  const telemetry = new TelemetryHub();
  const rateLimiter = new OutboundRateLimiter(config.rateLimitPerMin);
  const ttsCache = new NeuralTtsLruCache();
  const warmupAbortController = new AbortController();
  const shouldWarmupTts = Boolean(config.deepgramApiKey && config.ttsWarmup);
  let ttsWarmupState: TtsWarmupState = {
    enabled: shouldWarmupTts,
    inProgress: false,
    ready: false,
    total: WARMUP_LINE_IDS.length,
    cached: 0,
    failed: 0,
  };

  // 非阻塞后台预热 4 条线路固定开场白（单句失败仅记 warn 日志，绝不阻塞监听或导致服务异常）
  let ttsWarmupPromise: Promise<TtsWarmupState> | null = null;
  if (shouldWarmupTts) {
    ttsWarmupPromise = warmupOpeningGreetings(config, ttsCache, {
      fetchImpl: options?.fetchImpl,
      signal: warmupAbortController.signal,
      onProgress: (nextState) => {
        ttsWarmupState = nextState;
      },
    }).catch((err) => {
      console.warn(
        `[Midnight Switchboard] TTS warmup aborted unexpectedly: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      ttsWarmupState = {
        ...ttsWarmupState,
        inProgress: false,
        ready: false,
      };
      return ttsWarmupState;
    });
  }

  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false }));

  // 健康检查与能力状态（严格脱敏，绝不泄漏任何 Key/Token）
  app.get("/api/health", (req, res) => {
    const effectiveBaseUrl = resolveEffectiveBaseUrl(req, config);
    const voiceSdkReady = isTwilioVoiceTokenConfigured(config);
    const publicTunnelReady = isPublicHttpsUrl(effectiveBaseUrl);
    const pstnNumberReady = isTwilioOutboundConfigured(config);
    const clientOutboundReady = isTwilioClientOutboundConfigured({
      ...config,
      publicBaseUrl: effectiveBaseUrl,
    });

    res.json({
      status: "ok",
      station: "Station 9",
      llmMode: resolveActiveLlmMode(config),
      llmChain: resolveLlmChain(config),
      neuralTtsReady: Boolean(config.deepgramApiKey),
      ttsWarmupReady: ttsWarmupState.ready,
      ttsWarmupCached: ttsWarmupState.cached,
      ttsWarmupTotal: ttsWarmupState.total,
      ttsWarmupInProgress: ttsWarmupState.inProgress,
      twilioTtsProvider: config.twilioTtsProvider,
      twilioVoiceConfigured: voiceSdkReady,
      twilioOutboundConfigured: pstnNumberReady,
      twilioPhoneNumber: config.twilioPhoneNumber || null,
      twilioReady: {
        voiceSdkReady,
        voiceSdkLiveReady: voiceSdkReady && publicTunnelReady,
        pstnNumberReady,
        clientOutboundReady,
        publicTunnelReady,
        signatureValidationEnabled: config.twilioValidateSignature,
        conversationRelayPath: "/ws/conversation-relay",
      },
      sessionsTracked: store.list().length,
    });
  });

  // 网页端真人神经语音合成代理（Deepgram Aura-2 / Aura-1 自动平滑回退 + 内存 LRU 缓存）
  app.post("/api/tts", async (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    const rawLine = Number(req.body?.lineId);
    if (![1, 2, 3, 4].includes(rawLine)) {
      res.status(400).json({ ok: false, error: "Invalid lineId (expected 1-4)" });
      return;
    }

    const result = await synthesizeNeuralSpeech(
      config,
      { text, lineId: rawLine as LineId },
      { fetchImpl: options?.fetchImpl, cache: ttsCache }
    );

    if (!result.ok) {
      res.status(result.status).json({
        ok: false,
        engine: "fallback",
        reason: result.reason,
      });
      return;
    }

    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Voice-Engine", "neural");
    res.setHeader("X-Voice-Cache", result.cacheHit ? "hit" : "miss");
    res.status(200).send(result.audio);
  });

  // 创建或获取持久化会话（按浏览器访客 sessionId 严格隔离，支持 forceNew 一键干净开新局）
  app.post("/api/session", (req, res) => {
    const forceNew = Boolean(req.body?.forceNew);
    const requestedId =
      !forceNew && typeof req.body?.sessionId === "string"
        ? req.body.sessionId.trim()
        : "";
    const rawCallerId =
      typeof req.body?.callerId === "string" ? req.body.callerId.trim() : "";

    let session = requestedId ? store.get(requestedId) : undefined;
    if (!session) {
      session = createNewSession(
        requestedId || undefined,
        rawCallerId || (requestedId ? `web:${requestedId}` : undefined)
      );
      if (!rawCallerId) {
        session.callerId = `web:${session.sessionId}`;
      }
      store.save(session);
    }
    res.json({ session });
  });

  app.get("/api/session/:sessionId", (req, res) => {
    const session = store.get(req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    res.json({ session });
  });

  app.post("/api/session/:sessionId/reset", (req, res) => {
    const sessionId = req.params.sessionId;
    const existing = store.get(sessionId);
    const fresh = createNewSession(sessionId, existing?.callerId || "local-operator");
    store.save(fresh);
    telemetry.broadcast({
      type: "state_sync",
      sessionId: fresh.sessionId,
      timestamp: new Date().toISOString(),
      payload: { session: fresh },
    });
    res.json({ session: fresh });
  });

  // Twilio Voice JS SDK Token 签发接口（无凭证时返回 simulator 模式；反向代理下自动识别公网 HTTPS）
  app.post("/api/voice-token", (req, res) => {
    const identity =
      typeof req.body?.identity === "string" ? req.body.identity : undefined;
    const sessionId =
      typeof req.body?.sessionId === "string" ? req.body.sessionId : undefined;
    const effectiveBaseUrl = resolveEffectiveBaseUrl(req, config);
    const result = issueVoiceToken(config, identity, sessionId, effectiveBaseUrl);
    res.json(result);
  });

  // 主动回拨触发接口（支持 client:operator-<sessionId> 零漫游费软电话回拨 + E.164 手机号外呼）
  app.post("/api/outbound-call", async (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
    const to = typeof req.body?.to === "string" ? req.body.to.trim() : undefined;
    const clientIdentity =
      typeof req.body?.clientIdentity === "string"
        ? req.body.clientIdentity.trim()
        : undefined;
    const npcId =
      typeof req.body?.npcId === "string"
        ? (req.body.npcId.trim() as NpcId)
        : undefined;
    const triggerLocalOnly = Boolean(req.body?.localOnly);

    let session = sessionId ? store.get(sessionId) : undefined;
    if (!session) {
      session = createNewSession(sessionId || undefined, to || "local-operator");
      store.save(session);
    }

    const ipKey =
      (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ||
      req.socket.remoteAddress ||
      "local";

    const effectiveBaseUrl = resolveEffectiveBaseUrl(req, config);
    const outcome = await executeOutboundCallback(
      { ...config, publicBaseUrl: effectiveBaseUrl },
      rateLimiter,
      {
        session,
        to,
        clientIdentity,
        npcId,
        ipKey,
        triggerLocalOnly,
      },
      options?.fetchImpl
    );

    if (outcome.ok && outcome.callbackPlan) {
      store.save(session);
      telemetry.broadcast({
        type: "callback_ready",
        sessionId: session.sessionId,
        timestamp: new Date().toISOString(),
        payload: { callbackPlan: outcome.callbackPlan },
      });
      telemetry.broadcast({
        type: "state_sync",
        sessionId: session.sessionId,
        timestamp: new Date().toISOString(),
        payload: { session },
      });
    }

    res.status(outcome.status).json(outcome);
  });

  const verifyTwilioSignature = createTwilioSignatureMiddleware(config);

  // Twilio 呼入语音 Webhook：返回标准 ConversationRelay TwiML
  const handleVoiceTwiml = (req: express.Request, res: express.Response) => {
    const sessionId =
      (req.query.sessionId as string) ||
      (req.body?.sessionId as string) ||
      undefined;
    const callerId =
      (req.body?.callerId as string) ||
      (req.body?.From as string) ||
      (req.query.callerId as string) ||
      undefined;
    const rawLine = Number(req.query.lineId || req.body?.lineId || 1);
    const lineId = ([1, 2, 3, 4].includes(rawLine) ? rawLine : 1) as LineId;

    const baseUrl = resolveEffectiveBaseUrl(req, config);

    const xml = buildVoiceTwiml(config, {
      baseUrl,
      sessionId,
      callerId,
      lineId,
    });
    res.type("text/xml").send(xml);
  };

  app.post("/twiml/voice", verifyTwilioSignature, handleVoiceTwiml);
  app.get("/twiml/voice", verifyTwilioSignature, handleVoiceTwiml);

  // Twilio 主动回拨 Webhook：直接以追责 NPC 声线与开场白接通
  const handleOutboundTwiml = (req: express.Request, res: express.Response) => {
    const sessionId =
      (req.query.sessionId as string) ||
      (req.body?.sessionId as string) ||
      "default-outbound";
    const session = store.get(sessionId);
    const npcId = (
      (req.query.npcId as string) ||
      (req.body?.npcId as string) ||
      session?.pendingCallback?.npcId ||
      "vance"
    ) as NpcId;

    const baseUrl = resolveEffectiveBaseUrl(req, config);

    const xml = buildOutboundTwiml(config, {
      baseUrl,
      sessionId,
      npcId,
      openingLine: session?.pendingCallback?.openingLine,
    });
    res.type("text/xml").send(xml);
  };

  app.post("/twiml/outbound", verifyTwilioSignature, handleOutboundTwiml);
  app.get("/twiml/outbound", verifyTwilioSignature, handleOutboundTwiml);

  // 托管前端生产构建产物（dist/web）
  const staticDir =
    options?.staticDir || path.resolve(process.cwd(), "dist/web");
  if (fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get("*", (req, res, next) => {
      if (
        req.path.startsWith("/api/") ||
        req.path.startsWith("/twiml/") ||
        req.path.startsWith("/ws/")
      ) {
        next();
        return;
      }
      res.sendFile(path.join(staticDir, "index.html"));
    });
  }

  const server = http.createServer(app);
  const relayWss = new WebSocketServer({ noServer: true });
  const telemetryWss = new WebSocketServer({ noServer: true });

  relayWss.on("connection", (ws, request) => {
    const url = new URL(request.url || "/", "http://localhost");
    const sessionId = url.searchParams.get("sessionId") || undefined;
    attachConversationRelaySocket(ws, config, store, telemetry, sessionId);
  });

  telemetryWss.on("connection", (ws, request) => {
    const url = new URL(request.url || "/", "http://localhost");
    const sessionId = url.searchParams.get("sessionId") || undefined;
    telemetry.subscribe(ws, sessionId);
    if (sessionId) {
      const existing = store.get(sessionId);
      if (existing) {
        ws.send(
          JSON.stringify({
            type: "state_sync",
            sessionId: existing.sessionId,
            timestamp: new Date().toISOString(),
            payload: { session: existing },
          })
        );
      }
    }
  });

  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url || "/", "http://localhost");
    if (url.pathname === "/ws/conversation-relay") {
      relayWss.handleUpgrade(request, socket, head, (ws) => {
        relayWss.emit("connection", ws, request);
      });
    } else if (url.pathname === "/ws/telemetry") {
      telemetryWss.handleUpgrade(request, socket, head, (ws) => {
        telemetryWss.emit("connection", ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  const close = async (): Promise<void> => {
    warmupAbortController.abort();
    for (const client of relayWss.clients) client.terminate();
    for (const client of telemetryWss.clients) client.terminate();
    relayWss.close();
    telemetryWss.close();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  };

  return { app, server, config, store, telemetry, ttsWarmupPromise, close };
}
