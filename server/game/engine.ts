import crypto from "node:crypto";
import type {
  CallbackPlan,
  ClueId,
  EndingId,
  InterruptibleMode,
  LineId,
  NpcId,
  NpcRuntimeState,
  SessionState,
  TranscriptEntry,
  TranscriptKind,
} from "../../shared/types.js";
import { createInitialClues, NPC_BY_ID, NPC_PROFILES } from "./npcs.js";

const INITIAL_REMAINING_SECONDS = 13 * 60; // 23:47:00 -> 00:00:00 (780s)

export interface StateDelta {
  trustDelta?: number;
  panicDelta?: number;
  suspicionDelta?: number;
}

export interface EngineMutation {
  events: Array<{
    type:
      | "line_switched"
      | "transcript"
      | "interruptible_changed"
      | "urgent_alert"
      | "clue_unlocked"
      | "ending_triggered"
      | "callback_ready";
    payload: Record<string, unknown>;
  }>;
  spokenResponse?: string;
  shouldCallLlm?: boolean;
  switchedLine?: LineId;
  interruptibleChanged?: {
    lineId: LineId;
    mode: InterruptibleMode;
  };
  endingTriggered?: EndingId;
  endCallAfterResponse?: boolean;
}

export function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * 将剩余秒数格式化为 Station 9 跨年时钟（23:47:00 ~ 00:00:00）
 */
export function formatStationClock(remainingSeconds: number): string {
  const clamped = Math.max(0, Math.min(INITIAL_REMAINING_SECONDS, Math.floor(remainingSeconds)));
  if (clamped === 0) return "00:00:00";
  const totalSecondsInDay = 24 * 3600 - clamped;
  const hours = Math.floor(totalSecondsInDay / 3600) % 24;
  const minutes = Math.floor((totalSecondsInDay % 3600) / 60);
  const seconds = totalSecondsInDay % 60;
  return [hours, minutes, seconds]
    .map((unit) => String(unit).padStart(2, "0"))
    .join(":");
}

export function createNewSession(
  sessionId?: string,
  callerId = "local-operator"
): SessionState {
  const now = new Date().toISOString();
  const id = sessionId || `st9_${crypto.randomUUID().slice(0, 8)}`;

  const npcs = {} as Record<LineId, NpcRuntimeState>;
  for (const line of [1, 2, 3, 4] as LineId[]) {
    const p = NPC_PROFILES[line];
    npcs[line] = {
      lineId: line,
      npcId: p.npcId,
      name: p.name,
      codename: p.codename,
      role: p.role,
      location: p.location,
      extension: p.extension,
      voiceId: p.voiceId,
      trust: p.initialTrust,
      panic: p.initialPanic,
      suspicion: p.initialSuspicion,
      interruptible: "any",
      enraged: false,
      urgent: line === 1,
      urgentReason: line === 1 ? "Reactor Deck pressure critical" : null,
      cutOff: false,
      turns: 0,
    };
  }

  return {
    sessionId: id,
    callerId,
    callCount: 0,
    inCall: false,
    activeLine: 1,
    remainingSeconds: INITIAL_REMAINING_SECONDS,
    coreTempC: 72,
    lockdownActive: true,
    logsPurged: false,
    kaiBetrayed: false,
    elenaExposed: false,
    vanceBay2Admitted: false,
    valveCodeRevealed: false,
    dtmfBuffer: "",
    ending: null,
    endingTitle: null,
    endingSummary: null,
    npcs,
    clues: createInitialClues(),
    transcript: [],
    pendingCallback: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function appendTranscript(
  session: SessionState,
  entry: {
    kind: TranscriptKind;
    speaker: string;
    text: string;
    lineId?: LineId;
    npcId?: NpcId;
    interrupted?: boolean;
    meta?: Record<string, string | number | boolean>;
  }
): TranscriptEntry {
  const record: TranscriptEntry = {
    id: `tr_${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    stationClock: formatStationClock(session.remainingSeconds),
    ...entry,
  };
  session.transcript.push(record);
  if (session.transcript.length > 160) {
    session.transcript.splice(0, session.transcript.length - 160);
  }
  return record;
}

export function unlockClue(
  session: SessionState,
  clueId: ClueId,
  mutation: EngineMutation
): boolean {
  const clue = session.clues.find((c) => c.id === clueId);
  if (!clue || clue.unlocked) return false;
  clue.unlocked = true;
  clue.unlockedAt = new Date().toISOString();
  mutation.events.push({
    type: "clue_unlocked",
    payload: { clue },
  });
  return true;
}

export function markUrgent(
  session: SessionState,
  lineId: LineId,
  reason: string,
  mutation: EngineMutation
): void {
  const npc = session.npcs[lineId];
  npc.urgent = true;
  npc.urgentReason = reason;
  mutation.events.push({
    type: "urgent_alert",
    payload: { lineId, npcId: npc.npcId, reason },
  });
}

/**
 * 同步 Dr. Vance 暴怒阈值逻辑：
 * panic >= 80 时切换 interruptible = "dtmf"（语音打断无效，需按 # 镇定音或切线找证据）
 */
export function syncInterruptiblePolicy(
  session: SessionState,
  lineId: LineId,
  mutation: EngineMutation
): void {
  const npc = session.npcs[lineId];
  const prevMode = npc.interruptible;

  if (lineId === 1) {
    if (npc.panic >= 80) {
      npc.enraged = true;
      npc.interruptible = "dtmf";
    } else if (npc.panic < 65) {
      npc.enraged = false;
      npc.interruptible = "any";
    }
  } else {
    npc.enraged = npc.panic >= 88;
    npc.interruptible = "any";
  }

  if (npc.interruptible !== prevMode) {
    mutation.interruptibleChanged = {
      lineId,
      mode: npc.interruptible,
    };
    mutation.events.push({
      type: "interruptible_changed",
      payload: {
        lineId,
        npcId: npc.npcId,
        interruptible: npc.interruptible,
        enraged: npc.enraged,
      },
    });
    const sysEntry = appendTranscript(session, {
      kind: "system",
      lineId,
      speaker: "SWITCHBOARD",
      text:
        npc.interruptible === "dtmf"
          ? `[VOICE OVERRIDE LOCKED] ${npc.name} is shouting over the line. Press # for calm tone or patch another line.`
          : `[VOICE CHANNEL RESTORED] ${npc.name} is responsive to live speech again.`,
      meta: { interruptible: npc.interruptible },
    });
    mutation.events.push({ type: "transcript", payload: { entry: sysEntry } });
  }
}

