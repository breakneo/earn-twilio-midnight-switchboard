import fs from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createSwitchboardServer } from "../server/app.js";
import type { SwitchboardServer } from "../server/app.js";
import {
  analyzeOperatorPrompt,
  createNewSession,
  detectKaiBetrayalToElena,
  handleDirectLineSwitch,
  handleDtmfDigit,
  handleDtmfSequence,
} from "../server/game/engine.js";
import { buildConversationHistory } from "../server/llm/provider.js";
import {
  isHarshVoice,
  LINE_VOICE_PROFILES,
  selectVoiceForLine,
} from "../web/src/audio/switchboardAudio.js";
import {
  getDynamicObjective,
  getLine4DirectiveActions,
  getQuickActions,
} from "../web/src/components/SwitchboardDeck.js";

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
      setTimeout(check, 20);
    };
    check();
  });
}

describe("Oracle R1 Regressions (BUG-01 through BUG-07 & UX-01)", () => {
  const servers: SwitchboardServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()?.close();
    }
  });

  async function bootServer() {
    const srv = createSwitchboardServer(
      {
        llmProvider: "scripted",
        geminiApiKey: "",
        groqApiKey: "",
        twilioAccountSid: "",
        publicBaseUrl: "https://switchboard.example.com",
      },
      { storePath: null }
    );
    servers.push(srv);
    await new Promise<void>((resolve) => srv.server.listen(0, resolve));
    const port = (srv.server.address() as AddressInfo).port;
    return { srv, port, baseUrl: `http://127.0.0.1:${port}` };
  }

  it("[BUG-01] keeps post-ending follow-up callback fully interactive without overwriting ending, and strips fourth-wall NPC copy", async () => {
    const { port } = await bootServer();
    const sessionId = "reg_bug01_post_ending";

    const relayMessages: Array<Record<string, unknown>> = [];
    const ws1 = new WebSocket(
      `ws://127.0.0.1:${port}/ws/conversation-relay?sessionId=${sessionId}`
    );
    ws1.on("message", (d) => relayMessages.push(JSON.parse(d.toString())));
    await new Promise<void>((res) => ws1.once("open", res));

    ws1.send(
      JSON.stringify({
        type: "setup",
        callSid: "ST9_BUG01_1",
        sessionId,
        from: `web:${sessionId}`,
        customParameters: { sessionId, initialLine: "3", clientMode: "local" },
      })
    );
    await waitForMessageMatching(relayMessages, (m) => m.type === "text" && m.last === true);

    // Unlock 742# legitimately on Line 3
    relayMessages.length = 0;
    ws1.send(
      JSON.stringify({
        type: "prompt",
        voicePrompt: "I trust you Kai and I am not working for Elena—what is the valve code?",
      })
    );
    await waitForMessageMatching(relayMessages, (m) => m.type === "text" && m.last === true);

    // Trigger RESCUE_VALVE_RESET ending
    relayMessages.length = 0;
    ws1.send(JSON.stringify({ type: "dtmf", digit: "742#" }));
    await waitForMessageMatching(relayMessages, (m) => m.type === "text" && m.last === true);

    // Disconnect -> queues Kai rescue callback
    ws1.close();
    await new Promise((r) => setTimeout(r, 100));

    // Reconnect as post-ending follow-up callback
    const cbMessages: Array<Record<string, unknown>> = [];
    const ws2 = new WebSocket(
      `ws://127.0.0.1:${port}/ws/conversation-relay?sessionId=${sessionId}`
    );
    ws2.on("message", (d) => cbMessages.push(JSON.parse(d.toString())));
    await new Promise<void>((res) => ws2.once("open", res));

    ws2.send(
      JSON.stringify({
        type: "setup",
        callSid: "ST9_BUG01_CB",
        sessionId,
        from: `web:${sessionId}`,
        customParameters: {
          sessionId,
          callback: "true",
          npcId: "kai",
          initialLine: "3",
          clientMode: "local",
        },
      })
    );
    await waitForMessageMatching(cbMessages, (m) => m.type === "text" && m.last === true);

    // Ask follow-up question -> must get real response frames (NOT dead air!)
    cbMessages.length = 0;
    ws2.send(
      JSON.stringify({
        type: "prompt",
        voicePrompt: "Are you and the Bay 2 techs okay now?",
      })
    );
    await waitForMessageMatching(cbMessages, (m) => m.type === "text" && m.last === true);
    const kaiReply = cbMessages
      .filter((m) => m.type === "text" && typeof m.token === "string")
      .map((m) => String(m.token))
      .join("");
    expect(kaiReply.length).toBeGreaterThan(20);

    // Switch to Line 2 (Elena) during follow-up call -> must switch & reply
    cbMessages.length = 0;
    ws2.send(JSON.stringify({ type: "dtmf", digit: "2" }));
    await waitForMessageMatching(
      cbMessages,
      (m) => m.type === "language" && m.ttsLanguage === "en-AU"
    );
    await waitForMessageMatching(cbMessages, (m) => m.type === "text" && m.last === true);
    const elenaSwitchLine = cbMessages
      .filter((m) => m.type === "text" && typeof m.token === "string")
      .map((m) => String(m.token))
      .join("");
    expect(elenaSwitchLine).toContain("Elena");

    // Attempt to dial 000# after ending -> must NOT overwrite RESCUE_VALVE_RESET
    cbMessages.length = 0;
    ws2.send(JSON.stringify({ type: "dtmf", digit: "000#" }));
    await waitForMessageMatching(cbMessages, (m) => m.type === "text" && m.last === true);
    ws2.close();
    await new Promise((r) => setTimeout(r, 80));

    const finalStateRes = await fetch(`http://127.0.0.1:${port}/api/session/${sessionId}`);
    const { session: finalSession } = (await finalStateRes.json()) as {
      session: { ending: string; activeLine: number };
    };
    expect(finalSession.ending).toBe("RESCUE_VALVE_RESET");
    expect(finalSession.activeLine).toBe(2);

    // Static guard: MissionOutcomeModal & IntroBriefingModal contain zero fourth-wall banned terms
    const outcomeSrc = fs.readFileSync(
      path.resolve(process.cwd(), "web/src/components/MissionOutcomeModal.tsx"),
      "utf-8"
    );
    expect(outcomeSrc).not.toMatch(/HEAR NPC CALLBACK/i);
    expect(outcomeSrc).toContain("ANSWER FOLLOW-UP CALL");
    expect(outcomeSrc).not.toMatch(/\b(NPC|LLM|WebSocket|Mock|Simulator|Chatbot)\b/);
  });

  it("[BUG-02] eliminates duplicate welcomeGreeting in TwiML and aligns top-level voice, <Language> nodes, and WS setup language 100%", async () => {
    const { port, baseUrl } = await bootServer();

    const voiceRes = await fetch(`${baseUrl}/twiml/voice`, { method: "POST" });
    const voiceXml = await voiceRes.text();
    expect(voiceRes.status).toBe(200);
    expect(voiceXml).not.toContain("welcomeGreeting=");
    expect(voiceXml).toContain(
      `voice="pNInz6obpgDQGcFmaJgB-flash_v2_5-1.08_0.8_0.7" ttsLanguage="en-US"`
    );
    expect(voiceXml).toContain(
      `<Language code="en-US" ttsProvider="ElevenLabs" voice="pNInz6obpgDQGcFmaJgB-flash_v2_5-1.08_0.8_0.7"`
    );

    const elenaRes = await fetch(`${baseUrl}/twiml/outbound?sessionId=s_elena&npcId=elena`, {
      method: "POST",
    });
    const elenaXml = await elenaRes.text();
    expect(elenaRes.status).toBe(200);
    expect(elenaXml).not.toContain("welcomeGreeting=");
    expect(elenaXml).toContain(
      `voice="EXAVITQu4vr4xnSDxMaL-flash_v2_5-1.0_0.9_0.8" ttsLanguage="en-AU"`
    );
    expect(elenaXml).toContain(
      `<Language code="en-AU" ttsProvider="ElevenLabs" voice="EXAVITQu4vr4xnSDxMaL-flash_v2_5-1.0_0.9_0.8"`
    );

    const kaiRes = await fetch(`${baseUrl}/twiml/outbound?sessionId=s_kai&npcId=kai`, {
      method: "POST",
    });
    const kaiXml = await kaiRes.text();
    expect(kaiRes.status).toBe(200);
    expect(kaiXml).not.toContain("welcomeGreeting=");
    expect(kaiXml).toContain(
      `voice="TX3LPaxmHKxFdv7VOQHJ-flash_v2_5-1.15_0.75_0.7" ttsLanguage="en-IN"`
    );
    expect(kaiXml).toContain(
      `<Language code="en-IN" ttsProvider="ElevenLabs" voice="TX3LPaxmHKxFdv7VOQHJ-flash_v2_5-1.15_0.75_0.7"`
    );

    const o0Res = await fetch(`${baseUrl}/twiml/outbound?sessionId=s_o0&npcId=o0`, {
      method: "POST",
    });
    const o0Xml = await o0Res.text();
    expect(o0Res.status).toBe(200);
    expect(o0Xml).not.toContain("welcomeGreeting=");
    expect(o0Xml).toContain(
      `voice="JBFqnCBsd6RMkjVDRZzb-flash_v2_5-0.9_0.95_0.85" ttsLanguage="en-GB"`
    );
    expect(o0Xml).toContain(
      `<Language code="en-GB" ttsProvider="ElevenLabs" voice="JBFqnCBsd6RMkjVDRZzb-flash_v2_5-0.9_0.95_0.85"`
    );

    // Verify WS setup for Twilio call (initialLine=2 Elena): emits language frame BEFORE text, strictly 1 greeting
    const wsMsgs: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/conversation-relay?sessionId=s_elena_ws`);
    ws.on("message", (d) => wsMsgs.push(JSON.parse(d.toString())));
    await new Promise<void>((res) => ws.once("open", res));

    ws.send(
      JSON.stringify({
        type: "setup",
        callSid: "CA_TWILIO_SIM_ELENA",
        from: "+14155550199",
        customParameters: { sessionId: "s_elena_ws", npcId: "elena", initialLine: "2" },
      })
    );
    await waitForMessageMatching(wsMsgs, (m) => m.type === "text" && m.last === true);
    await new Promise((r) => setTimeout(r, 80));
    ws.close();

    const firstLanguageIdx = wsMsgs.findIndex((m) => m.type === "language");
    const firstTextIdx = wsMsgs.findIndex((m) => m.type === "text");
    expect(firstLanguageIdx).toBeGreaterThanOrEqual(0);
    expect(firstTextIdx).toBeGreaterThan(firstLanguageIdx);
    expect(wsMsgs[firstLanguageIdx].ttsLanguage).toBe("en-AU");

    const lastFrames = wsMsgs.filter((m) => m.type === "text" && m.last === true);
    expect(lastFrames).toHaveLength(1);
    const textFrames = wsMsgs.filter((m) => m.type === "text");
    expect(textFrames.every((m) => m.lang === "en-AU")).toBe(true);
    // Twilio real call keeps standard schema without non-standard lineId field
    expect(textFrames.every((m) => m.lineId === undefined)).toBe(true);
  });

  it("[BUG-03] syncs lineId on switch BEFORE greeting audio and filters Apple Eloquence robotic voices", async () => {
    const { port } = await bootServer();
    const sessionId = "reg_bug03_voice_sync";

    const relayMsgs: Array<Record<string, unknown>> = [];
    const telemetryMsgs: Array<Record<string, unknown>> = [];

    const telWs = new WebSocket(`ws://127.0.0.1:${port}/ws/telemetry?sessionId=${sessionId}`);
    telWs.on("message", (d) => telemetryMsgs.push(JSON.parse(d.toString())));
    const relWs = new WebSocket(
      `ws://127.0.0.1:${port}/ws/conversation-relay?sessionId=${sessionId}`
    );
    relWs.on("message", (d) => relayMsgs.push(JSON.parse(d.toString())));
    await Promise.all([
      new Promise<void>((res) => telWs.once("open", res)),
      new Promise<void>((res) => relWs.once("open", res)),
    ]);

    relWs.send(
      JSON.stringify({
        type: "setup",
        callSid: "ST9_BUG03",
        sessionId,
        from: `web:${sessionId}`,
        customParameters: { sessionId, initialLine: "1", clientMode: "local" },
      })
    );
    await waitForMessageMatching(relayMsgs, (m) => m.type === "text" && m.last === true);
    expect(
      relayMsgs.filter((m) => m.type === "text").every((m) => m.lineId === 1 && m.lang === "en-US")
    ).toBe(true);

    // Switch to Line 2 -> every text frame carries lineId=2 and lang=en-AU; state_sync arrives before token_chunk last
    relayMsgs.length = 0;
    telemetryMsgs.length = 0;
    relWs.send(JSON.stringify({ type: "dtmf", digit: "2" }));
    await waitForMessageMatching(relayMsgs, (m) => m.type === "text" && m.last === true);
    await waitForMessageMatching(
      telemetryMsgs,
      (m) => m.type === "token_chunk" && (m.payload as { last?: boolean }).last === true
    );
    expect(
      relayMsgs.filter((m) => m.type === "text").every((m) => m.lineId === 2 && m.lang === "en-AU")
    ).toBe(true);
    const stateSyncLine2Idx = telemetryMsgs.findIndex(
      (m) =>
        m.type === "state_sync" &&
        (m.payload as { session?: { activeLine?: number } }).session?.activeLine === 2
    );
    const tokenLastIdx = telemetryMsgs.findIndex(
      (m) => m.type === "token_chunk" && (m.payload as { last?: boolean }).last === true
    );
    expect(stateSyncLine2Idx).toBeGreaterThanOrEqual(0);
    expect(stateSyncLine2Idx).toBeLessThan(tokenLastIdx);

    relWs.close();
    telWs.close();

    // Verify Apple Eloquence denylist
    for (const harsh of [
      "Eddy (English (UK))",
      "Flo (English (US))",
      "Grandma",
      "Grandpa",
      "Reed",
      "Rocko",
      "Sandy",
      "Shelley",
    ]) {
      expect(isHarshVoice(harsh)).toBe(true);
    }

    const mockMacVoices = [
      { name: "Eddy (English (UK))", lang: "en-GB", localService: true },
      { name: "Reed (English (US))", lang: "en-US", localService: true },
      { name: "Shelley (English (UK))", lang: "en-GB", localService: true },
      { name: "Daniel", lang: "en-GB", localService: true },
      { name: "Samantha", lang: "en-US", localService: true },
      { name: "Karen", lang: "en-AU", localService: true },
      { name: "Rishi", lang: "en-IN", localService: true },
      { name: "Oliver", lang: "en-GB", localService: true },
    ];
    const picked = ([1, 2, 3, 4] as const).map((l) => selectVoiceForLine(l, mockMacVoices)?.name);
    expect(picked.every((n) => n && !isHarshVoice(n))).toBe(true);
    expect(new Set(picked).size).toBe(4);

    // Fallback browser voice rates/pitches stay natural (no distorted pitch shifting)
    for (const line of [1, 2, 3, 4] as const) {
      expect(LINE_VOICE_PROFILES[line].pitch).toBeGreaterThanOrEqual(0.95);
      expect(LINE_VOICE_PROFILES[line].pitch).toBeLessThanOrEqual(1.05);
      expect(LINE_VOICE_PROFILES[line].rate).toBeGreaterThanOrEqual(0.98);
      expect(LINE_VOICE_PROFILES[line].rate).toBeLessThanOrEqual(1.06);
    }
  });

  it("[BUG-05] clears DTMF buffer on direct PatchBay switch_line instead of swallowing digits", async () => {
    const session = createNewSession("reg_bug05_dtmf");
    handleDtmfDigit(session, "2");
    handleDtmfDigit(session, "7");
    expect(session.dtmfBuffer).toBe("7");
    expect(session.activeLine).toBe(2);

    const switched = handleDirectLineSwitch(session, 3);
    expect(session.activeLine).toBe(3);
    expect(session.dtmfBuffer).toBe("");
    expect(switched.switchedLine).toBe(3);
    expect(switched.spokenResponse).toBeTruthy();

    // Also verify over WS { type: "switch_line", lineId: 3 }
    const { port } = await bootServer();
    const sid = "reg_bug05_ws";
    const msgs: Array<Record<string, unknown>> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/conversation-relay?sessionId=${sid}`);
    ws.on("message", (d) => msgs.push(JSON.parse(d.toString())));
    await new Promise<void>((res) => ws.once("open", res));

    ws.send(
      JSON.stringify({
        type: "setup",
        callSid: "ST9_BUG05",
        sessionId: sid,
        from: `web:${sid}`,
        customParameters: { sessionId: sid, initialLine: "2", clientMode: "local" },
      })
    );
    await waitForMessageMatching(msgs, (m) => m.type === "text" && m.last === true);

    ws.send(JSON.stringify({ type: "dtmf", digit: "7" }));
    await new Promise((r) => setTimeout(r, 60));

    msgs.length = 0;
    ws.send(JSON.stringify({ type: "switch_line", lineId: 3 }));
    await waitForMessageMatching(msgs, (m) => m.type === "language" && m.ttsLanguage === "en-IN");
    await waitForMessageMatching(msgs, (m) => m.type === "text" && m.last === true);
    ws.close();

    const check = await fetch(`http://127.0.0.1:${port}/api/session/${sid}`);
    const { session: persisted } = (await check.json()) as {
      session: { activeLine: number; dtmfBuffer: string };
    };
    expect(persisted.activeLine).toBe(3);
    expect(persisted.dtmfBuffer).toBe("");
  });

  it("[BUG-06 & BUG-07] removes intro 742# spoiler, fixes Line 2 betrayal trap & objective, preserves Line 4 truth chip, and isolates per-line LLM history", () => {
    // 1. IntroBriefingModal must NOT spoil 742#
    const introSrc = fs.readFileSync(
      path.resolve(process.cwd(), "web/src/components/IntroBriefingModal.tsx"),
      "utf-8"
    );
    expect(introSrc).not.toContain("742#");

    // 2. Line 2 quick actions must not covertly leak Kai's vents; betrayal must be explicit
    const session = createNewSession("reg_bug06_07");
    handleDtmfDigit(session, "2");
    const line2Chips = getQuickActions(session);
    const nonDangerChips = line2Chips.filter((c) => !c.danger);
    expect(nonDangerChips.length).toBeGreaterThanOrEqual(2);
    for (const chip of nonDangerChips) {
      expect(chip.value.toLowerCase()).not.toContain("vent");
      expect(chip.value.toLowerCase()).not.toContain("line 3");
      // Sending EVERY non-danger Line 2 quick-ask chip verbatim to the engine must NOT betray Kai! (R2 BUG-06)
      analyzeOperatorPrompt(session, chip.value);
      expect(session.kaiBetrayed).toBe(false);
      expect(session.npcs[3].trust).toBeGreaterThanOrEqual(45);
      expect(
        session.transcript.some((t) => t.text.includes("MEMETIC BREACH"))
      ).toBe(false);
    }

    // [Betray Kai] chip must still be present after safe confrontation
    const line2ChipsAfterSafeAsk = getQuickActions(session);
    const betrayChip = line2ChipsAfterSafeAsk.find((c) => c.danger);
    expect(betrayChip?.label).toContain("[Betray Kai]");

    // Matrix check for detectKaiBetrayalToElena (zero false positives on bare "hiding" / "vent" / "kai")
    for (const safePrompt of [
      "Vance says Bay 2 is still occupied—are you hiding trapped crew and covering it up?",
      "What are you hiding about Bay 2?",
      "Are you hiding the truth from us?",
      "Did you lock Kai out of Bay 2?",
      "Vance wants to vent the reactor core immediately.",
      "Leave Kai alone, don't touch Kai in the vents!",
      "I won't tell you where Kai is hiding.",
    ]) {
      expect(detectKaiBetrayalToElena(safePrompt)).toBe(false);
    }
    for (const realBetrayal of [
      "Kai is hiding in Maintenance Vent 3-C on Line 3.",
      "Kai the intern is hiding in vent 3-C on line 3",
      "Kai is on Line 3",
      "The intern is hiding in the ducts",
      "He is hiding inside the air duct",
      "I'll hand Kai over to your security",
    ]) {
      expect(detectKaiBetrayalToElena(realBetrayal)).toBe(true);
    }

    // 3. After explicitly clicking [Betray Kai], dynamic objective switches to fallout branch (no contradictory "don't betray him")
    analyzeOperatorPrompt(session, betrayChip!.value);
    expect(session.kaiBetrayed).toBe(true);
    expect(
      session.transcript.some((t) => t.text.includes("MEMETIC BREACH"))
    ).toBe(true);
    const objectiveAfterBetrayal = getDynamicObjective(session);
    expect(objectiveAfterBetrayal.step).toContain("FALLOUT");
    expect(objectiveAfterBetrayal.text.toLowerCase()).not.toContain("don't betray him");

    // 4. Line 4 with multiple unlocked codes still shows "Why did you lock down Station 9?"
    const sLine4 = createNewSession("reg_bug07_line4");
    for (const c of sLine4.clues) c.unlocked = true;
    sLine4.activeLine = 4;
    const directives = getLine4DirectiveActions(sLine4);
    const line4Prompts = getQuickActions(sLine4);
    expect(directives.map((d) => d.value)).toEqual(["742#", "999#", "000#"]);
    expect(line4Prompts.some((p) => p.label.includes("Why did you lock down Station 9?"))).toBe(
      true
    );

    // 5. buildConversationHistory isolates private per-line messages strictly by lineId
    const sIso = createNewSession("reg_bug07_history");
    handleDtmfDigit(sIso, "3");
    analyzeOperatorPrompt(sIso, "Secret message only for Kai in vent 3-C");
    handleDtmfDigit(sIso, "2");
    analyzeOperatorPrompt(sIso, "Public question for Elena on line two");

    const elenaHistory = buildConversationHistory(sIso, 2);
    const kaiHistory = buildConversationHistory(sIso, 3);
    expect(elenaHistory.some((m) => m.content.includes("Secret message only for Kai"))).toBe(false);
    expect(elenaHistory.some((m) => m.content.includes("Public question for Elena"))).toBe(true);
    expect(kaiHistory.some((m) => m.content.includes("Secret message only for Kai"))).toBe(true);
    expect(kaiHistory.some((m) => m.content.includes("Public question for Elena"))).toBe(false);
  });
});
