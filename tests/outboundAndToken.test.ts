import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createSwitchboardServer } from "../server/app.js";
import type { SwitchboardServer } from "../server/app.js";

describe("Voice Token & Outbound Anti-Fraud Controls", () => {
  const activeServers: SwitchboardServer[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      const srv = activeServers.pop();
      await srv?.close();
    }
  });

  async function startServer(
    customConfig?: Parameters<typeof createSwitchboardServer>[0],
    fetchImpl?: typeof fetch
  ) {
    const srv = createSwitchboardServer(customConfig, {
      storePath: null,
      fetchImpl,
    });
    activeServers.push(srv);
    await new Promise<void>((resolve) => srv.server.listen(0, resolve));
    const port = (srv.server.address() as AddressInfo).port;
    return { srv, baseUrl: `http://127.0.0.1:${port}` };
  }

  it("returns simulator mode when Twilio credentials are absent, and valid HS256 JWT when configured", async () => {
    const { baseUrl: simBase } = await startServer({
      twilioAccountSid: "",
      twilioApiKey: "",
      twilioApiSecret: "",
      twilioTwimlAppSid: "",
    });
    const simRes = await fetch(`${simBase}/api/voice-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: "operator_neo" }),
    });
    const simJson = (await simRes.json()) as { mode: string; configured: boolean };
    expect(simRes.status).toBe(200);
    expect(simJson.mode).toBe("simulator");
    expect(simJson.configured).toBe(false);

    const secret = "test_twilio_api_secret_12345";
    const { baseUrl: liveBase } = await startServer({
      twilioAccountSid: "AC00000000000000000000000000000001",
      twilioApiKey: "SK00000000000000000000000000000001",
      twilioApiSecret: secret,
      twilioTwimlAppSid: "AP00000000000000000000000000000001",
      twilioPhoneNumber: "+14155550100",
    });
    const liveRes = await fetch(`${liveBase}/api/voice-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: "operator_live" }),
    });
    const liveJson = (await liveRes.json()) as {
      mode: string;
      token: string;
      identity: string;
    };
    expect(liveRes.status).toBe(200);
    expect(liveJson.mode).toBe("twilio");
    expect(liveJson.token.split(".")).toHaveLength(3);

    // 校验 JWT HS256 签名与 Twilio grants 结构
    const [h, p, sig] = liveJson.token.split(".");
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(`${h}.${p}`)
      .digest("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    expect(sig).toBe(expectedSig);

    const payload = JSON.parse(Buffer.from(p, "base64url").toString("utf-8")) as {
      iss: string;
      sub: string;
      grants: { identity: string; voice: { outgoing: { application_sid: string } } };
    };
    expect(payload.iss).toBe("SK00000000000000000000000000000001");
    expect(payload.sub).toBe("AC00000000000000000000000000000001");
    expect(payload.grants.identity).toBe("operator_live");
    expect(payload.grants.voice.outgoing.application_sid).toBe(
      "AP00000000000000000000000000000001"
    );
  });

  it("enforces E.164 validation, allowlist, rate limit, and calls Twilio REST API when configured", async () => {
    const calledUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      calledUrls.push(String(input));
      return new Response(JSON.stringify({ sid: "CA1234567890" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    };

    const { baseUrl } = await startServer(
      {
        publicBaseUrl: "https://switchboard.example.com",
        twilioAccountSid: "AC11111111111111111111111111111111",
        twilioAuthToken: "auth_token_test",
        twilioPhoneNumber: "+14155550100",
        outboundAllowlist: ["+14155550199"],
        rateLimitPerMin: 3,
      },
      mockFetch
    );

    // 1. 非法号码 -> 400
    const badNum = await fetch(`${baseUrl}/api/outbound-call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "s1", to: "415-555-0199" }),
    });
    expect(badNum.status).toBe(400);

    // 2. 不在白名单 -> 403
    const blocked = await fetch(`${baseUrl}/api/outbound-call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "s1", to: "+14155550188" }),
    });
    expect(blocked.status).toBe(403);

    // 3. 合法白名单号码 -> 200 且触发 Twilio Calls REST API
    const okRes = await fetch(`${baseUrl}/api/outbound-call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "s1", to: "+14155550199", npcId: "elena" }),
    });
    const okJson = (await okRes.json()) as { ok: boolean; callSid?: string; mode: string };
    expect(okRes.status).toBe(200);
    expect(okJson.ok).toBe(true);
    expect(okJson.mode).toBe("twilio");
    expect(okJson.callSid).toBe("CA1234567890");
    expect(calledUrls[0]).toContain("/2010-04-01/Accounts/AC11111111111111111111111111111111/Calls.json");

    // 4. 第 4 次超出每分钟限流 (rateLimitPerMin = 3) -> 429
    const rateLimited = await fetch(`${baseUrl}/api/outbound-call`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "s1", to: "+14155550199" }),
    });
    expect(rateLimited.status).toBe(429);
  });
});