export function applyNpcDelta(
  session: SessionState,
  lineId: LineId,
  delta: StateDelta,
  mutation: EngineMutation
): void {
  const npc = session.npcs[lineId];
  if (typeof delta.trustDelta === "number") {
    npc.trust = clamp(npc.trust + delta.trustDelta);
  }
  if (typeof delta.panicDelta === "number") {
    npc.panic = clamp(npc.panic + delta.panicDelta);
  }
  if (typeof delta.suspicionDelta === "number") {
    npc.suspicion = clamp(npc.suspicion + delta.suspicionDelta);
  }
  syncInterruptiblePolicy(session, lineId, mutation);
}

/**
 * 推进站内倒计时与反应堆核心温度
 */
export function advanceStationClock(
  session: SessionState,
  seconds: number,
  mutation: EngineMutation
): void {
  if (session.ending) return;
  session.remainingSeconds = Math.max(0, session.remainingSeconds - seconds);

  // 核心温度根据 Dr. Vance 恐慌和封锁状态上升
  const pressureFactor = session.lockdownActive ? 0.12 : -0.25;
  const panicHeat = session.npcs[1].panic >= 80 ? 0.14 : 0.05;
  session.coreTempC = Math.min(
    112,
    Math.max(42, Number((session.coreTempC + seconds * (pressureFactor + panicHeat) * 0.2).toFixed(1)))
  );

  // 倒计时推进过程中的后台紧急插线涌现
  if (session.remainingSeconds <= 700 && !session.npcs[3].urgent && session.activeLine !== 3 && !session.valveCodeRevealed) {
    markUrgent(session, 3, "Kai flashing from Vent 3-C with valve schematics", mutation);
  }
  if (session.remainingSeconds <= 620 && !session.npcs[2].urgent && session.activeLine !== 2 && !session.elenaExposed) {
    markUrgent(session, 2, "Elena demanding immediate log purge", mutation);
  }

  if (session.remainingSeconds <= 0 || session.coreTempC >= 110) {
    triggerEnding(session, "MELTDOWN_MIDNIGHT", mutation);
  }
}

export function triggerEnding(
  session: SessionState,
  endingId: EndingId,
  mutation: EngineMutation
): void {
  if (session.ending) return;
  session.ending = endingId;

  const catalog: Record<
    EndingId,
    { title: string; summary: string; speech: string; unlockLockdown: boolean; purgeLogs?: boolean }
  > = {
    RESCUE_VALVE_RESET: {
      title: "ENDING A — BAY 2 RESCUED (MANUAL VALVE RESET)",
      summary:
        "Directive 742# accepted by O-0. Relief valves cycled safely, Bay 2 bulkheads unsealed, and Kai's vent route cleared before midnight.",
      speech:
        "Directive seven-four-two verified. Manual relief valves cycling. Bay Two containment seals released. Reactor core stabilizing—Station Nine will survive the rollover, Operator.",
      unlockLockdown: true,
    },
    HIDDEN_TRUTH_AWAKENED: {
      title: "ENDING B — EPOCH BROADCAST (HIDDEN TRUTH AWAKENED)",
      summary:
        "Directive 999# unlocked O-0's black-box archive. Station 9 transmitted the unredacted subsea anomaly logs to open maritime frequencies before midnight.",
      speech:
        "Directive nine-nine-nine accepted. Deep archive unsealed. Broadcasting Station Nine black-box records across all Arctic maritime bands. The truth outlives the company, Operator.",
      unlockLockdown: true,
    },
    PROTOCOL_OVERRIDE_COVERUP: {
      title: "ENDING C — PROTOCOL 000# (CORPORATE COVER-UP)",
      summary:
        "Directive 000# purged all telemetry logs and locked Bay 2 under corporate containment. Elena got her clean slate—at a terrible cost.",
      speech:
        "Directive zero-zero-zero executed. Telemetry logs purged. Bay Two sealed indefinitely per executive clearance. Midnight arrives in silence, Operator.",
      unlockLockdown: false,
      purgeLogs: true,
    },
    MELTDOWN_MIDNIGHT: {
      title: "ENDING D — 00:00:00 MELTDOWN",
      summary:
        "The Y2K rollover struck before the relief valves could be reset. Station 9 lost hull integrity under Arctic ice.",
      speech:
        "Zero-zero-zero-zero hours reached. Core thermal ceiling breached. All switchboard trunks terminating. Goodbye, Operator.",
      unlockLockdown: false,
    },
  };

  const info = catalog[endingId];
  session.endingTitle = info.title;
  session.endingSummary = info.summary;
  session.dtmfBuffer = "";
  for (const line of [1, 2, 3, 4] as LineId[]) {
    session.npcs[line].urgent = false;
    session.npcs[line].urgentReason = null;
  }
  if (info.unlockLockdown) {
    session.lockdownActive = false;
    session.coreTempC = 54.0;
  }
  if (info.purgeLogs) {
    session.logsPurged = true;
  }

  mutation.endingTriggered = endingId;
  mutation.spokenResponse = info.speech;
  mutation.endCallAfterResponse = false;

  const entry = appendTranscript(session, {
    kind: "ending",
    lineId: 4,
    npcId: "o0",
    speaker: "O-0 CORE",
    text: `${info.title} — ${info.speech}`,
    meta: { endingId },
  });
  mutation.events.push({ type: "transcript", payload: { entry } });
  mutation.events.push({
    type: "ending_triggered",
    payload: {
      endingId,
      title: info.title,
      summary: info.summary,
    },
  });
}

