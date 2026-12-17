import type { CallbackPlan, NpcId, SessionState } from "../../shared/types.js";
import type { AppConfig } from "../config.js";
import {
  isTwilioClientOutboundConfigured,
  isTwilioOutboundConfigured,
} from "../config.js";
import { planCallbackOnDisconnect } from "../game/engine.js";
import { NPC_BY_ID } from "../game/npcs.js";

const E164_REGEX = /^\+[1-9]\d{6,14}$/;
const CLIENT_URI_REGEX = /^client:[a-zA-Z0-9_-]{1,64}$/;

export function isValidE164(phone: string): boolean {
  return E164_REGEX.test(phone.trim());
}

export function isValidTwilioClientUri(target: string): boolean {
  return CLIENT_URI_REGEX.test(target.trim());
}

/**
 * 滑动窗口频率限制器（同时约束单 IP 与全局每分钟外呼次数，遵循 Twilio Anti-Fraud 最佳实践）
 */
export class OutboundRateLimiter {
  private readonly hitsByKey = new Map<string, number[]>();
  private readonly globalHits: number[] = [];

  constructor(private readonly maxPerMinute: number) {}

  checkAndConsume(ipKey: string, nowMs = Date.now()): {
    allowed: boolean;
    retryAfterSeconds?: number;
  } {
    const windowStart = nowMs - 60_000;

    while (this.globalHits.length > 0 && this.globalHits[0] <= windowStart) {
      this.globalHits.shift();
    }
    const perIp = (this.hitsByKey.get(ipKey) || []).filter(
      (ts) => ts > windowStart
    );

    const globalCap = Math.max(this.maxPerMinute * 2, this.maxPerMinute);
    if (perIp.length >= this.maxPerMinute || this.globalHits.length >= globalCap) {
      const oldest = perIp[0] || this.globalHits[0] || nowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + 60_000 - nowMs) / 1000)
      );
      this.hitsByKey.set(ipKey, perIp);
      return { allowed: false, retryAfterSeconds };
    }

    perIp.push(nowMs);
    this.hitsByKey.set(ipKey, perIp);
    this.globalHits.push(nowMs);
    return { allowed: true };
  }
}

export interface OutboundCallRequest {
  session: SessionState;
  to?: string;
  clientIdentity?: string;
  npcId?: NpcId;
  ipKey: string;
  triggerLocalOnly?: boolean;
}

export interface OutboundCallOutcome {
  ok: boolean;
  status: number;
  mode: "twilio" | "local";
  targetType?: "client" | "pstn" | "local";
  callSid?: string;
  callbackPlan?: CallbackPlan;
  message: string;
  retryAfterSeconds?: number;
}

/**
 * 发起 NPC 主动回拨（支持双通道真实 Twilio 外呼 + 本地总机演练）：
 * 1. 浏览器软电话回拨（client:operator-<sessionId>）：零国际漫游费，配置 AccountSid + AuthToken + 公网 HTTPS 即可发起真语音回拨；
 * 2. 真实 E.164 手机号外呼：严格校验 E.164 + 白名单 + 限流，需配置 TWILIO_PHONE_NUMBER；
 * 3. 无凭证或本地演练：平滑路由至本地复古总机振铃回拨。
 */
