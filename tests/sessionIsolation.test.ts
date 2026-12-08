import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createSwitchboardServer } from "../server/app.js";
import type { SwitchboardServer } from "../server/app.js";

function waitForMsg(
  list: Array<Record<string, unknown>>,
  pred: (m: Record<string, unknown>) => boolean,
  timeoutMs = 4000
): Promise<Record<string, unknown>> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const hit = list.find(pred);
      if (hit) return resolve(hit);
      if (Date.now() - start > timeoutMs) {
        return reject(new Error("WS message timeout"));
      }
      setTimeout(tick, 20);
    };
    tick();
  });
}

describe("Per-Session Browser Isolation & PSTN Caller Persistence", () => {
  let srv: SwitchboardServer | null = null;

  afterEach(async () => {
    if (srv) {
      await srv.close();
      srv = null;
    }
  });

  it("isolates independent web visitors and forceNew sessions with zero leaked transcript", async () => {
    srv = createSwitchboardServer({ llmProvider: "scripted" }, { storePath: null });
    await new Promise<void>((res) => srv!.server.listen(0, res));
    const port = (srv.server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    // 访客 A 创建会话并通过 WS 产生对话记录
    const resA = await fetch(`${base}/api/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forceNew: true }),
    });
    const { session: sessionA } = (await resA.json()) as {
      session: { sessionId: string; transcript: unknown[] };
    };
    expect(sessionA.transcript).toHaveLength(0);

    const msgsA: Array<Record<string, unknown>> = [];
    const wsA = new WebSocket(
      `ws://127.0.0.1:${port}/ws/conversation-relay?sessionId=${sessionA.sessionId}`
    );
    wsA.on("message", (d) => msgsA.push(JSON.parse(d.toString())));
    await new Promise<void>((res) => wsA.once("open", res));
    wsA.send(
      JSON.stringify({
        type: "setup",
        callSid: "WEB_A",
        sessionId: sessionA.sessionId,
        from: "station9-console",
        customParameters: { sessionId: sessionA.sessionId, callerId: "station9-desk" },
      })
    );
    await waitForMsg(msgsA, (m) => m.type === "text" && m.last === true);
    wsA.close();
    await new Promise((r) => setTimeout(r, 80));

    // 访客 B 以全新的空 session 加入（即使传相同的 station9-console 占位符），绝不残留访客 A 的记录
    const resB = await fetch(`${base}/api/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forceNew: true }),
    });
    const { session: sessionB } = (await resB.json()) as {
      session: { sessionId: string; transcript: unknown[]; callCount: number };
    };
    expect(sessionB.sessionId).not.toBe(sessionA.sessionId);
    expect(sessionB.transcript).toHaveLength(0);
    expect(sessionB.callCount).toBe(0);

    // 即使直接带一个未知新 sessionId 连 WS，也不会串到访客 A
    const freshWsId = "web_brand_new_tab";
    const msgsFresh: Array<Record<string, unknown>> = [];
    const wsFresh = new WebSocket(
      `ws://127.0.0.1:${port}/ws/conversation-relay?sessionId=${freshWsId}`
    );
    wsFresh.on("message", (d) => msgsFresh.push(JSON.parse(d.toString())));
    await new Promise<void>((res) => wsFresh.once("open", res));
    wsFresh.send(
      JSON.stringify({
        type: "setup",
        callSid: "WEB_FRESH",
        sessionId: freshWsId,
        from: "station9-console",
        customParameters: { sessionId: freshWsId, callerId: "station9-desk" },
      })
    );
    await waitForMsg(msgsFresh, (m) => m.type === "text" && m.last === true);
    wsFresh.close();
    await new Promise((r) => setTimeout(r, 80));

    const checkFresh = await fetch(`${base}/api/session/${freshWsId}`);
    const { session: persistedFresh } = (await checkFresh.json()) as {
      session: { callCount: number };
    };
    expect(persistedFresh.callCount).toBe(1);
  });

  it("still persists cross-call memory by real PSTN caller phone number (From)", async () => {
    srv = createSwitchboardServer({ llmProvider: "scripted" }, { storePath: null });
    await new Promise<void>((res) => srv!.server.listen(0, res));
    const port = (srv.server.address() as AddressInfo).port;
    const phone = "+14155550999";

    // 第 1 通真实电话打入（不传 sessionId，仅凭 From 号码）
    const msgs1: Array<Record<string, unknown>> = [];
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws/conversation-relay`);
    ws1.on("message", (d) => msgs1.push(JSON.parse(d.toString())));
    await new Promise<void>((res) => ws1.once("open", res));
    ws1.send(JSON.stringify({ type: "setup", callSid: "CA_PSTN_1", from: phone }));
    await waitForMsg(msgs1, (m) => m.type === "text" && m.last === true);
    ws1.close();
    await new Promise((r) => setTimeout(r, 80));

    // 第 2 通同一手机号打入 -> 自动恢复同一会话，callCount 变为 2
    const msgs2: Array<Record<string, unknown>> = [];
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/conversation-relay`);
    ws2.on("message", (d) => msgs2.push(JSON.parse(d.toString())));
    await new Promise<void>((res) => ws2.once("open", res));
    ws2.send(JSON.stringify({ type: "setup", callSid: "CA_PSTN_2", from: phone }));
    await waitForMsg(msgs2, (m) => m.type === "text" && m.last === true);
    ws2.close();
    await new Promise((r) => setTimeout(r, 80));

    const persisted = srv.store.getByCallerId(phone);
    expect(persisted).toBeDefined();
    expect(persisted?.callCount).toBe(2);
  });
});