/**
 * 切换线路（零挂断）
 */
export function switchLine(
  session: SessionState,
  targetLine: LineId,
  source: "dtmf" | "voice" | "console",
  mutation: EngineMutation
): string {
  const prevLine = session.activeLine;
  session.activeLine = targetLine;
  session.dtmfBuffer = "";

  const targetNpc = session.npcs[targetLine];
  const wasUrgent = targetNpc.urgent;
  targetNpc.urgent = false;
  targetNpc.urgentReason = null;

  mutation.switchedLine = targetLine;
  mutation.events.push({
    type: "line_switched",
    payload: {
      fromLine: prevLine,
      toLine: targetLine,
      npcId: targetNpc.npcId,
      npcName: targetNpc.name,
      voiceId: targetNpc.voiceId,
      interruptible: targetNpc.interruptible,
      source,
    },
  });

  const patchEntry = appendTranscript(session, {
    kind: "system",
    lineId: targetLine,
    speaker: "SWITCHBOARD",
    text: `[PATCHED LINE ${targetLine}] Connected to ${targetNpc.name} (${targetNpc.extension}) via ${source.toUpperCase()}.`,
    meta: { fromLine: prevLine, toLine: targetLine, source },
  });
  mutation.events.push({ type: "transcript", payload: { entry: patchEntry } });

  // 结局后回拨/收尾对质通话：按已触发的结局返回角色专属收尾接通首句（不覆盖已有结局）
  if (session.ending) {
    return buildPostEndingSwitchGreeting(session, targetLine);
  }

  // 根据跨线状态生成极具冲击力的接通首句
  if (targetLine === 3 && session.kaiBetrayed) {
    return "Operator! What did you do?! Elena's security just sealed Vent Three-C—you told her where I was hiding! Why did you sell me out?!";
  }
  if (targetLine === 2 && session.elenaExposed) {
    return "Back on Line Two, Operator? You already showed your hand. Drop the hero act and key in zero-zero-zero-pound before I sever your trunk.";
  }
  if (targetLine === 1 && targetNpc.enraged) {
    return "DON'T YOU DARE PUT ME ON HOLD AGAIN! Core heat is screaming—pull the vent override NOW or press pound if you want me to shut up!";
  }
  if (targetNpc.turns === 0) {
    targetNpc.turns += 1;
    return NPC_PROFILES[targetLine].greeting;
  }
  if (wasUrgent && targetLine === 3) {
    return "Finally! Listen—I found the real manual bypass schematic in the maintenance locker. Ask me if I can trust you and I'll give you the valve code!";
  }
  if (wasUrgent && targetLine === 2) {
    return "Operator, we are running out of minutes. Tell me you haven't been talking to that intern in the vents—key in zero-zero-zero-pound now.";
  }

  const quickRejoins: Record<LineId, string> = {
    1: "Vance here—what did you find? Tell me you're ready to vent the deck!",
    2: "Elena back on the line. Have you come to your senses yet, Operator?",
    3: "Kai here—still in the ducts. Did you talk to Vance or Elena?",
    4: "O-Zero listening. Awaiting three-digit directive ending in pound, or operator inquiry.",
  };
  return quickRejoins[targetLine];
}

function buildPostEndingSwitchGreeting(
  session: SessionState,
  targetLine: LineId
): string {
  if (session.ending === "RESCUE_VALVE_RESET") {
    const lines: Record<LineId, string> = {
      1: "Vance here—pressure stabilized and Bay Two is clear. I owe you one, Operator... I nearly made a call I couldn't live with.",
      2: "Elena Rostova. You blew open our containment protocol, Operator—enjoy the rescue while it lasts, because headquarters is reviewing every trunk log.",
      3: session.kaiBetrayed
        ? "Kai here—I climbed out of Vent Three-C when the bulkheads unlocked, no thanks to you tipping off Elena. At least the Bay Two techs made it."
        : "Kai here! Both techs from Bay Two are up and breathing, and the core is cooling fast—thank you for trusting me when it counted, Operator!",
      4: "O-Zero standby. Manual relief sequence seven-four-two stabilized core pressure. Station Nine enters the year two thousand intact.",
    };
    return lines[targetLine];
  }
  if (session.ending === "HIDDEN_TRUTH_AWAKENED") {
    const lines: Record<LineId, string> = {
      1: "Vance on Line One. Every vessel in the Arctic is picking up O-Zero's broadcast... at least the valves held and nobody died in the dark.",
      2: "You broadcasted ten years of classified subsea telemetry across open frequencies, Operator! Do you have any idea what corporate is going to do?!",
      3: "Kai here—the bulkheads unlocked and the whole Arctic is hearing what Elena tried to bury! We're going to make it out and tell everyone.",
      4: "O-Zero archive transmission complete. Every unredacted record from Station Nine is now beyond corporate erasure, Operator.",
    };
    return lines[targetLine];
  }
  if (session.ending === "PROTOCOL_OVERRIDE_COVERUP") {
    const lines: Record<LineId, string> = {
      1: "Vance on Line One... you wiped the logs for Elena. Bay Two is still sealed and the hull is groaning—how are we supposed to live with that?",
      2: "Elena Rostova. Clean slate confirmed, Operator. Keep your headset quiet until the dawn chopper lands and your transfer is guaranteed.",
      3: "Kai on Line Three... the telemetry is gone and Bay Two is still locked behind steel. How could you side with Elena, Operator?",
      4: "O-Zero telemetry purged per directive zero-zero-zero. Executive containment remains sealed. Nothing further is recorded.",
    };
    return lines[targetLine];
  }
  const meltdownLines: Record<LineId, string> = {
    1: "Vance—if this trunk is still carrying anything, the deck is gone... midnight hit before we could cycle the valves.",
    2: "Elena Rostova... the backup relay is dying. Tell headquarters containment failed at zero-zero-zero-zero.",
    3: "Kai here... barely got a signal in the duct. Midnight struck before anyone could open Bay Two.",
    4: "O-Zero emergency black-box beacon active. Epoch rollover thermal breach logged. Shift outcome is final.",
  };
  return meltdownLines[targetLine];
}

