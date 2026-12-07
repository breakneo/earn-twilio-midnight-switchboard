import { useState } from "react";
import type { FormEvent } from "react";
import {
  ChevronDown,
  ChevronUp,
  FileText,
  Lock,
  PhoneCall,
  RotateCcw,
  Settings2,
  Unlock,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { CallbackPlan, ClueEntry } from "@shared/types";

interface DossierDrawerProps {
  clues: ClueEntry[];
  pendingCallback: CallbackPlan | null;
  muted: boolean;
  trunkPhoneNumber: string | null;
  liveTrunkReady: boolean;
  outboundNotice: { ok: boolean; text: string } | null;
  onToggleMute: () => void;
  onTriggerCallback: (phoneNumber?: string, localOnly?: boolean) => Promise<void>;
  onResetShift: () => Promise<void>;
}

export function DossierDrawer({
  clues,
  pendingCallback,
  muted,
  trunkPhoneNumber,
  liveTrunkReady,
  outboundNotice,
  onToggleMute,
  onTriggerCallback,
  onResetShift,
}: DossierDrawerProps) {
  const [phoneInput, setPhoneInput] = useState("");
  const [dispatching, setDispatching] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const unlockedCount = clues.filter((c) => c.unlocked).length;

  const handlePhoneDispatch = async (e: FormEvent) => {
    e.preventDefault();
    setDispatching(true);
    try {
      await onTriggerCallback(phoneInput.trim() || undefined, false);
    } finally {
      setDispatching(false);
    }
  };

  const handleDeskRing = async () => {
    setDispatching(true);
    try {
      await onTriggerCallback(undefined, true);
    } finally {
      setDispatching(false);
    }
  };

  return (
    <aside className="metal-panel rounded-lg p-3.5 flex flex-col gap-3">
      {/* 线索夹 */}
      <div>
        <div className="flex items-center justify-between border-b border-[#252e38] pb-2 mb-2.5">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#f5a623]" />
            <h2 className="font-display text-xs font-bold tracking-[0.18em] text-[#e2e9f0]">
              CLUE DOSSIER
            </h2>
          </div>
          <span className="text-[10px] font-semibold tracking-[0.12em] text-[#39ff88]">
            {unlockedCount}/{clues.length}
          </span>
        </div>

        <div className="space-y-2">
          {clues.map((clue) => (
            <div
              key={clue.id}
              className={`rounded-md p-2.5 border text-xs transition ${
                clue.unlocked
                  ? "bg-[#13201a] border-[#39ff88]/50 text-[#dff7e8]"
                  : "bg-[#0f1318] border-[#222a34] text-[#6d7a88]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold tracking-[0.06em] flex items-center gap-1.5">
                  {clue.unlocked ? (
                    <Unlock className="w-3.5 h-3.5 text-[#39ff88] shrink-0" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-[#5b6775] shrink-0" />
                  )}
                  {clue.unlocked ? clue.title : `CLASSIFIED · LINE ${clue.sourceLine}`}
                </span>
              </div>
              {clue.unlocked ? (
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#b7d9c5]">
                  {clue.summary}
                </p>
              ) : (
                <p className="mt-1 text-[10px] tracking-[0.08em] text-[#55616e]">
                  Cross-examine Line {clue.sourceLine} to verify intel.
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 回拨触发区 */}
      <div className="border-t border-[#252e38] pt-3">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <PhoneCall className="w-4 h-4 text-[#f5a623]" />
            <h3 className="font-display text-xs font-bold tracking-[0.18em] text-[#e2e9f0]">
              CALLBACK DISPATCH
            </h3>
          </div>
          <span className="text-[9px] tracking-[0.12em] text-[#8d9aa8]">
            {liveTrunkReady ? "OUTBOUND READY" : "DESK RING"}
          </span>
        </div>

        {pendingCallback && (
          <div className="mb-2.5 rounded bg-[#1b1710] border border-[#f5a623]/40 p-2 text-[11px] text-[#f5d89f]">
            <div className="font-bold text-[#f5a623] text-[10px] tracking-[0.12em]">
              QUEUED CALLER: {pendingCallback.npcName.toUpperCase()}
            </div>
            <p className="mt-0.5 leading-snug text-[#d6c29a]">
              {pendingCallback.reason}
            </p>
          </div>
        )}

        <form onSubmit={handlePhoneDispatch} className="space-y-2">
          <input
            type="tel"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder="+14155550199 (optional real phone)"
            className="w-full bg-[#090c0f] border border-[#2b3542] focus:border-[#f5a623] focus:outline-none rounded px-2.5 py-1.5 text-xs text-[#e8eff6] placeholder:text-[#5b6978]"
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={dispatching}
              onClick={handleDeskRing}
              className="py-2 px-2 rounded bg-[#212933] hover:border-[#f5a623] border border-[#364252] font-display text-[11px] font-bold tracking-[0.12em] text-[#f4f7fa] cursor-pointer transition disabled:opacity-50"
            >
              RING DESK NOW
            </button>
            <button
              type="submit"
              disabled={dispatching || !phoneInput.trim()}
              className="py-2 px-2 rounded bg-[#f5a623] hover:bg-[#ffba42] text-[#111418] font-display text-[11px] font-bold tracking-[0.12em] cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              CALL PHONE
            </button>
          </div>
        </form>

        {outboundNotice && (
          <div
            className={`mt-2 rounded px-2.5 py-1.5 text-[11px] border ${
              outboundNotice.ok
                ? "bg-[#13221a] border-[#39ff88]/40 text-[#b9f3cf]"
                : "bg-[#261414] border-[#ff3b30]/50 text-[#ffb0aa]"
            }`}
          >
            {outboundNotice.text}
          </div>
        )}
      </div>

      {/* 折叠式设置抽屉 */}
      <div className="mt-auto border-t border-[#252e38] pt-2.5">
        <button
          type="button"
          onClick={() => setSettingsOpen((prev) => !prev)}
          className="w-full flex items-center justify-between text-[11px] tracking-[0.14em] text-[#9aa7b6] hover:text-[#f1f5f9] cursor-pointer"
        >
          <span className="flex items-center gap-1.5 font-display font-semibold">
            <Settings2 className="w-3.5 h-3.5" />
            CONSOLE CONTROLS
          </span>
          {settingsOpen ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
        </button>

        {settingsOpen && (
          <div className="mt-2.5 space-y-2 bg-[#0e1217] border border-[#232c37] rounded p-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#9aa7b6]">Audio & Voice Output</span>
              <button
                type="button"
                onClick={onToggleMute}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1b222b] border border-[#313d4d] text-[11px] text-[#e8eff6] cursor-pointer hover:border-[#f5a623]"
              >
                {muted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-[#ff6b63]" />
                    MUTED
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[#39ff88]" />
                    ON
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[#9aa7b6]">Direct Dial Number</span>
              <span className="text-[#e8eff6] font-mono text-[11px]">
                {trunkPhoneNumber || "DESK LOOPBACK"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void onResetShift()}
              className="w-full mt-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-[#231818] hover:bg-[#341f1f] border border-[#ff3b30]/40 text-[#ffb0aa] font-display text-[11px] font-bold tracking-[0.14em] cursor-pointer transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              RESET SHIFT (23:47:00)
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
