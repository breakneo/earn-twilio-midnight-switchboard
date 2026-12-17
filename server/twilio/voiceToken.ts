import crypto from "node:crypto";
import type { AppConfig } from "../config.js";
import { isPublicHttpsUrl, isTwilioVoiceTokenConfigured } from "../config.js";

export interface VoiceTokenResult {
  mode: "twilio" | "simulator";
  configured: boolean;
  publicTunnelReady: boolean;
  liveVoiceReady: boolean;
  identity: string;
  token?: string;
  expiresInSeconds?: number;
  phoneNumber?: string;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf-8") : input;
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function sanitizeIdentity(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
}

/**
 * 签发符合 Twilio Voice JS SDK 标准的 Access Token JWT (HS256)。
 * - 含 VoiceGrant: outgoingApplicationSid (TWILIO_TWIML_APP_SID) + incomingAllow: true
 * - identity 优先使用传入值，否则绑定为 operator-<sessionId>
 * - 未配置凭证时降级返回 simulator 模式供伴随台无缝运行
 */
export function issueVoiceToken(
  config: AppConfig,
  rawIdentity?: string,
  sessionId?: string,
  effectiveBaseUrl?: string
): VoiceTokenResult {
  const fallbackIdentity = sessionId
    ? `operator-${sessionId}`
    : `operator-${crypto.randomUUID().slice(0, 6)}`;
  const identity =
    sanitizeIdentity(rawIdentity || fallbackIdentity) || "operator-station9";

  const configured = isTwilioVoiceTokenConfigured(config);
  const publicTunnelReady = isPublicHttpsUrl(
    effectiveBaseUrl || config.publicBaseUrl
  );
  const liveVoiceReady = configured && publicTunnelReady;

  if (!configured) {
    return {
      mode: "simulator",
      configured: false,
      publicTunnelReady,
      liveVoiceReady: false,
      identity,
      phoneNumber: config.twilioPhoneNumber || undefined,
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = 3600;
  const header = {
    typ: "JWT",
    alg: "HS256",
    cty: "twilio-fpa;v=1",
  };
  const payload = {
    jti: `${config.twilioApiKey}-${nowSec}-${crypto.randomUUID().slice(0, 8)}`,
    iss: config.twilioApiKey,
    sub: config.twilioAccountSid,
    iat: nowSec,
    nbf: nowSec,
    exp: nowSec + ttlSec,
    grants: {
      identity,
      voice: {
        incoming: { allow: true },
        outgoing: {
          application_sid: config.twilioTwimlAppSid,
        },
      },
    },
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac("sha256", config.twilioApiSecret)
    .update(signingInput)
    .digest();

  const token = `${signingInput}.${base64UrlEncode(signature)}`;

  return {
    mode: "twilio",
    configured: true,
    publicTunnelReady,
    liveVoiceReady,
    identity,
    token,
    expiresInSeconds: ttlSec,
    phoneNumber: config.twilioPhoneNumber || undefined,
  };
}
