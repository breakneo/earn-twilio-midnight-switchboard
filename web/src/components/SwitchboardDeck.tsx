import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Mic, MicOff, Send, Slash, Terminal } from "lucide-react";
import type { LineId, NpcRuntimeState, TranscriptEntry } from "@shared/types";

interface SwitchboardDeckProps {
  activeNpc: NpcRuntimeState;
  activeLine: LineId;
  inCall: boolean;
  isSpeaking: boolean;
  isListening: boolean;
  speechSupported: boolean;
  dtmfBuffer: string;
  transcript: TranscriptEntry[];
  streamingText: string;
  endingTitle: string | null;
  endingSummary: string | null;
  onSendPrompt: (text: string) => void;
  onSendDtmf: (digit: string) => void;
  onInterrupt: () => void;
  onToggleListening: () => void;
  onPickUp: () => void;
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
    { key: "#", sub: "CALM/OK" },
  ],
];

const SPEAKER_COLOR: Record<number, string> = {
  1: "text-[#f5a623]",
  2: "text-[#f472b6]",
  3: "text-[#38bdf8]",
  4: "text-[#39ff88]",
};

export function SwitchboardDeck({
  activeNpc,
  activeLine,
  inCall,
  isSpeaking,
  isListening,
  speechSupported,
  dtmfBuffer,
  transcript,
  streamingText,
  endingTitle,
  endingSummary,
  onSendPrompt,
  onSendDtmf,
  onInterrupt,
  onToggleListening,
  onPickUp,
}: SwitchboardDeckProps) {
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [transcript, streamingText]);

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

  return (
    <section className="metal-panel rounded-lg p-3.5 flex flex-col gap-3 min-h-[540px]">
      {/* CRT 顶部条 */}
      <div className="flex items-center justify-between border-b border-[#252e38] pb-2">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-[#39ff88]" />
          <h2 className="font-display text-xs font-bold tracking-[0.18em] text-[#e2e9f0]">
            LIVE TRANSCRIPT TAPE · LINE {activeLine} ({activeNpc.name.toUpperCase()})
          </h2>
        </div>
        <div className="flex items-center gap-2 text-[10px]">
          {dtmfBuffer && (
            <span className="px-2 py-0.5 rounded bg-[#f5a623]/20 border border-[#f5a623]/60 text-[#ffd98a] font-bold tracking-[0.15em]">
              CODE: {dtmfBuffer}_
            </span>
          )}
          <span className="text-[#7e8b99] tracking-[0.12em]">
            {activeNpc.location}
          </span>
        </div>
      </div>

      {/* 结局横幅 */}
      {endingTitle && (
        <div className="rounded-md bg-[#12261b] border border-[#39ff88]/70 px-3.5 py-2.5 text-xs">
          <div className="font-display font-bold tracking-[0.14em] text-[#39ff88]">
            {endingTitle}
          </div>
          {endingSummary && (
            <p className="text-[#c8e7d4] mt-1 leading-relaxed">{endingSummary}</p>
          )}
        </div>
      )}

      {/* CRT 实时转录卷纸 */}
      <div
        ref={scrollRef}
        className="crt-screen rounded-md p-3.5 flex-1 min-h-[260px] max-h-[380px] overflow-y-auto space-y-2.5 text-xs leading-relaxed"
      >
        {transcript.length === 0 && !streamingText ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4">
            <div className="font-display text-sm tracking-[0.16em] text-[#39ff88]/90">
              STATION 9 EMERGENCY TRUNK READY
            </div>
            <p className="text-[#8ba598] mt-2 max-w-md">
              All external relays are down. Press <span className="text-[#f5a623] font-semibold">PICK UP</span> in the top bar to connect Line 1 (Dr. Marcus Vance) and begin your shift.
            </p>
          </div>
        ) : (
          <>
            {transcript.map((entry) => {
              if (entry.kind === "system" || entry.kind === "dtmf" || entry.kind === "interrupt") {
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
                    <span className="text-[#5f7d6e] mr-2">[{entry.stationClock}]</span>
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
                    <span className="text-[#567164]">[{entry.stationClock}]</span>
                    <span className={`font-bold uppercase ${speakerClass}`}>
                      {entry.speaker}
                    </span>
                    {entry.lineId && !isOperator && (
                      <span className="text-[#567164]">LINE {entry.lineId}</span>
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

            {streamingText && (
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-[10px] tracking-[0.1em]">
                  <span className="text-[#39ff88] animate-pulse">● LIVE</span>
                  <span className={`font-bold uppercase ${SPEAKER_COLOR[activeLine]}`}>
                    {activeNpc.name}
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

      {/* 下半部操作区：左侧语音+文本发送，右侧 12 键实体 DTMF 拨号盘 */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
        {/* 语音与文字输入 */}
        <div className="md:col-span-7 bg-[#0e1217] border border-[#242d37] rounded-md p-3 flex flex-col justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!inCall || !speechSupported}
              onClick={onToggleListening}
              className={`flex-1 min-w-[140px] flex items-center justify-center gap-2 py-2.5 px-3 rounded font-display text-xs font-bold tracking-[0.14em] border transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                isListening
                  ? "bg-[#c92a2a] border-[#ff6b6b] text-white animate-pulse"
                  : "bg-[#1a222c] hover:border-[#f5a623] border-[#323e4d] text-[#e6edf3]"
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="w-4 h-4" />
                  LISTENING... STOP
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4 text-[#f5a623]" />
                  {speechSupported ? "TALK ON HANDSET" : "MIC UNAVAILABLE"}
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!inCall}
              onClick={onInterrupt}
              title="Cut off the caller mid-sentence"
              className="flex items-center gap-1.5 py-2.5 px-3 rounded font-display text-xs font-bold tracking-[0.12em] bg-[#241918] hover:bg-[#36211f] border border-[#ff5a4f]/50 text-[#ffb0a8] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Slash className="w-3.5 h-3.5" />
              CUT IN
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
                  ? `Speak or type to ${activeNpc.name} (e.g. "Switch to line 3" or "Who is in Bay 2?")`
                  : "Pick up handset above to transmit..."
              }
              className="flex-1 bg-[#090c0f] border border-[#2b3542] focus:border-[#f5a623] focus:outline-none rounded px-3 py-2 text-xs text-[#edf2f7] placeholder:text-[#5d6b7a] disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!inCall || !draft.trim()}
              className="px-3.5 py-2 rounded bg-[#f5a623] hover:bg-[#ffb73b] text-[#111418] font-display text-xs font-bold tracking-[0.12em] flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <Send className="w-3.5 h-3.5" />
              TX
            </button>
          </form>

          <div className="flex items-center justify-between text-[10px] text-[#7a8896]">
            <span>
              {isSpeaking
                ? `RECEIVING VOICE FROM LINE ${activeLine}...`
                : inCall
                  ? "HANDSET LIVE · VOICE OR TEXT READY"
                  : "HANDSET ON HOOK"}
            </span>
            <span className="text-[#95a4b3]">
              # = CALM TONE / SUBMIT CODE
            </span>
          </div>
        </div>

        {/* 12 键 DTMF 实体拨号盘 */}
        <div className="md:col-span-5 bg-[#0e1217] border border-[#242d37] rounded-md p-2.5">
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
