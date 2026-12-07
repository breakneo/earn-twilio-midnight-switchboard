import type { CallbackPlan, NpcId, SessionState } from "../../shared/types.js";
import type { AppConfig } from "../config.js";
import { isTwilioOutboundConfigured } from "../config.js";
import { planCallbackOnDisconnect } from "../game/engine.js";
import { NPC_BY_ID } from "../game/npcs.js";

const E164_REGEX = /^\+[1-9]\d{6,14}$/;

export function isValidE164(phone: string): boolean {
  return E164_REGEX.test(phone.trim());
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

    // 清理过期记录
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
  npcId?: NpcId;
  ipKey: string;
  triggerLocalOnly?: boolean;
}

export interface OutboundCallOutcome {
  ok: boolean;
  status: number;
  mode: "twilio" | "local";
  callSid?: string;
  callbackPlan?: CallbackPlan;
  message: string;
  retryAfterSeconds?: number;
}

/**
 * 发起 NPC 主动回拨：
 * - 若带手机号且已配 Twilio 凭证：校验 E.164 + 白名单 + 限流，调用 Twilio REST Calls API 发起真电话外呼。
 * - 若未配 Twilio 凭证或请求本地演练：校验限流（若提供号码仍校验 E.164），生成本地总机振铃回拨任务。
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
      mode: isTwilioOutboundConfigured(config) ? "twilio" : "local",
      message: "Outbound callback rate limit exceeded. Please wait before retrying.",
      retryAfterSeconds: rate.retryAfterSeconds,
    };
  }

  const trimmedTo = (req.to || "").trim();
  const twilioReady = isTwilioOutboundConfigured(config) && !req.triggerLocalOnly;

  // 若传入了手机号，无论本地或真机模式均严格校验 E.164 格式与可选白名单
  if (trimmedTo) {
    if (!isValidE164(trimmedTo)) {
      return {
        ok: false,
        status: 400,
        mode: twilioReady ? "twilio" : "local",
        message: "Phone number must be valid E.164 format (e.g. +14155550199).",
      };
    }
    if (
      config.outboundAllowlist.length > 0 &&
      !config.outboundAllowlist.includes(trimmedTo)
    ) {
      return {
        ok: false,
        status: 403,
        mode: twilioReady ? "twilio" : "local",
        message: "Destination number is not permitted by OUTBOUND_ALLOWLIST.",
      };
    }
  }

  // 生成或覆写回拨计划
  const plan =
    req.session.pendingCallback ||
    planCallbackOnDisconnect(req.session, twilioReady ? "twilio" : "local");

  if (req.npcId && NPC_BY_ID[req.npcId]) {
    const profile = NPC_BY_ID[req.npcId];
    plan.npcId = profile.npcId;
    plan.lineId = profile.lineId;
    plan.npcName = profile.name;
  }
  plan.mode = twilioReady ? "twilio" : "local";
  plan.triggered = true;
  req.session.pendingCallback = plan;

  if (!twilioReady) {
    return {
      ok: true,
      status: 200,
      mode: "local",
      callbackPlan: plan,
      message: trimmedTo
        ? "Live phone trunk is not configured yet—routing callback directly to your Station 9 console."
        : "Incoming Station 9 callback dispatched to your operator console.",
    };
  }

  if (!trimmedTo) {
    return {
      ok: false,
      status: 400,
      mode: "twilio",
      message: "Destination phone number (E.164) is required for live outbound calls.",
    };
  }

  // 真实 Twilio REST API 发起外呼
  const callbackUrl = new URL("/twiml/outbound", config.publicBaseUrl);
  callbackUrl.searchParams.set("sessionId", req.session.sessionId);
  callbackUrl.searchParams.set("npcId", plan.npcId);

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
    config.twilioAccountSid
  )}/Calls.json`;

  const body = new URLSearchParams({
    To: trimmedTo,
    From: config.twilioPhoneNumber,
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
    callSid: data.sid,
    callbackPlan: plan,
    message: `Outbound callback initiated from ${plan.npcName}.`,
  };
}
