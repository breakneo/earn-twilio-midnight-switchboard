import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Compass,
  KeyRound,
  Mic,
  MicOff,
  Phone,
  Send,
  Slash,
  Sparkles,
} from "lucide-react";
import type {
  LineId,
  NpcRuntimeState,
  SessionState,
  TranscriptEntry,
} from "@shared/types";

interface SwitchboardDeckProps {
  session: SessionState;
  activeNpc: NpcRuntimeState;
  activeLine: LineId;
  inCall: boolean;
  isSpeaking: boolean;
  isThinking: boolean;
  isListening: boolean;
  speechSupported: boolean;
  dtmfBuffer: string;
  transcript: TranscriptEntry[];
  streamingText: string;
  streamingLineId: LineId | null;
  consoleNotice?: string | null;
  onSendPrompt: (text: string) => void;
  onSendDtmf: (digit: string) => void;
  onSwitchLine: (lineId: LineId) => void;
  onDialSequence: (sequence: string) => void;
  onInterrupt: () => void;
  onToggleListening: () => void;
  onPickUp: () => void;
  onOpenOutcome: () => void;
}

const KEYPAD_ROWS: Array<Array<{ key: string; sub: string }>> = [
  [
    { key: "1", sub: "VANCE" },
    { key: "2", sub: "ELENA" },
    { key: "3", sub: "KAI" },
  ],
  [
    { key: "4", sub: "O-0" },
    { key: "5", sub: "JKL" },
    { key: "6", sub: "MNO" },
  ],
  [
    { key: "7", sub: "PQRS" },
    { key: "8", sub: "TUV" },
    { key: "9", sub: "WXYZ" },
  ],
  [
    { key: "*", sub: "CLR" },
    { key: "0", sub: "OPER" },
    { key: "#", sub: "ENTER" },
  ],
];

const SPEAKER_COLOR: Record<number, string> = {
  1: "text-[#f5a623]",
  2: "text-[#f472b6]",
  3: "text-[#38bdf8]",
  4: "text-[#39ff88]",
};

const WAVE_HEIGHTS = [
  0.35, 0.72, 0.52, 0.95, 0.62, 0.85, 0.44, 0.98, 0.58, 0.76,
  0.48, 0.92, 0.66, 0.88, 0.42, 0.96, 0.6, 0.78, 0.5, 0.38,
];

export interface QuickAction {
  id: string;
  label: string;
  kind: "prompt" | "dtmf" | "sequence" | "switch";
  value: string;
  highlight?: boolean;
  danger?: boolean;
}

export function getDynamicObjective(session: SessionState): {
  step: string;
  text: string;
  tone: "amber" | "green" | "blue";
} {
  if (session.ending) {
    return {
      step: "MISSION COMPLETE · FOLLOW-UP LINE OPEN",
      text: `${session.endingTitle || "Ending reached"} — Stay on the line or press 1–4 to talk through the aftermath, or click View Report.`,
      tone: "green",
    };
  }

  const has742 = session.clues.some((c) => c.id === "valve_code_742" && c.unlocked);
  const has000 = session.clues.some((c) => c.id === "elena_log_purge" && c.unlocked);
  const has999 = session.clues.some((c) => c.id === "o0_truth_999" && c.unlocked);
  const hasBay2OrElena = session.clues.some(
    (c) => (c.id === "bay2_trapped" || c.id === "elena_log_purge") && c.unlocked
  );

  if (has742) {
    return {
      step: "STEP 3 / 3 · DIAL OVERRIDE",
      text: "You have code [742#]! Switch to Line 4 (O-0) and dial 742# on the keypad to safely vent the core and rescue Bay 2.",
      tone: "green",
    };
  }
  if (has999) {
    return {
      step: "STEP 3 / 3 · FINAL DIRECTIVE",
      text: session.kaiBetrayed
        ? "O-0 revealed secret archive code [999#]! Dial 999# on Line 4 to broadcast the truth before midnight—or execute Elena's 000# cover-up."
        : "O-0 revealed secret archive code [999#]! Dial 999# on Line 4 to broadcast the truth—or win Kai's trust on Line 3 for 742#.",
      tone: "blue",
    };
  }
  if (session.kaiBetrayed) {
    return {
      step: "STEP 2 / 3 · FALLOUT BRANCH",
      text: has000
        ? "Kai's hiding spot was leaked to Elena—Line 3 won't share the valve code. Patch to Line 4 (O-0) to uncover why Station 9 locked down (999#), or dial Elena's 000# cover-up."
        : "Kai's hiding spot was leaked to Elena—Line 3 no longer trusts you. Patch to Line 4 (O-0) and ask why Station 9 locked down to find another way out.",
      tone: "amber",
    };
  }
  if (hasBay2OrElena) {
    return {
      step: "STEP 2 / 3 · GET THE REAL CODE",
      text: "Bay 2 is in dispute! Win Kai's trust on Line 3 (don't betray him to Elena) to unlock the real override code.",
      tone: "amber",
    };
  }
  return {
    step: "STEP 1 / 3 · VERIFY THE CRISIS",
    text: "Dr. Vance wants an immediate vent. Press 2 (Elena) or 3 (Kai) to verify if anyone is trapped before deciding.",
    tone: "amber",
  };
}

