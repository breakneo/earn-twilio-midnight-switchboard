import { describe, expect, it } from "vitest";
import {
  advanceStationClock,
  analyzeOperatorPrompt,
  createNewSession,
  handleDtmfDigit,
  handleDtmfSequence,
  handleInterrupt,
  planCallbackOnDisconnect,
} from "../server/game/engine.js";

describe("Midnight Switchboard Game Engine", () => {
  it("switches across all 4 lines via DTMF 1-4 and voice intents without disconnecting", () => {
    const session = createNewSession("test_switch");
    expect(session.activeLine).toBe(1);

    const m2 = handleDtmfDigit(session, "2");
    expect(session.activeLine).toBe(2);
    expect(m2.switchedLine).toBe(2);

    const m3 = analyzeOperatorPrompt(session, "Patch me to Kai right now");
    expect(session.activeLine).toBe(3);
    expect(m3.switchedLine).toBe(3);
    expect(m3.shouldCallLlm).toBe(false);

    const m4 = analyzeOperatorPrompt(session, "Switch to line 4");
    expect(session.activeLine).toBe(4);
    expect(m4.switchedLine).toBe(4);
  });

  it("switches Dr. Vance to interruptible='dtmf' when panic >= 80 and calms him with #", () => {
    const session = createNewSession("test_vance_rage");
    // 激怒 Vance 使其 panic >= 80
    analyzeOperatorPrompt(session, "Elena says you are unstable and having a breakdown, shut up");
    expect(session.npcs[1].panic).toBeGreaterThanOrEqual(80);
    expect(session.npcs[1].enraged).toBe(true);
    expect(session.npcs[1].interruptible).toBe("dtmf");

    // 暴怒状态下语音打断会被怒吼压回（UX-M3-01：使用饱满自然起音短语避免单字 ALL-CAPS 吞音）
    const interrupted = handleInterrupt(session, "Listen to me—");
    expect(interrupted.spokenResponse).toContain("pound");
    expect(interrupted.spokenResponse).not.toMatch(/^NO!/);
    expect(interrupted.spokenResponse).toMatch(/^No, wait/i);
    expect(session.npcs[1].interruptible).toBe("dtmf");

    // 按 # 发出总机镇定提示音，压低恐慌并恢复 interruptible = "any" 且吐露 Bay 2 真相
    const calmed = handleDtmfDigit(session, "#");
    expect(session.npcs[1].panic).toBeLessThan(65);
    expect(session.npcs[1].interruptible).toBe("any");
    expect(session.vanceBay2Admitted).toBe(true);
    expect(session.clues.find((c) => c.id === "bay2_trapped")?.unlocked).toBe(true);
    expect(calmed.spokenResponse).toContain("Bay Two");
  });

  it("propagates cross-line betrayal from Line 2 (Elena) to Line 3 (Kai) and queues Kai callback", () => {
    const session = createNewSession("test_betrayal");
    handleDtmfDigit(session, "2");
    expect(session.activeLine).toBe(2);

    const kaiPanicBefore = session.npcs[3].panic;
    const kaiTrustBefore = session.npcs[3].trust;

    // 向 Elena 泄露 Kai 藏在通风管道
    analyzeOperatorPrompt(session, "Kai the intern is hiding in vent 3-C on line 3");
    expect(session.kaiBetrayed).toBe(true);
    expect(session.npcs[3].panic).toBeGreaterThan(kaiPanicBefore);
    expect(session.npcs[3].trust).toBeLessThan(kaiTrustBefore);
    expect(session.npcs[3].urgent).toBe(true);

    // 切回 Line 3，Kai 立刻质问为什么出卖他
    const backToKai = handleDtmfDigit(session, "3");
    expect(backToKai.spokenResponse).toContain("sell me out");

    // 挂断后自动安排 Kai 主动回拨对质
    const cb = planCallbackOnDisconnect(session, "local");
    expect(cb.npcId).toBe("kai");
    expect(cb.openingLine).toContain("Elena");
  });

  it("reveals valve code 742# on Line 3 only when trust >= 60 and not betrayed", () => {
    const session = createNewSession("test_kai_trust");
    handleDtmfDigit(session, "3");

    analyzeOperatorPrompt(
      session,
      "I trust you Kai, I am not working for Elena and I want to help save Bay 2. What is the valve reset code?"
    );
    expect(session.npcs[3].trust).toBeGreaterThanOrEqual(60);
    expect(session.valveCodeRevealed).toBe(true);
    expect(session.clues.find((c) => c.id === "valve_code_742")?.unlocked).toBe(true);
    expect(session.npcs[4].urgent).toBe(true);
  });

  it("blocks unverified 0-investigation codes and triggers all 4 endings after proper investigation", () => {
    // 0-investigation blind codes must be rejected with authorization lock (BUG-06)
    const sBlind = createNewSession("ending_blind");
    const blind742 = handleDtmfSequence(sBlind, "742#");
    expect(blind742.endingTriggered).toBeUndefined();
    expect(sBlind.ending).toBeNull();
    expect(blind742.spokenResponse).toMatch(/authorization locked/i);

    const blind000 = handleDtmfSequence(sBlind, "000#");
    expect(blind000.endingTriggered).toBeUndefined();
    expect(sBlind.ending).toBeNull();

    const blind999 = handleDtmfSequence(sBlind, "999#");
    expect(blind999.endingTriggered).toBeUndefined();
    expect(sBlind.ending).toBeNull();

    // Ending A: win Kai's trust on Line 3 -> unlock 742# -> dial 742#
    const sRescue = createNewSession("ending_742");
    handleDtmfDigit(sRescue, "3");
    analyzeOperatorPrompt(
      sRescue,
      "I trust you Kai, I am not working for Elena and I want to save Bay 2. What is the valve reset code?"
    );
    expect(sRescue.valveCodeRevealed).toBe(true);
    const mRescue = handleDtmfSequence(sRescue, "742#");
    expect(mRescue.endingTriggered).toBe("RESCUE_VALVE_RESET");
    expect(sRescue.ending).toBe("RESCUE_VALVE_RESET");
    expect(sRescue.lockdownActive).toBe(false);
    // All urgent flags cleared on ending (UX-01)
    expect([1, 2, 3, 4].every((l) => !sRescue.npcs[l as 1 | 2 | 3 | 4].urgent)).toBe(true);

    // Ending B: question O-0 on Line 4 -> unlock 999# -> dial 999#
    const sTruth = createNewSession("ending_999");
    handleDtmfDigit(sTruth, "4");
    analyzeOperatorPrompt(sTruth, "Tell me the truth—why did you lock down Station 9?");
    const mTruth = handleDtmfSequence(sTruth, "999#");
    expect(mTruth.endingTriggered).toBe("HIDDEN_TRUTH_AWAKENED");
    expect(sTruth.ending).toBe("HIDDEN_TRUTH_AWAKENED");

    // Ending C: question Elena on Line 2 -> unlock 000# -> dial 000#
    const sCoverup = createNewSession("ending_000");
    handleDtmfDigit(sCoverup, "2");
    analyzeOperatorPrompt(sCoverup, "Why do you want me to purge the logs with 000?");
    const mCoverup = handleDtmfSequence(sCoverup, "000#");
    expect(mCoverup.endingTriggered).toBe("PROTOCOL_OVERRIDE_COVERUP");
    expect(sCoverup.logsPurged).toBe(true);

    // Ending D: midnight meltdown
    const sMeltdown = createNewSession("ending_meltdown");
    const meltdownMut = { events: [] };
    advanceStationClock(sMeltdown, 900, meltdownMut);
    expect(sMeltdown.ending).toBe("MELTDOWN_MIDNIGHT");
  });
});
