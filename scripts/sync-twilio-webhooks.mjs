#!/usr/bin/env node
/**
 * Midnight Switchboard — Twilio Webhook Synchronizer
 *
 * Updates the configured TwiML Application's VoiceUrl (and optional Twilio
 * Incoming Phone Number VoiceUrl) to `${PUBLIC_BASE_URL}/twiml/voice`.
 *
 * Requires an explicit public HTTPS PUBLIC_BASE_URL to prevent accidentally
 * overwriting live webhooks with localhost.
 *
 * Usage:
 *   PUBLIC_BASE_URL=https://your-tunnel.example.com npm run twilio:sync-webhooks
 *   PUBLIC_BASE_URL=https://your-tunnel.example.com bash scripts/start-with-keychain.sh node scripts/sync-twilio-webhooks.mjs --dry-run
 */

import dotenv from "dotenv";

dotenv.config();

const isDryRun = process.argv.includes("--dry-run");

function isValidPublicHttps(rawUrl) {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1") {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function twilioRequest(accountSid, authToken, path, options = {}) {
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}${path}`;
  const authHeader = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
  const res = await fetch(endpoint, {
    method: options.method || "GET",
    headers: {
      Authorization: `Basic ${authHeader}`,
      ...(options.body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: options.body ? new URLSearchParams(options.body).toString() : undefined,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Twilio REST API HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

async function main() {
  const publicBaseUrl = (process.env.PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  const accountSid = (process.env.TWILIO_ACCOUNT_SID || "").trim();
  const authToken = (process.env.TWILIO_AUTH_TOKEN || "").trim();
  const twimlAppSid = (process.env.TWILIO_TWIML_APP_SID || "").trim();
  const phoneNumber = (process.env.TWILIO_PHONE_NUMBER || "").trim();

  if (!isValidPublicHttps(publicBaseUrl)) {
    console.error(
      "[sync-twilio-webhooks] Explicit public HTTPS PUBLIC_BASE_URL is required (e.g. PUBLIC_BASE_URL=https://demo.trycloudflare.com)."
    );
    process.exit(1);
  }

  if (!accountSid || !authToken || !twimlAppSid) {
    console.error(
      "[sync-twilio-webhooks] Missing required Twilio credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_TWIML_APP_SID)."
    );
    process.exit(1);
  }

  const voiceUrl = `${publicBaseUrl}/twiml/voice`;
  console.log(`[sync-twilio-webhooks] Target VoiceUrl: ${voiceUrl}`);
  console.log(`[sync-twilio-webhooks] Mode: ${isDryRun ? "DRY RUN (no changes)" : "LIVE UPDATE"}`);

  if (isDryRun) {
    const appInfo = await twilioRequest(
      accountSid,
      authToken,
      `/Applications/${encodeURIComponent(twimlAppSid)}.json`
    );
    console.log(
      `[sync-twilio-webhooks] TwiML App "${appInfo.friendly_name || appInfo.sid}" current VoiceUrl: ${appInfo.voice_url || "(unset)"}`
    );
    if (phoneNumber) {
      console.log(
        `[sync-twilio-webhooks] Would also sync PSTN number VoiceUrl -> ${voiceUrl}`
      );
    } else {
      console.log(
        "[sync-twilio-webhooks] TWILIO_PHONE_NUMBER not set yet (browser Voice SDK softphone ready immediately; PSTN sync will activate once number is added)."
      );
    }
    return;
  }

  const updatedApp = await twilioRequest(
    accountSid,
    authToken,
    `/Applications/${encodeURIComponent(twimlAppSid)}.json`,
    {
      method: "POST",
      body: {
        VoiceUrl: voiceUrl,
        VoiceMethod: "POST",
      },
    }
  );
  console.log(
    `[sync-twilio-webhooks] Updated TwiML App "${updatedApp.friendly_name || updatedApp.sid}" -> VoiceUrl=${updatedApp.voice_url}`
  );

  if (phoneNumber) {
    const lookup = await twilioRequest(
      accountSid,
      authToken,
      `/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(phoneNumber)}`
    );
    const match = lookup.incoming_phone_numbers?.[0];
    if (!match?.sid) {
      console.warn(
        "[sync-twilio-webhooks] Configured TWILIO_PHONE_NUMBER was not found in Twilio IncomingPhoneNumbers; skipped PSTN webhook update."
      );
      return;
    }
    const updatedNum = await twilioRequest(
      accountSid,
      authToken,
      `/IncomingPhoneNumbers/${encodeURIComponent(match.sid)}.json`,
      {
        method: "POST",
        body: {
          VoiceUrl: voiceUrl,
          VoiceMethod: "POST",
        },
      }
    );
    console.log(
      `[sync-twilio-webhooks] Updated IncomingPhoneNumber (${updatedNum.sid}) -> VoiceUrl=${updatedNum.voice_url}`
    );
  } else {
    console.log(
      "[sync-twilio-webhooks] TWILIO_PHONE_NUMBER not configured yet; TwiML App synced for Voice JS SDK softphone."
    );
  }
}

main().catch((err) => {
  console.error(`[sync-twilio-webhooks] Failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