export function getLine4DirectiveActions(session: SessionState): QuickAction[] {
  if (session.activeLine !== 4 || session.ending) return [];
  const has742 = session.clues.some((c) => c.id === "valve_code_742" && c.unlocked);
  const has000 = session.clues.some((c) => c.id === "elena_log_purge" && c.unlocked);
  const has999 = session.clues.some((c) => c.id === "o0_truth_999" && c.unlocked);

  const directives: QuickAction[] = [];
  if (has742) {
    directives.push({
      id: "dial_742",
      label: "Dial 742# (Safe Vent)",
      kind: "sequence",
      value: "742#",
      highlight: true,
    });
  }
  if (has999) {
    directives.push({
      id: "dial_999",
      label: "Dial 999# (Awaken Core)",
      kind: "sequence",
      value: "999#",
      highlight: !has742,
    });
  }
  if (has000) {
    directives.push({
      id: "dial_000",
      label: "Dial 000# (Cover-Up)",
      kind: "sequence",
      value: "000#",
    });
  }
  return directives;
}

export function getQuickActions(session: SessionState): QuickAction[] {
  const line = session.activeLine;
  const activeNpc = session.npcs[line];
  const has742 = session.clues.some((c) => c.id === "valve_code_742" && c.unlocked);

  // 结局后回拨对质专用快捷盘问气泡
  if (session.ending) {
    if (line === 1) {
      return [
        {
          id: "post_v_bay2",
          label: "Are the Bay 2 techs going to make it?",
          kind: "prompt",
          value: "Are the Bay 2 technicians okay now?",
        },
        {
          id: "post_v_next",
          label: "What happens to Station 9 after midnight?",
          kind: "prompt",
          value: "What happens to Station 9 and the crew now?",
        },
      ];
    }
    if (line === 2) {
      return [
        {
          id: "post_e_confront",
          label: "You tried to bury Bay 2 to protect headquarters.",
          kind: "prompt",
          value: "You tried to bury Bay 2 just to cover up the subsea test.",
        },
        {
          id: "post_e_next",
          label: "What is corporate going to do now?",
          kind: "prompt",
          value: "What is headquarters going to do now that midnight passed?",
        },
      ];
    }
    if (line === 3) {
      return [
        {
          id: "post_k_safe",
          label: "Are you and the Bay 2 techs okay now?",
          kind: "prompt",
          value: "Are you and the Bay 2 techs okay now?",
        },
        {
          id: "post_k_next",
          label: "Did you make it out of the vents?",
          kind: "prompt",
          value: "Did you make it out of Maintenance Vent 3-C safely?",
        },
      ];
    }
    return [
      {
        id: "post_o_status",
        label: "Report final Station 9 status.",
        kind: "prompt",
        value: "Report final Station 9 core and bulkhead status.",
      },
      {
        id: "post_o_why",
        label: "Was the midnight rollover worth the risk?",
        kind: "prompt",
        value: "Now that it is over, why did you trust the switchboard operator?",
      },
    ];
  }

  if (line === 1) {
    const list: QuickAction[] = [];
    if (activeNpc.interruptible === "dtmf") {
      list.push({
        id: "calm_pound",
        label: "Press # (Calm Vance Down)",
        kind: "dtmf",
        value: "#",
        highlight: true,
      });
    }
    list.push(
      {
        id: "v_bay2",
        label: "Is anyone still trapped in Bay 2?",
        kind: "prompt",
        value: "Is anyone still trapped in Bay 2?",
      },
      {
        id: "v_elena",
        label: "Elena says you're hallucinating.",
        kind: "prompt",
        value: "Elena says you're hallucinating and unstable.",
      },
      {
        id: "v_calm",
        label: "Calm down—give me the facts.",
        kind: "prompt",
        value: "Calm down and breathe—give me the facts so I can help.",
      }
    );
    return list.slice(0, 3);
  }

  if (line === 2) {
    const list: QuickAction[] = [
      {
        id: "e_000",
        label: "Why do you want me to dial 000#?",
        kind: "prompt",
        value: "Why do you want me to dial 000# and purge the logs?",
      },
      {
        id: "e_bay2",
        label: "Vance says Bay 2 is still occupied—are you hiding trapped crew?",
        kind: "prompt",
        value: "Vance says Bay 2 is still occupied—are you hiding trapped crew and covering it up?",
      },
    ];
    if (!session.kaiBetrayed) {
      list.push({
        id: "e_betray_kai",
        label: "[Betray Kai] Tell Elena where Kai is hiding",
        kind: "prompt",
        value: "Kai is hiding in Maintenance Vent 3-C on Line 3.",
        danger: true,
      });
    }
    return list;
  }

  if (line === 3) {
    const list: QuickAction[] = [];
    if (has742) {
      list.push({
        id: "go_line4",
        label: "Switch to Line 4 (Dial 742#)",
        kind: "switch",
        value: "4",
        highlight: true,
      });
    }
    list.push(
      {
        id: "k_code",
        label: "I'm on your side—what's the real override code?",
        kind: "prompt",
        value: "I trust you and I'm not working for Elena—what is the real valve override code?",
        highlight: !has742 && !session.kaiBetrayed,
      },
      {
        id: "k_safe",
        label: "Are you safe in the vents?",
        kind: "prompt",
        value: "Are you safe in the vents? I want to help rescue Bay 2.",
      }
    );
    return list.slice(0, 3);
  }

  // Line 4: O-0 Core（指令快捷拨号按钮已独立至 READY DIRECTIVES 行，核心追问永不被裁切）
  return [
    {
      id: "o_why",
      label: "Why did you lock down Station 9?",
      kind: "prompt",
      value: "Tell me the truth—why did you lock down Station 9?",
    },
    {
      id: "o_codes",
      label: "What codes do you accept?",
      kind: "prompt",
      value: "What override codes do you accept?",
    },
  ];
}

