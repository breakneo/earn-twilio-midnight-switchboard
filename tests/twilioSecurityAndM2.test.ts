import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createSwitchboardServer } from "../server/app.js";
import type { SwitchboardServer } from "../server/app.js";
import { loadConfig } from "../server/config.js";
import {
  computeTwilioSignature,
  validateTwilioSignature,
} from "../server/twilio/signature.js";
import { buildVoiceTwiml } from "../server/twilio/twiml.js";

describe("M2 Twilio Security, VoiceGrant JWT, Client Outbound & Keychain Launcher", () => {
  const servers: SwitchboardServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()?.close();
    }
  });

  async function boot(
    customConfig?: Parameters<typeof createSwitchboardServer>[0],
    fetchImpl?: typeof fetch
  ) {
    const srv = createSwitchboardServer(customConfig, {
      storePath: null,
      fetchImpl,
    });
    servers.push(srv);
    await new Promise<void>((resolve) => srv.server.listen(0, resolve));
    const port = (srv.server.address() as AddressInfo).port;
    return { srv, baseUrl: `http://127.0.0.1:${port}` };
  }

  it("verifies X-Twilio-Signature (HMAC-SHA1) strictly when enabled on /twiml/* webhooks", async () => {
    const authToken = "twilio_test_auth_secret_token";
    const publicBase = "https://station9.example.com";

    // Unit verification of signature helper
    const url = `${publicBase}/twiml/voice`;
    const params = { CallSid: "CA999", From: "+14155550199", lineId: "1" };
    const sig = computeTwilioSignature(authToken, url, params);
    expect(validateTwilioSignature(authToken, sig, url, params)).toBe(true);
    expect(validateTwilioSignature(authToken, "invalid-sig", url, params)).toBe(false);

    // Server enforcement test
    const { baseUrl } = await boot({
      publicBaseUrl: publicBase,
      twilioAuthToken: authToken,
      twilioValidateSignature: true,
    });

    // Missing header -> 403
    const rejectedMissing = await fetch(`${baseUrl}/twiml/voice`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
    });
    expect(rejectedMissing.status).toBe(403);

    // Forged header -> 403
    const rejectedForged = await fetch(`${baseUrl}/twiml/voice`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Twilio-Signature": "ZmFrZXNpZw==",
      },
      body: new URLSearchParams(params).toString(),
    });
    expect(rejectedForged.status).toBe(403);

    // Valid signature -> 200 TwiML
    const accepted = await fetch(`${baseUrl}/twiml/voice`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Twilio-Signature": sig,
      },
      body: new URLSearchParams(params).toString(),
    });
    expect(accepted.status).toBe(200);
    const xml = await accepted.text();
    expect(xml).toContain("<ConversationRelay");
  });

  it("issues full VoiceGrant JWT (incomingAllow + outgoingApplicationSid) and reports sanitized health", async () => {
    const secret = "test_secret_never_leaked_999";
    const { baseUrl } = await boot({
      publicBaseUrl: "https://switchboard.example.com",
      geminiApiKey: "gem_secret_never_leaked",
      groqApiKey: "gsk_secret_never_leaked",
      twilioAccountSid: "AC1234567890abcdef1234567890abcdef",
      twilioAuthToken: "auth_secret_never_leaked",
      twilioApiKey: "SK1234567890abcdef1234567890abcdef",
      twilioApiSecret: secret,
      twilioTwimlAppSid: "AP1234567890abcdef1234567890abcdef",
      twilioPhoneNumber: "",
    });

    // 1. /api/health returns llmChain + twilioReady with ZERO leaked secrets
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const healthText = await healthRes.text();
    expect(healthRes.status).toBe(200);
    expect(healthText).not.toContain("gem_secret");
    expect(healthText).not.toContain("gsk_secret");
    expect(healthText).not.toContain("auth_secret");
    expect(healthText).not.toContain(secret);

    const health = JSON.parse(healthText) as {
      llmMode: string;
      llmChain: string[];
      twilioReady: {
        voiceSdkReady: boolean;
        voiceSdkLiveReady: boolean;
        pstnNumberReady: boolean;
        clientOutboundReady: boolean;
        conversationRelayPath: string;
      };
    };
    expect(health.llmMode).toBe("gemini");
    expect(health.llmChain).toEqual(["gemini", "groq", "scripted"]);
    expect(health.twilioReady.voiceSdkReady).toBe(true);
    expect(health.twilioReady.voiceSdkLiveReady).toBe(true);
    expect(health.twilioReady.pstnNumberReady).toBe(false);
    expect(health.twilioReady.clientOutboundReady).toBe(true);
    expect(health.twilioReady.conversationRelayPath).toBe("/ws/conversation-relay");

    // 2. /api/voice-token binds operator-<sessionId> and includes incoming + outgoing VoiceGrant
    const tokenRes = await fetch(`${baseUrl}/api/voice-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "st9_abc123" }),
    });
    const tokenJson = (await tokenRes.json()) as {
      mode: string;
      liveVoiceReady: boolean;
      identity: string;
      token: string;
    };
    expect(tokenJson.mode).toBe("twilio");
    expect(tokenJson.liveVoiceReady).toBe(true);
    expect(tokenJson.identity).toBe("operator-st9_abc123");

    const [h, p, s] = tokenJson.token.split(".");
    const header = JSON.parse(Buffer.from(h, "base64url").toString("utf-8")) as {
      typ: string;
      alg: string;
      cty: string;
    };
    expect(header).toEqual({ typ: "JWT", alg: "HS256", cty: "twilio-fpa;v=1" });

    const payload = JSON.parse(Buffer.from(p, "base64url").toString("utf-8")) as {
      grants: {
        identity: string;
        voice: {
          incoming: { allow: boolean };
          outgoing: { application_sid: string };
        };
      };
    };
    expect(payload.grants.identity).toBe("operator-st9_abc123");
    expect(payload.grants.voice.incoming.allow).toBe(true);
    expect(payload.grants.voice.outgoing.application_sid).toBe(
      "AP1234567890abcdef1234567890abcdef"
    );

    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(`${h}.${p}`)
      .digest("base64url");
    expect(s).toBe(expectedSig);
  });

  it("supports zero-roaming Twilio outbound callbacks to browser client:operator-<sessionId> without PSTN number", async () => {
    const sentBodies: string[] = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      sentBodies.push(String(init?.body || ""));
      return new Response(JSON.stringify({ sid: "CA_CLIENT_CALLBACK_01" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    };

    const { baseUrl } = await boot(
      {
        publicBaseUrl: "https://switchboard.example.com",
        twilioAccountSid: "AC11111111111111111111111111111111",
        twilioAuthToken: "auth_token_test",
        twilioPhoneNumber: "",
      },
      mockFetch
    );

    const res = await fetch(`${baseUrl}/api/outbound-call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "st9_desk42",
        clientIdentity: "operator-st9_desk42",
        npcId: "kai",
      }),
    });
    const json = (await res.json()) as {
      ok: boolean;
      mode: string;
      targetType: string;
      callSid: string;
    };
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.mode).toBe("twilio");
    expect(json.targetType).toBe("client");
    expect(json.callSid).toBe("CA_CLIENT_CALLBACK_01");
    expect(sentBodies[0]).toContain("To=client%3Aoperator-st9_desk42");
    expect(sentBodies[0]).toContain("From=client%3Astation9-switchboard");
  });

  it("includes 4 distinct NPC <Language> voice profiles in ConversationRelay TwiML for Google and ElevenLabs", () => {
    const googleCfg = loadConfig({
      PUBLIC_BASE_URL: "https://switchboard.example.com",
      TWILIO_TTS_PROVIDER: "Google",
    });
    const googleXml = buildVoiceTwiml(googleCfg, { sessionId: "s1", lineId: 1 });
    expect(googleXml).toContain('<Language code="en-US"');
    expect(googleXml).toContain('<Language code="en-AU"');
    expect(googleXml).toContain('<Language code="en-IN"');
    expect(googleXml).toContain('<Language code="en-GB"');

    const elevenCfg = loadConfig({
      PUBLIC_BASE_URL: "https://switchboard.example.com",
      TWILIO_TTS_PROVIDER: "ElevenLabs",
    });
    const elevenXml = buildVoiceTwiml(elevenCfg, { sessionId: "s1", lineId: 2 });
    expect(elevenXml).toContain('ttsProvider="ElevenLabs"');
    expect(elevenXml).toContain("EXAVITQu4vr4xnSDxMaL");
  });

  it("Keychain launcher script skips printing secret values and respects explicit env overrides", () => {
    const scriptPath = path.resolve(process.cwd(), "scripts/start-with-keychain.sh");
    const sentinel = "OVERRIDE_VALUE_DO_NOT_ECHO_XYZ";
    const output = execFileSync("bash", [scriptPath, "--check"], {
      env: {
        ...process.env,
        GEMINI_API_KEY: sentinel,
        PUBLIC_BASE_URL: "https://example.trycloudflare.com",
      },
      encoding: "utf-8",
    });

    expect(output).toContain("GEMINI_API_KEY=configured");
    expect(output).toContain("PUBLIC_BASE_URL=configured");
    expect(output).not.toContain(sentinel);
  });
});
