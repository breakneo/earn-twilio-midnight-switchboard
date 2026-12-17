import { KeyRound, Mic, PhoneIncoming, Radio, Repeat } from "lucide-react";

interface IntroBriefingModalProps {
  onAnswerEmergencyCall: () => void;
}

export function IntroBriefingModal({
  onAnswerEmergencyCall,
}: IntroBriefingModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-[#070a0d]/80 backdrop-blur-md flex items-start sm:items-center justify-center overflow-y-auto overscroll-contain p-3 sm:p-6">
      <div className="metal-panel rounded-xl max-w-2xl w-full my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain p-4 sm:p-6 md:p-7 border border-[#f5a623]/55 shadow-[0_0_50px_rgba(0,0,0,0.85)] relative">
        {/* 顶部告警红条 */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3.5 sm:mb-4 border-b border-[#28313d]">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-[#ff3b30]/15 border border-[#ff3b30]/60 text-[10px] font-bold tracking-[0.2em] text-[#ff8780]">
            <span className="h-2 w-2 rounded-full bg-[#ff3b30] animate-ping" />
            INCOMING DISTRESS CALL · LINE 1
          </div>
          <span className="text-[11px] font-semibold tracking-[0.14em] text-[#f5a623]">
            DEC 31, 1999 · 23:47 · 13 MIN TO MELTDOWN
          </span>
        </div>

        {/* 标题与 2 句话白话设定 */}
        <div className="flex items-start gap-3 sm:gap-3.5">
          <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-lg bg-[#10151b] border border-[#f5a623]/50 flex items-center justify-center shrink-0 mt-0.5">
            <Radio className="w-5 h-5 sm:w-6 sm:h-6 text-[#f5a623]" />
          </div>
          <div>
            <h2 className="font-display text-xl sm:text-2xl md:text-3xl font-bold tracking-[0.14em] text-white leading-tight">
              MIDNIGHT SWITCHBOARD
            </h2>
            <p className="mt-1.5 sm:mt-2 text-xs sm:text-sm text-[#d6e0ea] leading-relaxed">
              Station 9 is locked down in the Arctic Ocean. You are the last live
              switchboard operator. Four callers are on the line—someone is lying,
              someone is trapped, and only the right override code on Line 4 will
              save them.
            </p>
          </div>
        </div>

        {/* 3 步极简图解玩法 */}
        <div className="mt-4 sm:mt-5 grid grid-cols-1 md:grid-cols-3 gap-2.5 sm:gap-3">
          <div className="rounded-lg bg-[#0d1116] border border-[#252f3b] p-3 sm:p-3.5">
            <div className="flex items-center gap-2 text-[#39ff88] font-display text-xs font-bold tracking-[0.14em]">
              <Mic className="w-4 h-4 shrink-0" />
              1. ANSWER &amp; TALK
            </div>
            <p className="mt-1 sm:mt-1.5 text-xs text-[#9fb0c2] leading-relaxed">
              Speak into your mic, type freely, or tap quick interrogation prompts
              to question callers live.
            </p>
          </div>

          <div className="rounded-lg bg-[#0d1116] border border-[#252f3b] p-3 sm:p-3.5">
            <div className="flex items-center gap-2 text-[#f5a623] font-display text-xs font-bold tracking-[0.14em]">
              <Repeat className="w-4 h-4 shrink-0" />
              2. PRESS 1–4 TO SWITCH
            </div>
            <p className="mt-1 sm:mt-1.5 text-xs text-[#9fb0c2] leading-relaxed">
              Jump between all 4 phone lines mid-call without hanging up to catch
              contradictions and lies.
            </p>
          </div>

          <div className="rounded-lg bg-[#0d1116] border border-[#252f3b] p-3 sm:p-3.5">
            <div className="flex items-center gap-2 text-[#38bdf8] font-display text-xs font-bold tracking-[0.14em]">
              <KeyRound className="w-4 h-4 shrink-0" />
              3. DIAL CODE ON LINE 4
            </div>
            <p className="mt-1 sm:mt-1.5 text-xs text-[#9fb0c2] leading-relaxed">
              Uncover a verified 3-digit override code (e.g.,{" "}
              <span className="text-[#ffd98a] font-semibold">3 digits + #</span>) and
              dial it into Line 4 to trigger your ending.
            </p>
          </div>
        </div>

        {/* 主行动按钮 */}
        <div className="mt-4 sm:mt-6 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onAnswerEmergencyCall}
            className="answer-glow w-full sm:w-auto sm:min-w-[290px] flex items-center justify-center gap-3 px-6 sm:px-7 py-3 sm:py-3.5 rounded-lg bg-[#1f8a52] hover:bg-[#25a361] border border-[#39ff88]/80 font-display text-sm md:text-base font-bold tracking-[0.18em] text-white cursor-pointer transition"
          >
            <PhoneIncoming className="w-5 h-5 animate-bounce" />
            ANSWER EMERGENCY CALL
          </button>
          <span className="text-[11px] text-[#8393a3] text-center">
            Audio &amp; voice playback enabled · Connects directly to Line 1 (Dr.
            Marcus Vance)
          </span>
        </div>
      </div>
    </div>
  );
}