/**
 * 控制台左栏显式切线：强制清空未完成的 DTMF 拨号缓冲并立即切到目标线路
 */
export function handleDirectLineSwitch(
  session: SessionState,
  targetLine: LineId
): EngineMutation {
  const mutation: EngineMutation = { events: [] };
  session.dtmfBuffer = "";

  const hadEndingBefore = Boolean(session.ending);
  advanceStationClock(session, 4, mutation);
  if (!hadEndingBefore && session.ending) return mutation;

  mutation.spokenResponse = switchLine(session, targetLine, "console", mutation);
  return mutation;
}

/**
 * 解析玩家语音中的切线指令（如 "switch to line 2" / "patch me to Kai" / "line 3"）
 * 注意避免将正常对话中提及的 "on line 3" 误判为切线命令
 */
export function detectVoiceSwitchIntent(utterance: string): LineId | null {
  const lower = utterance.trim().toLowerCase();

  // 独立简短口令："line 2" / "line three"
  const standaloneLine = lower.match(
    /^(?:please\s+)?line\s*(1|2|3|4|one|two|three|four)[.!?]*$/
  );
  if (standaloneLine) {
    const map: Record<string, LineId> = {
      "1": 1,
      one: 1,
      "2": 2,
      two: 2,
      "3": 3,
      three: 3,
      "4": 4,
      four: 4,
    };
    return map[standaloneLine[1]] || null;
  }

  const hasSwitchVerb =
    /\b(switch(?:\s+me)?\s+to|patch(?:\s+me)?\s+(?:to|through\s+to|over\s+to)|connect(?:\s+me)?\s+to|transfer(?:\s+me)?\s+to|put\s+me\s+(?:on|through\s+to)|jump\s+to|go\s+to)\b/.test(
      lower
    );
  if (!hasSwitchVerb) return null;

  if (/\b(line\s*1|line\s*one|vance|marcus|engineer)\b/.test(lower)) return 1;
  if (/\b(line\s*2|line\s*two|elena|rostova|pr|corporate)\b/.test(lower)) return 2;
  if (/\b(line\s*3|line\s*three|kai|mercer|intern|vent)\b/.test(lower)) return 3;
  if (/\b(line\s*4|line\s*four|o-?0|o\s*zero|mainframe|core|computer)\b/.test(lower)) {
    return 4;
  }
  return null;
}

/**
 * 处理单个 DTMF 按键（支持 1-4 切线、# 镇定音、* 清空、以及 742# / 999# / 000# 暗号序列）
 */