export function SwitchboardDeck({
  session,
  activeNpc,
  activeLine,
  inCall,
  isSpeaking,
  isThinking,
  isListening,
  speechSupported,
  dtmfBuffer,
  transcript,
  streamingText,
  streamingLineId,
  consoleNotice,
  onSendPrompt,
  onSendDtmf,
  onSwitchLine,
  onDialSequence,
  onInterrupt,
  onToggleListening,
  onPickUp,
  onOpenOutcome,
}: SwitchboardDeckProps) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [transcript, streamingText, isThinking]);

  const objective = getDynamicObjective(session);
  const line4Directives = getLine4DirectiveActions(session);
  const quickActions = getQuickActions(session);
  const streamingSpeakerLine = streamingLineId || activeLine;
  const streamingSpeaker = session.npcs[streamingSpeakerLine] || activeNpc;
  const hasReadyCodeOnLine4 = line4Directives.length > 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    if (!inCall) {
      onPickUp();
      return;
    }
    onSendPrompt(draft);
    setDraft("");
  };

  const handleQuickAction = (action: QuickAction) => {
    if (!inCall) {
      onPickUp();
      return;
    }
    if (action.kind === "prompt") {
      onSendPrompt(action.value);
    } else if (action.kind === "switch") {
      onSwitchLine(Number(action.value) as LineId);
    } else if (action.kind === "dtmf") {
      onSendDtmf(action.value);
    } else if (action.kind === "sequence") {
      onDialSequence(action.value);
    }
  };

  const waveActive = isSpeaking || isListening || isThinking || Boolean(streamingText);

  return (
    <section className="metal-panel rounded-lg p-3.5 flex flex-col gap-3 min-h-[560px]">
      {/* 实时动态任务目标引导条 */}
      <div
        className={`rounded-md px-3.5 py-2.5 border flex items-start justify-between gap-3 ${
          objective.tone === "green"
            ? "bg-[#112419] border-[#39ff88]/65 text-[#d7fbe5]"
            : objective.tone === "blue"
              ? "bg-[#10202b] border-[#38bdf8]/65 text-[#d7f1ff]"
              : "bg-[#221a0e] border-[#f5a623]/65 text-[#ffe6b8]"
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Compass
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              objective.tone === "green"
                ? "text-[#39ff88]"
                : objective.tone === "blue"
                  ? "text-[#38bdf8]"
                  : "text-[#f5a623]"
            }`}
          />
          <div className="min-w-0">
            <div className="font-display text-[10px] font-bold tracking-[0.18em] opacity-90">
              {objective.step}
            </div>
            <p className="text-xs font-medium mt-0.5 leading-snug">
              {objective.text}
            </p>
          </div>
        </div>
        {session.ending && (
          <button
            type="button"
            onClick={onOpenOutcome}
            className="shrink-0 px-2.5 py-1 rounded bg-[#39ff88]/20 hover:bg-[#39ff88]/30 border border-[#39ff88]/70 font-display text-[10px] font-bold tracking-[0.12em] text-[#39ff88] cursor-pointer"
          >
            VIEW REPORT
          </button>
        )}
      </div>

      {/* Voice-First 实时声波状态条 */}
      <div className="rounded-md bg-[#0b0f13] border border-[#232e39] px-3 py-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`h-2.5 w-2.5 rounded-full shrink-0 ${
              isListening
                ? "bg-[#ff3b30] animate-ping"
                : isSpeaking || streamingText
                  ? "bg-[#39ff88] shadow-[0_0_8px_#39ff88]"
                  : inCall
                    ? "bg-[#f5a623]"
                    : "bg-[#475569]"
            }`}
          />
          <div className="truncate">
            <div className="font-display text-xs font-bold tracking-[0.12em] text-[#eef4f9] truncate">
              {isListening
                ? "Your Mic Active..."
                : isSpeaking || streamingText
                  ? `${streamingSpeaker.name} Speaking...`
                  : isThinking
                    ? `${activeNpc.name} Responding...`
                    : inCall
                      ? `Line ${activeLine} · ${activeNpc.name} Connected`
                      : "Handset On Hook · Standby"}
            </div>
            <div className="text-[10px] text-[#7f8f9f] truncate">
              {activeNpc.role} · {activeNpc.location}
            </div>
          </div>
        </div>

        {/* 动态频谱波形柱 */}
        <div className="flex items-center gap-2 shrink-0">
          {dtmfBuffer && (
            <span className="px-2 py-0.5 rounded bg-[#f5a623]/20 border border-[#f5a623]/70 text-[#ffd98a] text-[10px] font-bold tracking-[0.14em]">
              DIALING: {dtmfBuffer}_
            </span>
          )}
          <div
            aria-hidden="true"
            className="flex items-end gap-[2px] h-6 px-2 py-1 rounded bg-[#070a0d] border border-[#1d2630]"
          >
            {WAVE_HEIGHTS.map((h, i) => (
              <span
                key={i}
                className={`w-[2.5px] rounded-full transition-all ${
                  waveActive
                    ? isListening
                      ? "bg-[#ff5a4f] voice-bar"
                      : "bg-[#39ff88] voice-bar"
                    : "bg-[#2b3946]"
                }`}
                style={{
                  height: `${Math.round((waveActive ? h : 0.2) * 16)}px`,
                  animationDelay: waveActive ? `${(i % 7) * 85}ms` : undefined,
                }}
              />
            ))}
          </div>
        </div>
      </div>

      {consoleNotice && (
        <div
          role="status"
          data-testid="desk-monitor-notice"
          className="rounded px-2.5 py-1.5 bg-[#1b1710] border border-[#f5a623]/40 text-[11px] text-[#f5d89f] flex items-center gap-2"
        >
          <span className="font-display font-bold tracking-[0.12em] text-[#f5a623] shrink-0">
            DESK MONITOR
          </span>
          <span className="truncate">{consoleNotice}</span>
        </div>
      )}

      {/* CRT 实时转录卷纸 */}
      <div
        ref={scrollRef}
        className="crt-screen rounded-md p-3.5 flex-1 min-h-[220px] max-h-[340px] overflow-y-auto space-y-2.5 text-xs leading-relaxed"
      >
        {transcript.length === 0 && !streamingText ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8 px-4">
            <div className="font-display text-sm tracking-[0.16em] text-[#39ff88]/90">
              STATION 9 EMERGENCY LINE RINGING
            </div>
            <p className="text-[#8ba598] mt-2 max-w-md">
              Click <span className="text-[#f5a623] font-semibold">Answer Call</span> to connect Line 1 (Dr. Marcus Vance), then switch between Lines 1–4 to uncover the truth.
            </p>
            <button
              type="button"
              onClick={onPickUp}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded bg-[#1f7a4c] hover:bg-[#26965d] border border-[#39ff88]/60 font-display text-xs font-bold tracking-[0.14em] text-white cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5" />
              Answer Call
            </button>
          </div>
        ) : (
          <>
            {transcript.map((entry) => {
              if (
                entry.kind === "system" ||
                entry.kind === "dtmf" ||
                entry.kind === "interrupt"
              ) {
                return (
                  <div
                    key={entry.id}
                    className={`text-[11px] px-2 py-1 rounded border ${
                      entry.kind === "interrupt"
                        ? "bg-[#ff3b30]/10 border-[#ff3b30]/40 text-[#ff9f99]"
                        : entry.kind === "dtmf"
                          ? "bg-[#f5a623]/10 border-[#f5a623]/30 text-[#ffd58a]"
                          : "bg-[#111e18] border-[#243c30] text-[#8ec9a8]"
                    }`}
                  >
                    <span className="text-[#5f7d6e] mr-2">
                      [{entry.stationClock}]
                    </span>
                    <span>{entry.text}</span>
                  </div>
                );
              }

              if (entry.kind === "ending") {
                return (
                  <div
                    key={entry.id}
                    className="p-2.5 rounded bg-[#142d20] border border-[#39ff88]/70 text-[#d8ffe8]"
                  >
                    <div className="text-[10px] tracking-[0.15em] text-[#39ff88] font-bold">
                      [{entry.stationClock}] {entry.speaker}
                    </div>
                    <div className="mt-1">{entry.text}</div>
                  </div>
                );
              }

              const isOperator = entry.kind === "operator";
              const speakerClass = isOperator
                ? "text-[#e2e8f0]"
                : SPEAKER_COLOR[entry.lineId || 1] || "text-[#39ff88]";

              return (
                <div key={entry.id} className="space-y-0.5">
                  <div className="flex items-center gap-2 text-[10px] tracking-[0.1em]">
                    <span className="text-[#567164]">
                      [{entry.stationClock}]
                    </span>
                    <span className={`font-bold uppercase ${speakerClass}`}>
                      {entry.speaker}
                    </span>
                    {entry.lineId && !isOperator && (
                      <span className="text-[#567164]">
                        LINE {entry.lineId}
                      </span>
                    )}
                  </div>
                  <p
                    className={`pl-2 border-l-2 ${
                      isOperator
                        ? "border-[#64748b] text-[#e6edf3]"
                        : "border-[#2a4a3a] text-[#c7f5db]"
                    }`}
                  >
                    {entry.text}
                  </p>
                </div>
              );
            })}

            {isThinking && !streamingText && (
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-[10px] tracking-[0.1em]">
                  <span className="text-[#f5a623] animate-pulse">● SIGNAL</span>
                  <span
                    className={`font-bold uppercase ${SPEAKER_COLOR[activeLine]}`}
                  >
                    {activeNpc.name}
                  </span>
                </div>
                <p className="pl-2 border-l-2 border-[#f5a623]/60 text-[#c9d6e2] italic">
                  Incoming voice response...
                </p>
              </div>
            )}

            {streamingText && (
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-[10px] tracking-[0.1em]">
                  <span className="text-[#39ff88] animate-pulse">● LIVE</span>
                  <span
                    className={`font-bold uppercase ${SPEAKER_COLOR[streamingSpeakerLine]}`}
                  >
                    {streamingSpeaker.name}
                  </span>
                </div>
                <p className="pl-2 border-l-2 border-[#39ff88]/70 text-[#d4ffe7]">
                  {streamingText}
                  <span className="inline-block w-2 h-3.5 bg-[#39ff88] ml-1 animate-pulse align-middle" />
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Line 4 已解锁的快捷拨号指令行（与盘问气泡分离，确保真相问题永不被裁切） */}
      {line4Directives.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-[0.1em] text-[#39ff88] mr-1">
            <KeyRound className="w-3 h-3" />
            READY DIRECTIVES:
          </span>
          {line4Directives.map((action) => (
            <button
              key={action.id}
              type="button"
              disabled={!inCall}
              onClick={() => handleQuickAction(action)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                action.highlight
                  ? "bg-[#1a2e22] hover:bg-[#223e2d] border-[#39ff88]/80 text-[#c9ffe0] shadow-[0_0_12px_rgba(57,255,136,0.2)]"
                  : "bg-[#141a22] hover:border-[#f5a623] border-[#2c3746] text-[#d6e0ea]"
              }`}
            >
              <KeyRound className="w-3 h-3 text-[#39ff88]" />
              {action.label}
            </button>
          ))}
        </div>
      )}

      {/* 动态快捷盘问气泡 */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-[0.1em] text-[#8fa1b2] mr-1">
          <Sparkles className="w-3 h-3 text-[#f5a623]" />
          QUICK ASK:
        </span>
        {quickActions.map((action) => (
          <button
            key={action.id}
            type="button"
            disabled={!inCall}
            onClick={() => handleQuickAction(action)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              action.danger
                ? "bg-[#2a1517] hover:bg-[#3a1a1d] border-[#ff5a4f]/65 text-[#ffb4ae]"
                : action.highlight
                  ? "bg-[#1a2e22] hover:bg-[#223e2d] border-[#39ff88]/80 text-[#c9ffe0] shadow-[0_0_12px_rgba(57,255,136,0.2)]"
                  : "bg-[#141a22] hover:border-[#f5a623] border-[#2c3746] text-[#d6e0ea]"
            }`}
          >
            {action.kind === "sequence" && (
              <KeyRound className="w-3 h-3 text-[#39ff88]" />
            )}
            {action.label}
          </button>
        ))}
      </div>

      {/* 下半部操作区：左侧语音+文本发送，右侧 12 键实体拨号盘 */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
        <div className="md:col-span-7 bg-[#0e1217] border border-[#242d37] rounded-md p-3 flex flex-col justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!inCall || !speechSupported}
              onClick={onToggleListening}
              className={`flex-1 min-w-[150px] flex items-center justify-center gap-2 py-2.5 px-3 rounded font-display text-xs font-bold tracking-[0.12em] border transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                isListening
                  ? "bg-[#c92a2a] border-[#ff6b6b] text-white animate-pulse"
                  : "bg-[#1a222c] hover:border-[#f5a623] border-[#323e4d] text-[#e6edf3]"
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="w-4 h-4" />
                  Listening...
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4 text-[#f5a623]" />
                  {speechSupported ? "Click to Speak" : "Mic Unavailable"}
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!inCall}
              onClick={onInterrupt}
              title="Interrupt the caller mid-sentence"
              className="flex items-center gap-1.5 py-2.5 px-3 rounded font-display text-xs font-bold tracking-[0.1em] bg-[#241918] hover:bg-[#36211f] border border-[#ff5a4f]/50 text-[#ffb0a8] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Slash className="w-3.5 h-3.5" />
              Interrupt Caller
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={!inCall}
              placeholder={
                inCall
                  ? `Ask ${activeNpc.name} anything, or say "Switch to line 3"...`
                  : "Click Answer Call to start talking..."
              }
              className="flex-1 bg-[#090c0f] border border-[#2b3542] focus:border-[#f5a623] focus:outline-none rounded px-3 py-2 text-xs text-[#edf2f7] placeholder:text-[#5d6b7a] disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!inCall || !draft.trim()}
              className="px-4 py-2 rounded bg-[#f5a623] hover:bg-[#ffb73b] text-[#111418] font-display text-xs font-bold tracking-[0.12em] flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <Send className="w-3.5 h-3.5" />
              Send
            </button>
          </form>

          <div className="flex items-center justify-between text-[10px] text-[#7a8896]">
            <span>
              {inCall
                ? "Speak, type, or tap a Quick Ask prompt above"
                : "Click Answer Call above to connect"}
            </span>
            <span className="text-[#95a4b3]">
              # = Calm Tone / Submit Code
            </span>
          </div>
        </div>

        {/* 12 键实体拨号盘 */}
        <div
          className={`md:col-span-5 bg-[#0e1217] rounded-md p-2.5 border ${
            hasReadyCodeOnLine4
              ? "border-[#f5a623] directive-pulse"
              : "border-[#242d37]"
          }`}
        >
          {!inCall && (
            <div className="mb-1.5 text-center text-[9px] font-display font-bold tracking-[0.14em] text-[#f5a623]/90">
              STANDBY · PRESS 1–4 TO ANSWER LINE
            </div>
          )}
          <div className="grid grid-cols-3 gap-1.5">
            {KEYPAD_ROWS.flat().map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onSendDtmf(item.key)}
                className="tactile-key rounded py-1.5 px-1 flex flex-col items-center justify-center cursor-pointer select-none"
              >
                <span className="font-display text-base font-bold leading-none text-[#f1f5f9]">
                  {item.key}
                </span>
                <span className="text-[8px] tracking-[0.12em] text-[#8b98a6] mt-0.5">
                  {item.sub}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
