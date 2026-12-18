import { execFileSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSwitchboardServer } from "../server/app.js";
import type { SwitchboardServer } from "../server/app.js";
import { loadConfig } from "../server/config.js";
import { NPC_PROFILES } from "../server/game/npcs.js";
import {
  MAX_TTS_TEXT_LENGTH,
  NeuralTtsLruCache,
  warmupOpeningGreetings,
} from "../server/tts/deepgram.js";

describe("M3 Deepgram Neural TTS Proxy, Fallback, LRU Cache & Render Reverse Proxy", () => {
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

  it("proxies Deepgram Aura-2 audio streams for all 4 lines and hits in-memory LRU cache on repeat requests", async () => {
    const calls: Array<{ url: string; auth: string | null; body: string }> = [];
    const fakeMp3 = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x11, 0x22]);

    const mockFetch: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        auth: headers.get("authorization"),
        body: String(init?.body || ""),
      });
      return new Response(fakeMp3, {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    };

    const secretKey = "dg_test_secret_never_expose";
    const { baseUrl } = await boot(
      { deepgramApiKey: secretKey },
      mockFetch
    );

    // Health reports neuralTtsReady=true and ElevenLabs default without leaking API key
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const healthRaw = await healthRes.text();
    expect(healthRaw).not.toContain(secretKey);
    const health = JSON.parse(healthRaw) as {
      neuralTtsReady: boolean;
      twilioTtsProvider: string;
    };
    expect(health.neuralTtsReady).toBe(true);
    expect(health.twilioTtsProvider).toBe("ElevenLabs");

    // Verify all 4 lines map to exact Aura-2 voice models
    const expectedModels: Record<1 | 2 | 3 | 4, string> = {
      1: "aura-2-orpheus-en",
      2: "aura-2-thalia-en",
      3: "aura-2-apollo-en",
      4: "aura-2-hyperion-en",
    };

    for (const lineId of [1, 2, 3, 4] as const) {
      const res = await fetch(`${baseUrl}/api/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lineId,
          text: `Line ${lineId} status check.`,
        }),
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("audio/mpeg");
      expect(res.headers.get("x-voice-engine")).toBe("neural");
      expect(res.headers.get("x-voice-cache")).toBe("miss");
      const bytes = Buffer.from(await res.arrayBuffer());
      expect(bytes.equals(fakeMp3)).toBe(true);
    }

    expect(calls).toHaveLength(4);
    expect(calls[0].url).toBe(
      `https://api.deepgram.com/v1/speak?model=${expectedModels[1]}&encoding=mp3`
    );
    expect(calls[1].url).toContain(`model=${expectedModels[2]}&encoding=mp3`);
    expect(calls[2].url).toContain(`model=${expectedModels[3]}&encoding=mp3`);
    expect(calls[3].url).toContain(`model=${expectedModels[4]}&encoding=mp3`);
    expect(calls[0].auth).toBe(`Token ${secretKey}`);

    // Repeat identical Line 1 request -> LRU cache hit, zero extra upstream calls
    const cachedRes = await fetch(`${baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lineId: 1,
        text: "Line 1 status check.",
      }),
    });
    expect(cachedRes.status).toBe(200);
    expect(cachedRes.headers.get("x-voice-engine")).toBe("neural");
    expect(cachedRes.headers.get("x-voice-cache")).toBe("hit");
    expect(calls).toHaveLength(4);
  });

  it("automatically falls back from aura-2-* to aura-* v1 voice when Aura-2 returns 400 or 404", async () => {
    const requestedUrls: string[] = [];
    const v1Mp3 = Buffer.from([0xff, 0xfb, 0x90, 0x00, 0xaa, 0xbb]);

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("aura-2-")) {
        return new Response(JSON.stringify({ err_msg: "Model not found" }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(v1Mp3, {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    };

    const { baseUrl } = await boot(
      { deepgramApiKey: "dg_fallback_test_key" },
      mockFetch
    );

    const res = await fetch(`${baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lineId: 2,
        text: "Operator, Elena Rostova on Line Two.",
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("x-voice-engine")).toBe("neural");
    const audio = Buffer.from(await res.arrayBuffer());
    expect(audio.equals(v1Mp3)).toBe(true);
    expect(requestedUrls).toEqual([
      "https://api.deepgram.com/v1/speak?model=aura-2-thalia-en&encoding=mp3",
      "https://api.deepgram.com/v1/speak?model=aura-asteria-en&encoding=mp3",
    ]);
  });

  it("enforces text length cap, validates input, and degrades cleanly when DEEPGRAM_API_KEY is unset or upstream fails", async () => {
    // 1. Unconfigured DEEPGRAM_API_KEY -> health reports neuralTtsReady=false, /api/tts returns 503 fallback JSON
    const unconfigured = await boot({ deepgramApiKey: "" });
    const healthRes = await fetch(`${unconfigured.baseUrl}/api/health`);
    const health = (await healthRes.json()) as { neuralTtsReady: boolean };
    expect(health.neuralTtsReady).toBe(false);

    const noKeyRes = await fetch(`${unconfigured.baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lineId: 1, text: "Vance on Line One." }),
    });
    expect(noKeyRes.status).toBe(503);
    const noKeyBody = (await noKeyRes.json()) as {
      ok: boolean;
      engine: string;
      reason: string;
    };
    expect(noKeyBody).toEqual({
      ok: false,
      engine: "fallback",
      reason: "neural_tts_unconfigured",
    });

    // 2. Validation errors: text > 600 chars, empty text, invalid lineId
    const overlong = await fetch(`${unconfigured.baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lineId: 1,
        text: "A".repeat(MAX_TTS_TEXT_LENGTH + 1),
      }),
    });
    expect(overlong.status).toBe(400);

    const emptyText = await fetch(`${unconfigured.baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lineId: 1, text: "   " }),
    });
    expect(emptyText.status).toBe(400);

    const badLine = await fetch(`${unconfigured.baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lineId: 9, text: "Hello" }),
    });
    expect(badLine.status).toBe(400);

    // 3. Upstream failure -> 503 fallback JSON
    const failing = await boot(
      { deepgramApiKey: "dg_live_key" },
      async () => new Response("Internal error", { status: 500 })
    );
    const errRes = await fetch(`${failing.baseUrl}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lineId: 4, text: "Station Nine Core online." }),
    });
    expect(errRes.status).toBe(503);
    const errBody = (await errRes.json()) as { reason: string };
    expect(errBody.reason).toBe("upstream_unavailable");
  });

  it("evicts least-recently-used entries in NeuralTtsLruCache when capacity is exceeded", () => {
    const cache = new NeuralTtsLruCache(2);
    cache.set("k1", { audio: Buffer.from("a"), model: "m1" });
    cache.set("k2", { audio: Buffer.from("b"), model: "m1" });
    // Touch k1 so k2 becomes least-recently-used
    expect(cache.get("k1")?.audio.toString()).toBe("a");
    cache.set("k3", { audio: Buffer.from("c"), model: "m1" });

    expect(cache.size).toBe(2);
    expect(cache.get("k2")).toBeUndefined();
    expect(cache.get("k1")?.audio.toString()).toBe("a");
    expect(cache.get("k3")?.audio.toString()).toBe("c");
  });

  it("auto-derives public https:// and wss:// URLs behind Render reverse proxy headers when PUBLIC_BASE_URL is unset, and prefers explicit PUBLIC_BASE_URL when configured", async () => {
    // 1. No PUBLIC_BASE_URL configured (defaults to localhost) -> auto-detect from x-forwarded-proto + host
    const proxied = await boot({
      publicBaseUrl: "http://localhost:3001",
      twilioAccountSid: "AC1234567890abcdef1234567890abcdef",
      twilioAuthToken: "auth_tok",
      twilioApiKey: "SK1234567890abcdef1234567890abcdef",
      twilioApiSecret: "api_secret",
      twilioTwimlAppSid: "AP1234567890abcdef1234567890abcdef",
    });

    const proxyHeaders = {
      "X-Forwarded-Proto": "https",
      "X-Forwarded-Host": "midnight-switchboard.onrender.com",
    };

    const voiceRes = await fetch(`${proxied.baseUrl}/twiml/voice`, {
      method: "POST",
      headers: proxyHeaders,
    });
    const voiceXml = await voiceRes.text();
    expect(voiceRes.status).toBe(200);
    expect(voiceXml).toContain(
      `url="wss://midnight-switchboard.onrender.com/ws/conversation-relay"`
    );

    const outboundRes = await fetch(
      `${proxied.baseUrl}/twiml/outbound?sessionId=s_render&npcId=elena`,
      {
        method: "POST",
        headers: proxyHeaders,
      }
    );
    const outboundXml = await outboundRes.text();
    expect(outboundRes.status).toBe(200);
    expect(outboundXml).toContain(
      `url="wss://midnight-switchboard.onrender.com/ws/conversation-relay"`
    );

    const tokenRes = await fetch(`${proxied.baseUrl}/api/voice-token`, {
      method: "POST",
      headers: {
        ...proxyHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sessionId: "render_s1" }),
    });
    const tokenJson = (await tokenRes.json()) as {
      mode: string;
      publicTunnelReady: boolean;
      liveVoiceReady: boolean;
    };
    expect(tokenJson.mode).toBe("twilio");
    expect(tokenJson.publicTunnelReady).toBe(true);
    expect(tokenJson.liveVoiceReady).toBe(true);

    const healthRes = await fetch(`${proxied.baseUrl}/api/health`, {
      headers: proxyHeaders,
    });
    const healthJson = (await healthRes.json()) as {
      twilioReady: { publicTunnelReady: boolean; voiceSdkLiveReady: boolean };
    };
    expect(healthJson.twilioReady.publicTunnelReady).toBe(true);
    expect(healthJson.twilioReady.voiceSdkLiveReady).toBe(true);

    // 2. Explicit PUBLIC_BASE_URL takes precedence over forwarded proxy headers
    const explicit = await boot({
      publicBaseUrl: "https://station9.breakneo.cv",
    });
    const explicitVoiceRes = await fetch(`${explicit.baseUrl}/twiml/voice`, {
      method: "POST",
      headers: proxyHeaders,
    });
    const explicitVoiceXml = await explicitVoiceRes.text();
    expect(explicitVoiceXml).toContain(
      `url="wss://station9.breakneo.cv/ws/conversation-relay"`
    );
  });

  it("Keychain launcher recognizes DEEPGRAM_API_KEY without printing plaintext", () => {
    const scriptPath = path.resolve(process.cwd(), "scripts/start-with-keychain.sh");
    const sentinel = "DG_SECRET_NEVER_PRINT_999";
    const output = execFileSync("bash", [scriptPath, "--check"], {
      env: {
        ...process.env,
        DEEPGRAM_API_KEY: sentinel,
      },
      encoding: "utf-8",
    });

    expect(output).toContain("DEEPGRAM_API_KEY=configured");
    expect(output).not.toContain(sentinel);
  });

  it("gates startup TTS warmup off in NODE_ENV=test and when TTS_WARMUP=false", () => {
    expect(loadConfig({ NODE_ENV: "test" }).ttsWarmup).toBe(false);
    expect(loadConfig({ NODE_ENV: "test", TTS_WARMUP: "true" }).ttsWarmup).toBe(false);
    expect(loadConfig({ NODE_ENV: "production", TTS_WARMUP: "false" }).ttsWarmup).toBe(false);
    expect(loadConfig({ NODE_ENV: "production" }).ttsWarmup).toBe(true);
    expect(loadConfig({ NODE_ENV: "development" }).ttsWarmup).toBe(true);
  });

  it("pre-warms all 4 opening greetings asynchronously without blocking /api/health and serves them from LRU cache", async () => {
    const fakeMp3 = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x33, 0x44]);
    const calls: Array<{ url: string; text: string }> = [];
    let releaseWarmup!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseWarmup = resolve;
    });

    const mockFetch: typeof fetch = async (input, init) => {
      const parsed = JSON.parse(String(init?.body || "{}")) as { text?: string };
      calls.push({ url: String(input), text: parsed.text || "" });
      await gate;
      return new Response(fakeMp3, {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    };

    const { srv, baseUrl } = await boot(
      { deepgramApiKey: "dg_warmup_secret_key", ttsWarmup: true },
      mockFetch
    );

    // /api/health responds immediately while warmup is still in flight
    const midHealthRes = await fetch(`${baseUrl}/api/health`);
    expect(midHealthRes.status).toBe(200);
    const midHealth = (await midHealthRes.json()) as {
      ttsWarmupReady: boolean;
      ttsWarmupCached: number;
      ttsWarmupTotal: number;
      ttsWarmupInProgress: boolean;
    };
    expect(midHealth.ttsWarmupReady).toBe(false);
    expect(midHealth.ttsWarmupInProgress).toBe(true);
    expect(midHealth.ttsWarmupTotal).toBe(4);

    // Release mock fetches and await background warmup completion
    releaseWarmup();
    const warmupSummary = await srv.ttsWarmupPromise;
    expect(warmupSummary).toMatchObject({
      enabled: true,
      inProgress: false,
      ready: true,
      total: 4,
      cached: 4,
      failed: 0,
    });
    expect(calls).toHaveLength(4);

    // /api/health reports full warmup readiness without leaking API key
    const readyHealthRaw = await (await fetch(`${baseUrl}/api/health`)).text();
    expect(readyHealthRaw).not.toContain("dg_warmup_secret_key");
    const readyHealth = JSON.parse(readyHealthRaw) as {
      ttsWarmupReady: boolean;
      ttsWarmupCached: number;
      ttsWarmupInProgress: boolean;
    };
    expect(readyHealth.ttsWarmupReady).toBe(true);
    expect(readyHealth.ttsWarmupCached).toBe(4);
    expect(readyHealth.ttsWarmupInProgress).toBe(false);

    // Every initial greeting across Lines 1-4 hits LRU cache with zero extra upstream calls
    for (const lineId of [1, 2, 3, 4] as const) {
      const res = await fetch(`${baseUrl}/api/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lineId,
          text: NPC_PROFILES[lineId].greeting,
        }),
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("x-voice-engine")).toBe("neural");
      expect(res.headers.get("x-voice-cache")).toBe("hit");
    }
    expect(calls).toHaveLength(4);
  });

  it("tolerates partial upstream failures during TTS warmup without crashing and caches surviving lines", async () => {
    const fakeMp3 = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x55, 0x66]);
    const warnSpy = vi.fn();
    const infoSpy = vi.fn();
    const cache = new NeuralTtsLruCache();
    const config = {
      ...loadConfig({ NODE_ENV: "production" }),
      deepgramApiKey: "dg_partial_fail_key",
      ttsWarmup: true,
    };

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("aura-2-thalia-en")) {
        throw new Error("Simulated network blip on Line 2");
      }
      return new Response(fakeMp3, {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    };

    const summary = await warmupOpeningGreetings(config, cache, {
      fetchImpl: mockFetch,
      logger: { info: infoSpy, warn: warnSpy },
    });

    expect(summary).toEqual({
      enabled: true,
      inProgress: false,
      ready: false,
      total: 4,
      cached: 3,
      failed: 1,
    });
    expect(cache.size).toBe(3);
    expect(warnSpy).toHaveBeenCalled();
  });

  it("skips TTS warmup completely when DEEPGRAM_API_KEY is unset or ttsWarmup is disabled", async () => {
    let fetchCount = 0;
    const countingFetch: typeof fetch = async () => {
      fetchCount += 1;
      return new Response(Buffer.from([1, 2, 3]), { status: 200 });
    };

    const disabled = await boot(
      { deepgramApiKey: "dg_disabled_key", ttsWarmup: false },
      countingFetch
    );
    expect(disabled.srv.ttsWarmupPromise).toBeNull();
    const disabledHealth = (await (
      await fetch(`${disabled.baseUrl}/api/health`)
    ).json()) as { ttsWarmupReady: boolean; ttsWarmupCached: number };
    expect(disabledHealth.ttsWarmupReady).toBe(false);
    expect(disabledHealth.ttsWarmupCached).toBe(0);

    const noKey = await boot(
      { deepgramApiKey: "", ttsWarmup: true },
      countingFetch
    );
    expect(noKey.srv.ttsWarmupPromise).toBeNull();
    expect(fetchCount).toBe(0);
  });
});