export async function executeOutboundCallback(
  config: AppConfig,
  limiter: OutboundRateLimiter,
  req: OutboundCallRequest,
  fetchImpl: typeof fetch = fetch
): Promise<OutboundCallOutcome> {
  const rate = limiter.checkAndConsume(req.ipKey);
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      mode:
        isTwilioOutboundConfigured(config) || isTwilioClientOutboundConfigured(config)
          ? "twilio"
          : "local",
      message: "Outbound callback rate limit exceeded. Please wait before retrying.",
      retryAfterSeconds: rate.retryAfterSeconds,
    };
  }

  const rawTo = (req.to || "").trim();
  const rawClientIdentity = (req.clientIdentity || "").trim();
  const normalizedTarget =
    rawTo ||
    (rawClientIdentity
      ? rawClientIdentity.startsWith("client:")
        ? rawClientIdentity
        : `client:${rawClientIdentity}`
      : "");

  const isClientTarget = normalizedTarget.startsWith("client:");
  const pstnReady = isTwilioOutboundConfigured(config) && !req.triggerLocalOnly;
  const clientReady =
    isTwilioClientOutboundConfigured(config) && !req.triggerLocalOnly;

  // 严格校验目标格式（client:<identity> 或 E.164 号码）
  if (normalizedTarget) {
    if (isClientTarget) {
      if (!isValidTwilioClientUri(normalizedTarget)) {
        return {
          ok: false,
          status: 400,
          mode: clientReady ? "twilio" : "local",
          message: "Invalid browser handset identity format (expected client:<id>).",
        };
      }
    } else {
      if (!isValidE164(normalizedTarget)) {
        return {
          ok: false,
          status: 400,
          mode: pstnReady ? "twilio" : "local",
          message: "Phone number must be valid E.164 format (e.g. +14155550199).",
        };
      }
      if (
        config.outboundAllowlist.length > 0 &&
        !config.outboundAllowlist.includes(normalizedTarget)
      ) {
        return {
          ok: false,
          status: 403,
          mode: pstnReady ? "twilio" : "local",
          message: "Destination number is not permitted by OUTBOUND_ALLOWLIST.",
        };
      }
    }
  }

  const shouldUseTwilio = isClientTarget ? clientReady : pstnReady;

  const plan =
    req.session.pendingCallback ||
    planCallbackOnDisconnect(req.session, shouldUseTwilio ? "twilio" : "local");

  if (req.npcId && NPC_BY_ID[req.npcId]) {
    const profile = NPC_BY_ID[req.npcId];
    plan.npcId = profile.npcId;
    plan.lineId = profile.lineId;
    plan.npcName = profile.name;
  }
  plan.mode = shouldUseTwilio ? "twilio" : "local";
  plan.triggered = true;
  req.session.pendingCallback = plan;

  if (!shouldUseTwilio) {
    return {
      ok: true,
      status: 200,
      mode: "local",
      targetType: "local",
      callbackPlan: plan,
      message: normalizedTarget
        ? "Live phone trunk is not active yet—routing callback directly to your Station 9 console."
        : "Incoming Station 9 callback dispatched to your operator console.",
    };
  }

  if (!normalizedTarget) {
    return {
      ok: false,
      status: 400,
      mode: "twilio",
      message:
        "Destination phone number (E.164) or browser handset identity is required for live outbound calls.",
    };
  }

  const callbackUrl = new URL("/twiml/outbound", config.publicBaseUrl);
  callbackUrl.searchParams.set("sessionId", req.session.sessionId);
  callbackUrl.searchParams.set("npcId", plan.npcId);

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
    config.twilioAccountSid
  )}/Calls.json`;

  // 呼叫浏览器软电话 client:... 时可直接使用号码或 client:station9-switchboard，免 PSTN 费用
  const fromCallerId = isClientTarget
    ? config.twilioPhoneNumber || "client:station9-switchboard"
    : config.twilioPhoneNumber;

  const body = new URLSearchParams({
    To: normalizedTarget,
    From: fromCallerId,
    Url: callbackUrl.toString(),
    Method: "POST",
  });

  const authHeader = Buffer.from(
    `${config.twilioAccountSid}:${config.twilioAuthToken}`
  ).toString("base64");

  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Basic ${authHeader}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    return {
      ok: false,
      status: 502,
      mode: "twilio",
      message: `Twilio outbound call failed (${res.status}): ${errText.slice(0, 180)}`,
    };
  }

  const data = (await res.json()) as { sid?: string };
  return {
    ok: true,
    status: 200,
    mode: "twilio",
    targetType: isClientTarget ? "client" : "pstn",
    callSid: data.sid,
    callbackPlan: plan,
    message: isClientTarget
      ? `Live switchboard callback ringing your browser handset from ${plan.npcName}.`
      : `Outbound callback initiated from ${plan.npcName}.`,
  };
}
