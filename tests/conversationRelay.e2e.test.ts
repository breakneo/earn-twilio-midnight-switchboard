import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createSwitchboardServer } from "../server/app.js";
import type { SwitchboardServer } from "../server/app.js";
import { SessionStore } from "../server/store/sessionStore.js";

function waitForMessageMatching(
  messages: Array<Record<string, unknown>>,
  predicate: (m: Record<string, unknown>) => boolean,
  timeoutMs = 5000
): Promise<Record<string, unknown>> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const found = messages.find(predicate);
      if (found) {
        resolve(found);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error("Timed out waiting for WebSocket message"));
        return;
      }
      setTimeout(check, 25);
    };
    check();
  });
}

describe("ConversationRelay WS End-to-End & Session Persistence", () => {
  let srv: SwitchboardServer | null = null;
  let tempDir = "";

  afterEach(async () => {
    if (srv) {
      await srv.close();
      srv = null;
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      tempDir = "";
    }
  });

  it("runs setup -> prompt -> dtmf(2) -> interrupt -> dtmf(742#) -> disconnect -> persisted callback", async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "switchboard-e2e-"));
    const storeFile = path.join(tempDir, "sessions.json");

    srv = createSwitchboardServer(
      {
        llmProvider: "scripted",
        geminiApiKey: "",
        twilioAccountSid: "",
      },
      { storePath: storeFile }
    );

    await new Promise<void>((resolve) => srv!.server.listen(0, resolve));
    const port = (srv.server.address() as AddressInfo).port;
    const sessionId = "e2e_station9_01";

    const relayMessages: Array<Record<string, unknown>> = [];
    const telemetryMessages: Array<Record<string, unknown>> = [];

    const telemetryWs = new WebSocket(
      `ws://127.0.0.1:${port}/ws/telemetry?sessionId=${sessionId}`
    );
    telemetryWs.on("message", (data) => {
      telemetryMessages.push(JSON.parse(data.toString("utf-8")));
    });

    const relayWs = new WebSocket(
      `ws://127.0.0.1:${port}/ws/conversation-relay?sessionId=${sessionId}`
    );
    relayWs.on("message", (data) => {
      relayMessages.push(JSON.parse(data.toString("utf-8")));
    });

    await Promise.all([
      new Promise<void>((res) => telemetryWs.once("open", res)),
      new Promise<void>((res) => relayWs.once("open", res)),
    ]);

    // 1. setup
    relayWs.send(
      JSON.stringify({
        type: "setup",
        callSid: "CA_E2E_001",
        sessionId,
        from: "+14155550199",
        customParameters: { sessionId, callerId: "+14155550199", initialLine: "1" },
      })
    );
    await waitForMessageMatching(
      relayMessages,
      (m) => m.type === "text" && m.last === true
    );
    expect(relayMessages.some((m) => m.type === "text" && typeof m.token === "string")).toBe(
      true
    );

    // 2. prompt on Line 1 (probe Bay 2)
    relayMessages.length = 0;
    relayWs.send(
      JSON.stringify({
        type: "prompt",
        voicePrompt: "Wait Vance, who is trapped in Bay 2?",
        lang: "en-US",
        last: true,
      })
    );
    await waitForMessageMatching(
      relayMessages,
      (m) => m.type === "text" && m.last === true
    );

    // 3. dtmf(2) -> switch to Line 2 (Elena)
    relayMessages.length = 0;
    relayWs.send(JSON.stringify({ type: "dtmf", digit: "2" }));
    await waitForMessageMatching(relayMessages, (m) => m.type === "language");
    await waitForMessageMatching(
      relayMessages,
      (m) => m.type === "text" && m.last === true
    );
    expect(
      telemetryMessages.some(
        (m) => m.type === "line_switched" && (m.payload as { toLine?: number }).toLine === 2
      )
    ).toBe(true);

    // 4. interrupt
    relayWs.send(
      JSON.stringify({
        type: "interrupt",
        utteranceUntilInterrupt: "Dr. Vance is having a",
        durationUntilInterruptMs: 420,
      })
    );
    await waitForMessageMatching(
      telemetryMessages,
      (m) =>
        m.type === "transcript" &&
        ((m.payload as { entry?: { kind?: string } }).entry?.kind === "interrupt")
    );

    // 4.5 switch to Line 3 (Kai) & earn trust so 742# is legitimately verified
    relayMessages.length = 0;
    relayWs.send(JSON.stringify({ type: "dtmf", digit: "3" }));
    await waitForMessageMatching(
      relayMessages,
      (m) => m.type === "language" && m.ttsLanguage === "en-IN"
    );
    await waitForMessageMatching(
      relayMessages,
      (m) => m.type === "text" && m.last === true
    );

    relayMessages.length = 0;
    relayWs.send(
      JSON.stringify({
        type: "prompt",
        voicePrompt:
          "I trust you Kai, I am not working for Elena and I want to help save Bay 2. What is the valve reset code?",
        lang: "en-US",
        last: true,
      })
    );
    await waitForMessageMatching(
      relayMessages,
      (m) => m.type === "text" && m.last === true
    );

    // 5. dtmf(742#) -> triggers RESCUE_VALVE_RESET ending on O-0
    relayMessages.length = 0;
    relayWs.send(JSON.stringify({ type: "dtmf", digit: "742#" }));
    await waitForMessageMatching(
      telemetryMessages,
      (m) =>
        m.type === "ending_triggered" &&
        (m.payload as { endingId?: string }).endingId === "RESCUE_VALVE_RESET"
    );
    await waitForMessageMatching(
      relayMessages,
      (m) => m.type === "text" && m.last === true
    );

    // 6. disconnect -> persists session & queues callback plan
    relayWs.close();
    await waitForMessageMatching(
      telemetryMessages,
      (m) => m.type === "callback_ready"
    );
    telemetryWs.close();

    // 验证跨重启持久化恢复
    const reloadedStore = new SessionStore(storeFile);
    const persisted = reloadedStore.get(sessionId);
    expect(persisted).toBeDefined();
    expect(persisted?.ending).toBe("RESCUE_VALVE_RESET");
    expect(persisted?.pendingCallback).not.toBeNull();
    expect(persisted?.callCount).toBe(1);
    expect(reloadedStore.getByCallerId("+14155550199")?.sessionId).toBe(sessionId);
  });
});