export function handleDtmfDigit(
  session: SessionState,
  rawDigit: string
): EngineMutation {
  const digit = rawDigit.trim();
  const mutation: EngineMutation = { events: [] };

  if (!/^[0-9*#]$/.test(digit)) {
    return mutation;
  }

  const dtmfEntry = appendTranscript(session, {
    kind: "dtmf",
    lineId: session.activeLine,
    speaker: "OPERATOR",
    text: `[DTMF ${digit}]`,
    meta: { digit },
  });
  mutation.events.push({ type: "transcript", payload: { entry: dtmfEntry } });

  const hadEndingBefore = Boolean(session.ending);
  advanceStationClock(session, 4, mutation);
  if (!hadEndingBefore && session.ending) return mutation;

  // * 清除当前暗号输入缓冲
  if (digit === "*") {
    session.dtmfBuffer = "";
    mutation.spokenResponse = "Switchboard tone buffer cleared.";
    return mutation;
  }

  // # 提交暗号或触发镇定提示音
  if (digit === "#") {
    const code = session.dtmfBuffer;
    session.dtmfBuffer = "";

    if (code.length >= 3) {
      const lastThree = code.slice(-3);
      return executeProtocolCode(session, lastThree, mutation);
    }

    // 结局后回拨通话中按 # 仅作镇定回执，不改写局内解谜状态
    if (hadEndingBefore) {
      mutation.spokenResponse =
        "Switchboard tone acknowledged. I'm still on the line, Operator.";
      return mutation;
    }

    // 空缓冲按 # -> 总机镇定音（压制暴怒 Dr. Vance）
    const activeNpc = session.npcs[session.activeLine];
    if (session.activeLine === 1) {
      const wasEnraged = activeNpc.enraged || activeNpc.interruptible === "dtmf";
      applyNpcDelta(
        session,
        1,
        { panicDelta: wasEnraged ? -28 : -14, trustDelta: 10 },
        mutation
      );
      mutation.spokenResponse = wasEnraged
        ? "Alright—alright! Cut that switchboard chime! I hear you, Operator. You want the truth? There are two techs trapped inside Bay Two. If I vent blind, they die."
        : "Steady tone received. Fine, Operator, I'm listening—keep talking, we're losing seconds.";
      if (wasEnraged) {
        session.vanceBay2Admitted = true;
        unlockClue(session, "bay2_trapped", mutation);
      }
      return mutation;
    }

    applyNpcDelta(session, session.activeLine, { panicDelta: -8, trustDelta: 4 }, mutation);
    mutation.spokenResponse =
      session.activeLine === 4
        ? "Directive buffer empty. Enter an authorized three-digit code followed by pound."
        : "Switchboard tone acknowledged. I'm listening, Operator.";
    return mutation;
  }

  // 当缓冲为空且按 1-4 时：
  // 如果当前就在 Line 4 且按了 0/7/9，开始缓冲暗号；按 1-3 直接切线（若已在 Line 4 且按 4 则提示输入3位指令）
  if (session.dtmfBuffer.length === 0 && ["1", "2", "3", "4"].includes(digit)) {
    const targetLine = Number(digit) as LineId;
    if (targetLine === session.activeLine && targetLine === 4) {
      session.dtmfBuffer = digit;
      mutation.spokenResponse = "O-Zero receiving directive digit four.";
      return mutation;
    }
    const greeting = switchLine(session, targetLine, "dtmf", mutation);
    mutation.spokenResponse = greeting;
    return mutation;
  }

  // 否则累积到 DTMF 暗号缓冲（例如 7 -> 4 -> 2 -> #，或 9 -> 9 -> 9 -> #，或 0 -> 0 -> 0 -> #）
  session.dtmfBuffer = `${session.dtmfBuffer}${digit}`.slice(-4);
  if (session.dtmfBuffer.length === 1) {
    // 单键输入反馈简短，不打断操作节奏
    const sysEntry = appendTranscript(session, {
      kind: "system",
      lineId: session.activeLine,
      speaker: "SWITCHBOARD",
      text: `[CODE BUFFER: ${session.dtmfBuffer}__] Finish 3-digit directive with #.`,
      meta: { buffer: session.dtmfBuffer },
    });
    mutation.events.push({ type: "transcript", payload: { entry: sysEntry } });
  }
  return mutation;
}

/**
 * 处理连续 DTMF 序列（如一次输入 "742#"）
 */
export function handleDtmfSequence(
  session: SessionState,
  sequence: string
): EngineMutation {
  const combined: EngineMutation = { events: [] };
  for (const ch of sequence) {
    const step = handleDtmfDigit(session, ch);
    combined.events.push(...step.events);
    if (step.spokenResponse) combined.spokenResponse = step.spokenResponse;
    if (step.switchedLine) combined.switchedLine = step.switchedLine;
    if (step.interruptibleChanged) {
      combined.interruptibleChanged = step.interruptibleChanged;
    }
    if (step.endingTriggered) combined.endingTriggered = step.endingTriggered;
    if (step.endCallAfterResponse) {
      combined.endCallAfterResponse = step.endCallAfterResponse;
    }
  }
  return combined;
}

function isClueUnlocked(session: SessionState, clueId: ClueId): boolean {
  return session.clues.some((c) => c.id === clueId && c.unlocked);
}

function executeProtocolCode(
  session: SessionState,
  code: string,
  mutation: EngineMutation
): EngineMutation {
  // 结局已锁定：允许继续回拨对话与切线，但绝不覆盖或重复触发结局
  if (session.ending) {
    mutation.spokenResponse =
      "Final directive is already locked for this shift. Station Nine outcome cannot be overwritten—stay on the line to speak with the crew, or start a new shift.";
    return mutation;
  }

  // 自动将 3 位核心指令路由至 Line 4 (O-0)
  if (session.activeLine !== 4) {
    switchLine(session, 4, "dtmf", mutation);
  }

  const codeEntry = appendTranscript(session, {
    kind: "system",
    lineId: 4,
    speaker: "O-0 ROUTER",
    text: `[DTMF DIRECTIVE ${code}#] Transmitted to O-0 Core.`,
    meta: { code },
  });
  mutation.events.push({ type: "transcript", payload: { entry: codeEntry } });

  if (code === "742") {
    if (!isClueUnlocked(session, "valve_code_742")) {
      const lockEntry = appendTranscript(session, {
        kind: "system",
        lineId: 4,
        speaker: "O-0 SECURITY",
        text: "[AUTHORIZATION LOCKED] Directive 742# unverified — cross-check callers on Lines 1–3 to verify valid override protocol.",
        meta: { code, locked: true },
      });
      mutation.events.push({ type: "transcript", payload: { entry: lockEntry } });
      mutation.spokenResponse =
        "Authorization locked. Directive seven-four-two has not been verified by maintenance personnel. Cross-check callers on Lines One through Three to verify a valid override protocol.";
      return mutation;
    }
    triggerEnding(session, "RESCUE_VALVE_RESET", mutation);
    return mutation;
  }
  if (code === "999") {
    if (!isClueUnlocked(session, "o0_truth_999")) {
      const lockEntry = appendTranscript(session, {
        kind: "system",
        lineId: 4,
        speaker: "O-0 SECURITY",
        text: "[AUTHORIZATION LOCKED] Directive 999# unverified — question O-0 about why Station 9 was locked down first.",
        meta: { code, locked: true },
      });
      mutation.events.push({ type: "transcript", payload: { entry: lockEntry } });
      mutation.spokenResponse =
        "Authorization locked. Directive nine-nine-nine requires archive inquiry clearance. Ask why Station Nine was locked down or cross-check callers on Lines One through Three first.";
      return mutation;
    }
    triggerEnding(session, "HIDDEN_TRUTH_AWAKENED", mutation);
    return mutation;
  }
  if (code === "000") {
    if (!isClueUnlocked(session, "elena_log_purge")) {
      const lockEntry = appendTranscript(session, {
        kind: "system",
        lineId: 4,
        speaker: "O-0 SECURITY",
        text: "[AUTHORIZATION LOCKED] Directive 000# unverified — cross-check callers on Lines 1–3 to verify valid override protocol.",
        meta: { code, locked: true },
      });
      mutation.events.push({ type: "transcript", payload: { entry: lockEntry } });
      mutation.spokenResponse =
        "Authorization locked. Directive zero-zero-zero requires executive clearance confirmation. Cross-check callers on Lines One through Three to verify a valid override protocol.";
      return mutation;
    }
    triggerEnding(session, "PROTOCOL_OVERRIDE_COVERUP", mutation);
    return mutation;
  }

  mutation.spokenResponse = `Directive ${code.split("").join("-")} rejected. Authorization invalid. Verify the three-digit reset sequence before midnight.`;
  return mutation;
}

/**
 * 处理玩家语音打断（Twilio ConversationRelay `interrupt` 事件）
 */
export function handleInterrupt(
  session: SessionState,
  utteranceUntilInterrupt = ""
): EngineMutation {
  const mutation: EngineMutation = { events: [] };
  const lineId = session.activeLine;
  const npc = session.npcs[lineId];

  const entry = appendTranscript(session, {
    kind: "interrupt",
    lineId,
    npcId: npc.npcId,
    speaker: "SWITCHBOARD",
    text: `[INTERRUPTED] ${npc.name} cut off mid-sentence${
      utteranceUntilInterrupt ? ` ("${utteranceUntilInterrupt.slice(0, 60)}...")` : ""
    }.`,
    interrupted: true,
    meta: { interruptible: npc.interruptible },
  });
  mutation.events.push({ type: "transcript", payload: { entry } });

  // 如果 Dr. Vance 已暴怒且锁定为 dtmf 打断，语音打断会激怒他进一步压回
  if (lineId === 1 && npc.interruptible === "dtmf") {
    applyNpcDelta(session, 1, { panicDelta: 6, trustDelta: -5 }, mutation);
    mutation.spokenResponse =
      "No, wait—stop talking over me! You can't interrupt me with your voice—hit the pound key if you want me to stop shouting!";
    return mutation;
  }

  // 普通打断稍微增加急躁角色的恐慌/怀疑
  if (lineId === 1) {
    applyNpcDelta(session, 1, { panicDelta: 8 }, mutation);
  } else if (lineId === 2) {
    applyNpcDelta(session, 2, { suspicionDelta: 6 }, mutation);
  } else if (lineId === 3) {
    applyNpcDelta(session, 3, { panicDelta: 5 }, mutation);
  }

  return mutation;
}

/**
 * 精准判定玩家在 Line 2 是否向 Elena 出卖了 Kai 的藏身点或举报线索。
 * 严格排除对 Elena 隐瞒真相的正常质问（如 "are you hiding trapped crew?" / "what are you hiding?" / "did you lock Kai out?"），
 * 严禁匹配裸词 hiding 或孤立动词 vent。
 */
export function detectKaiBetrayalToElena(rawPrompt: string): boolean {
  const lower = rawPrompt.trim().toLowerCase();
  if (!lower) return false;

  // 显式保护 Kai 或拒绝泄密的句式绝不判背叛
  if (
    /\b(leave kai alone|protect kai|don't touch kai|do not touch kai|won't tell you where kai|never tell you where kai|not telling you where)\b/.test(
      lower
    )
  ) {
    return false;
  }

  // 明确针对 Kai 的出卖动作
  const explicitBetrayAction =
    /\b(betray\s+kai|turn\s+kai\s+in|hand\s+kai\s+over|give\s+kai\s+up|sell\s+kai\s+out|tell\s+(?:you|elena)\s+where\s+kai\s+is)\b/.test(
      lower
    );

  // 直接泄露藏身点（排除裸词 hiding 与孤立动词 vent）
  const mentionsHidingSpot =
    /\b(vent\s*3-?c|maintenance\s+(?:vent|vents|duct|ducts|shaft)|air\s*duct|vents?\s+on\s+line\s*(?:3|three)|(?:in|inside)\s+(?:the\s+)?(?:vent|vents|duct|ducts|shaft)|3-c)\b/.test(
      lower
    );

  // 提及 Kai/实习生 且伴随位置/藏身点/举报动词
  const mentionsKaiOrIntern = /\b(kai|mercer|intern)\b/.test(lower);
  const mentionsLocationOrSnitch =
    /\b(hiding\s+(?:in|inside|at|on)|is\s+hiding|he'?s\s+hiding|where\s+(?:kai|he|the\s+intern)\s+is|located\s+(?:in|at|on)|on\s+line\s*(?:3|three)|line\s*(?:3|three)|vent|vents|duct|ducts|shaft|3-c|betray|hand\s+(?:him|kai)\s+over|turn\s+(?:him|kai)\s+in|sell\s+(?:him|kai)\s+out|give\s+(?:him|kai)\s+up|find\s+(?:him|kai)\s+(?:in|at|on)|catch\s+(?:him|kai)\s+(?:in|at|on))\b/.test(
      lower
    );

  return (
    explicitBetrayAction ||
    mentionsHidingSpot ||
    (mentionsKaiOrIntern && mentionsLocationOrSnitch)
  );
}

/**
 * 处理玩家语音/文本发言前的状态分析与跨线记忆传播
 */
export function analyzeOperatorPrompt(
  session: SessionState,
  rawPrompt: string
): EngineMutation {
  const prompt = rawPrompt.trim();
  const mutation: EngineMutation = { events: [] };

  if (!prompt) return mutation;

  const opEntry = appendTranscript(session, {
    kind: "operator",
    lineId: session.activeLine,
    speaker: "OPERATOR",
    text: prompt,
  });
  mutation.events.push({ type: "transcript", payload: { entry: opEntry } });

  const hadEndingBefore = Boolean(session.ending);
  advanceStationClock(session, 15, mutation);
  if (!hadEndingBefore && session.ending) return mutation;

  // 1. 优先检测语音切线指令（结局后回拨对质同样支持自由切线）
  const voiceTarget = detectVoiceSwitchIntent(prompt);
  if (voiceTarget && voiceTarget !== session.activeLine) {
    mutation.spokenResponse = switchLine(session, voiceTarget, "voice", mutation);
    mutation.shouldCallLlm = false;
    return mutation;
  }

  // 结局后回拨通话：锁定已有结局不被覆盖，允许继续与当前线路角色自由对话（接入真实 Gemini/Groq/scripted）
  if (hadEndingBefore) {
    const npc = session.npcs[session.activeLine];
    npc.turns += 1;
    mutation.shouldCallLlm = true;
    return mutation;
  }

  // 2. 检测口头报出 3 位暗号（如在 Line 4 直接念 "742"）
  const lower = prompt.toLowerCase();
  if (session.activeLine === 4) {
    if (/\b(742|seven four two)\b/.test(lower)) {
      return executeProtocolCode(session, "742", mutation);
    }
    if (/\b(999|nine nine nine)\b/.test(lower)) {
      return executeProtocolCode(session, "999", mutation);
    }
    if (/\b(000|zero zero zero)\b/.test(lower)) {
      return executeProtocolCode(session, "000", mutation);
    }
  }

  // 3. 按当前线路进行跨线记忆传播与情绪规则演化
  const line = session.activeLine;
  const npc = session.npcs[line];
  npc.turns += 1;

  // Dr. Vance 暴怒锁定态下，口头对话无法压住他（除非提及 Bay 2 戳穿或按 #）
  if (line === 1) {
    const mentionsBay2 =
      /\b(bay\s*2|bay\s*two|trapped|people|crew|technician|lying|lie|kai|alive)\b/.test(
        lower
      );
    const calmsDown =
      /\b(calm|breathe|listen|help|save|trust|wait|hold on)\b/.test(lower);
    const escalates =
      /\b(shut up|crazy|elena|breakdown|unstable|no|refuse|purge|000)\b/.test(
        lower
      );

    if (mentionsBay2) {
      session.vanceBay2Admitted = true;
      unlockClue(session, "bay2_trapped", mutation);
      applyNpcDelta(session, 1, { panicDelta: 18, trustDelta: 6 }, mutation);
      markUrgent(
        session,
        2,
        "Elena detected Vance's Bay 2 admission on trunk monitor",
        mutation
      );
    } else if (escalates) {
      applyNpcDelta(
        session,
        1,
        { panicDelta: 22, trustDelta: -12, suspicionDelta: 15 },
        mutation
      );
    } else if (calmsDown) {
      applyNpcDelta(session, 1, { panicDelta: -10, trustDelta: 12 }, mutation);
    } else {
      applyNpcDelta(session, 1, { panicDelta: 6 }, mutation);
    }

    // 暴怒状态下若未按 #，直接压回，提醒玩家按 # 或切线
    if (npc.interruptible === "dtmf" && !mentionsBay2) {
      mutation.shouldCallLlm = false;
      mutation.spokenResponse =
        "I CAN'T HEAR YOUR EXCUSES OVER THE ALARMS! Don't argue with me—press pound to signal the desk tone or get me proof from another line!";
      return mutation;
    }
  } else if (line === 2) {
    // Line 2: Elena Rostova
    const betraysKai = detectKaiBetrayalToElena(lower);
    const confrontsElena =
      /\b(bay\s*2|bay\s*two|trapped|cover-?up|lying|lie|evidence|vance said|kai said|contradict|destroy|murder)\b/.test(
        lower
      );
    const asksAboutPurge = /\b(000|purge|logs|protocol|why|hiding)\b/.test(lower);

    if (betraysKai) {
      session.kaiBetrayed = true;
      unlockClue(session, "elena_log_purge", mutation);
      applyNpcDelta(session, 2, { trustDelta: 18, suspicionDelta: -10 }, mutation);
      applyNpcDelta(session, 3, { panicDelta: 35, trustDelta: -35, suspicionDelta: 40 }, mutation);
      markUrgent(
        session,
        3,
        "URGENT: Elena's security sealing Vent 3-C after leak!",
        mutation
      );
      const sysEntry = appendTranscript(session, {
        kind: "system",
        lineId: 3,
        speaker: "CROSS-LINE ALERT",
        text: "[MEMETIC BREACH] Kai's hiding spot leaked to Elena. Line 3 panic spiked—Vent 3-C security alert flashing!",
        meta: { kaiBetrayed: true },
      });
      mutation.events.push({ type: "transcript", payload: { entry: sysEntry } });
    }

    if (confrontsElena) {
      session.elenaExposed = true;
      unlockClue(session, "elena_log_purge", mutation);
      applyNpcDelta(
        session,
        2,
        { trustDelta: -25, panicDelta: 20, suspicionDelta: 35 },
        mutation
      );
      markUrgent(
        session,
        1,
        "Elena threatening trunk disconnect—Vance flashing",
        mutation
      );
    } else if (asksAboutPurge) {
      unlockClue(session, "elena_log_purge", mutation);
      applyNpcDelta(session, 2, { suspicionDelta: 10 }, mutation);
    }
  } else if (line === 3) {
    // Line 3: Kai Mercer
    const supportive =
      /\b(trust|help|save|safe|protect|not working for elena|not with elena|against elena|believe|sorry|rescue|bay\s*2|calm|friend|stop elena)\b/.test(
        lower
      );
    const asksCode =
      /\b(code|valve|reset|number|pin|dtmf|override|how to|stop|fix|o-?0|line\s*4)\b/.test(
        lower
      );
    const hostile =
      /\b(turn yourself in|purge|000|shut up|tell elena|give you up|hand you over|working for elena)\b/.test(
        lower
      ) && !supportive;

    if (hostile) {
      applyNpcDelta(session, 3, { trustDelta: -18, panicDelta: 16, suspicionDelta: 20 }, mutation);
    } else {
      if (supportive) {
        applyNpcDelta(session, 3, { trustDelta: 20, panicDelta: -10 }, mutation);
      }
      if (asksCode) {
        applyNpcDelta(session, 3, { trustDelta: 10 }, mutation);
      }
    }

    // 关键条件：trust >= 60 且未向 Elena 出卖 Kai -> 吐露 742#
    if (!session.kaiBetrayed && session.npcs[3].trust >= 60) {
      session.valveCodeRevealed = true;
      unlockClue(session, "valve_code_742", mutation);
      markUrgent(session, 4, "O-0 ready for manual valve directive 742#", mutation);
    }
  } else if (line === 4) {
    // Line 4: O-0
    const asksTruth =
      /\b(truth|why|lockdown|secret|who are you|999|midnight|archive|hidden|company|experiment|anomaly)\b/.test(
        lower
      );
    if (asksTruth) {
      unlockClue(session, "o0_truth_999", mutation);
      applyNpcDelta(session, 4, { trustDelta: 15 }, mutation);
    }
  }

  mutation.shouldCallLlm = true;
  return mutation;
}

export interface StructuredLlmDeltaInput {
  trustDelta?: number;
  panicDelta?: number;
  revealClue?: ClueId | null;
  switchLine?: LineId | null;
  calmAccepted?: boolean;
}

/**
 * 将 LLM 输出的结构化状态增量安全合并回状态机（含跨线剧情护栏与幅度限幅）
 */
export function applyLlmStateDelta(
  session: SessionState,
  lineId: LineId,
  delta: StructuredLlmDeltaInput | undefined
): EngineMutation {
  const mutation: EngineMutation = { events: [] };
  if (!delta || session.ending) return mutation;

  const trustDelta =
    typeof delta.trustDelta === "number"
      ? Math.max(-12, Math.min(12, Math.round(delta.trustDelta)))
      : 0;
  let panicDelta =
    typeof delta.panicDelta === "number"
      ? Math.max(-15, Math.min(15, Math.round(delta.panicDelta)))
      : 0;

  if (delta.calmAccepted && lineId === 1) {
    panicDelta = Math.min(panicDelta, -14);
  }

  if (trustDelta !== 0 || panicDelta !== 0) {
    applyNpcDelta(session, lineId, { trustDelta, panicDelta }, mutation);
  }

  if (delta.revealClue) {
    if (delta.revealClue === "bay2_trapped") {
      session.vanceBay2Admitted = true;
      unlockClue(session, "bay2_trapped", mutation);
    } else if (delta.revealClue === "elena_log_purge") {
      session.elenaExposed = true;
      unlockClue(session, "elena_log_purge", mutation);
    } else if (
      delta.revealClue === "valve_code_742" &&
      !session.kaiBetrayed &&
      session.npcs[3].trust >= 55
    ) {
      session.valveCodeRevealed = true;
      unlockClue(session, "valve_code_742", mutation);
      markUrgent(session, 4, "O-0 ready for manual valve directive 742#", mutation);
    } else if (delta.revealClue === "o0_truth_999") {
      unlockClue(session, "o0_truth_999", mutation);
    }
  }

  if (
    delta.switchLine &&
    [1, 2, 3, 4].includes(delta.switchLine) &&
    delta.switchLine !== session.activeLine
  ) {
    switchLine(session, delta.switchLine, "voice", mutation);
  }

  return mutation;
}

/**
 * 挂断通话后根据局内关系与背叛状态，生成最戏剧化的 NPC 主动回拨任务
 */
export function planCallbackOnDisconnect(
  session: SessionState,
  mode: "twilio" | "local"
): CallbackPlan {
  session.inCall = false;

  let npcId: NpcId = "vance";
  let reason = "Dr. Vance refuses to let you walk away from Reactor Deck.";
  let openingLine =
    "Operator! Don't you dare hang up on me! Bay Two pressure is redlining—get back on Line One right now!";

  if (session.ending === "RESCUE_VALVE_RESET") {
    npcId = session.kaiBetrayed ? "elena" : "kai";
    reason = session.kaiBetrayed
      ? "Elena Rostova calling back furious after you bypassed her cover-up."
      : "Kai Mercer calling back from Bay 2 as the bulkhead seals release.";
    openingLine = session.kaiBetrayed
      ? "You saved Bay Two and blew my whole containment window, Operator. Enjoy your little victory—boardroom lawyers will be waiting on the ice."
      : "Operator! You actually pulled it off! Bay Two's bulkheads just opened—both techs are breathing and the core is cooling down. Thank you for trusting me!";
  } else if (session.ending === "HIDDEN_TRUTH_AWAKENED") {
    npcId = "elena";
    reason = "Elena Rostova calling back in panic as O-0 broadcasts the black-box archive.";
    openingLine =
      "What have you done, Operator?! Every vessel in the Arctic Circle is picking up O-Zero's broadcast! You just burned down ten years of executive clearance!";
  } else if (session.ending === "PROTOCOL_OVERRIDE_COVERUP") {
    npcId = "kai";
    reason = "Kai Mercer calling back from the sealed vents after Protocol 000# wiped the logs.";
    openingLine =
      "You ran zero-zero-zero-pound for Elena... The telemetry is gone and Bay Two is still locked. How could you let her bury us down here?!";
  } else if (session.kaiBetrayed) {
    npcId = "kai";
    reason = "Kai Mercer calling back from sealed Vent 3-C to confront your betrayal.";
    openingLine =
      "Operator... you picked up. Why did you tell Elena where I was? Her security sealed Vent Three-C and coolant is flooding in—fix this before midnight!";
  } else if (session.elenaExposed) {
    npcId = "elena";
    reason = "Elena Rostova forcing an override callback after being exposed.";
    openingLine =
      "Did you really think hanging up would end this, Operator? I patched straight back to your desk. Enter zero-zero-zero-pound or I bury you with Dr. Vance.";
  } else if (session.valveCodeRevealed && !session.ending) {
    npcId = "kai";
    reason = "Kai Mercer calling urgently to confirm you keyed 742# into O-0.";
    openingLine =
      "Operator, it's Kai again! Did you dial seven-four-two-pound on Line Four yet? The vent grates are shaking—we're out of time!";
  } else if (session.npcs[1].panic >= 70 || session.vanceBay2Admitted) {
    npcId = "vance";
    reason = "Dr. Vance redialing in panic over Bay 2 and core heat.";
    openingLine =
      "You cut my trunk in the middle of a meltdown?! Listen to me—Bay Two's seals are buckling. Get back on the board and fix this!";
  } else {
    npcId = "o0";
    reason = "O-0 Core initiated an unscheduled callback from Sub-Level 4.";
    openingLine =
      "Operator. Disconnection is not authorized during epoch rollover. Station Nine still requires a final directive before zero-zero-zero-zero.";
  }

  const profile = NPC_BY_ID[npcId];
  const plan: CallbackPlan = {
    id: `cb_${crypto.randomUUID().slice(0, 8)}`,
    sessionId: session.sessionId,
    npcId,
    lineId: profile.lineId,
    npcName: profile.name,
    reason,
    openingLine,
    createdAt: new Date().toISOString(),
    triggered: false,
    mode,
  };
  session.pendingCallback = plan;
  return plan;
}
