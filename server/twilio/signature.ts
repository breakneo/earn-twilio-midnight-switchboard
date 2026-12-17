import crypto from "node:crypto";
import type express from "express";
import type { AppConfig } from "../config.js";
import { isPublicHttpsUrl } from "../config.js";

/**
 * 按 Twilio 官方规范计算 X-Twilio-Signature (HMAC-SHA1 + Base64)：
 * URL 原文 + 按字典序排序的 POST 表单 key/value 拼接串。
 */
export function computeTwilioSignature(
  authToken: string,
  url: string,
  params?: Record<string, unknown>
): string {
  let payload = url;
  if (params && typeof params === "object") {
    const keys = Object.keys(params).sort();
    for (const key of keys) {
      const value = params[key];
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const item of value) {
          payload += `${key}${String(item)}`;
        }
      } else {
        payload += `${key}${String(value)}`;
      }
    }
  }

  return crypto
    .createHmac("sha1", authToken)
    .update(payload, "utf-8")
    .digest("base64");
}

/**
 * 使用常量时间比对校验 X-Twilio-Signature，防止时序侧信道攻击
 */
export function validateTwilioSignature(
  authToken: string,
  signatureHeader: string | undefined,
  url: string,
  params?: Record<string, unknown>
): boolean {
  if (!authToken || !signatureHeader) return false;
  const expected = computeTwilioSignature(authToken, url, params);
  const expectedBuf = Buffer.from(expected, "utf-8");
  const actualBuf = Buffer.from(signatureHeader.trim(), "utf-8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function buildCanonicalWebhookUrl(
  req: express.Request,
  config: AppConfig
): string {
  if (isPublicHttpsUrl(config.publicBaseUrl)) {
    return `${config.publicBaseUrl}${req.originalUrl}`;
  }
  const proto = (req.get("x-forwarded-proto") || req.protocol || "http")
    .split(",")[0]
    .trim();
  const host = (req.get("x-forwarded-host") || req.get("host") || "localhost")
    .split(",")[0]
    .trim();
  return `${proto}://${host}${req.originalUrl}`;
}

/**
 * 可选 Twilio Webhook 验签中间件：
 * - 开发环境默认关闭（TWILIO_VALIDATE_SIGNATURE=false）；
 * - 生产公网开启（TWILIO_VALIDATE_SIGNATURE=true）后强制校验 HMAC-SHA1 签名。
 */
export function createTwilioSignatureMiddleware(
  config: AppConfig
): express.RequestHandler {
  return (req, res, next) => {
    if (!config.twilioValidateSignature) {
      next();
      return;
    }

    const signature = req.get("x-twilio-signature");
    const url = buildCanonicalWebhookUrl(req, config);
    const params =
      req.method.toUpperCase() === "POST"
        ? (req.body as Record<string, unknown> | undefined)
        : undefined;

    if (!validateTwilioSignature(config.twilioAuthToken, signature, url, params)) {
      res.status(403).type("text/plain").send("Invalid Twilio signature");
      return;
    }

    next();
  };
}
