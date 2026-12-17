import { AlertTriangle, KeyRound, Lock, Phone } from "lucide-react";
import type { LineId, NpcRuntimeState } from "@shared/types";

interface PatchBayProps {
  npcs: Record<LineId, NpcRuntimeState>;
  activeLine: LineId;
  inCall: boolean;
  highlightLine4: boolean;
  hasEnding?: boolean;
  onSelectLine: (lineId: LineId) => void;
}

const LINE_ORDER: LineId[] = [1, 2, 3, 4];

const LINE_STANCE: Record<LineId, string> = {
  1: "Wants instant vent",
  2: "Wants 000# log wipe",
  3: "Hiding in vents · has code",
  4: "Station computer · codes",
};

export function PatchBay({
  npcs,
  activeLine,
  inCall,
  highlightLine4,
  hasEnding = false,
  onSelectLine,
}: PatchBayProps) {
  return (
    <aside className="metal-panel rounded-lg p-3.5 flex flex-col gap-3">
      <div className="flex items-center justify-between border-b border-[#252e38] pb-2">
        <div className="flex items-center gap-2">
          <Phone className="w-4 h-4 text-[#f5a623]" />
          <h2 className="font-display text-xs font-bold tracking-[0.14em] text-[#e2e9f0]">
            PHONE LINES (Press 1–4 to Switch)
          </h2>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
        {LINE_ORDER.map((lineId) => {
          const npc = npcs[lineId];
          const isActive = activeLine === lineId;
          const isUrgent = !hasEnding && npc.urgent && !isActive;
          const isCodeReadyTarget = !hasEnding && highlightLine4 && lineId === 4 && !isActive;

          return (
            <button
              key={lineId}
              type="button"
              title={`Click or press ${lineId} to switch to ${npc.name}`}
              onClick={() => onSelectLine(lineId)}
              className={`text-left rounded-md p-3 border transition cursor-pointer relative overflow-hidden ${
                isActive
                  ? "bg-[#1a241f] border-[#39ff88]/75 shadow-[inset_0_0_16px_rgba(57,255,136,0.12)]"
                  : isCodeReadyTarget
                    ? "bg-[#241d11] border-[#f5a623] directive-pulse"
                    : isUrgent
                      ? "bg-[#231416] border-[#ff3b30] urgent-flash"
                      : "bg-[#11151a] border-[#262f3a] hover:border-[#f5a623]/75"
              }`}
            >
              {/* 顶部线路号 + 状态徽章 */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`inline-flex items-center justify-center h-7 w-7 rounded font-display text-sm font-bold border shrink-0 ${
                      isActive
                        ? "bg-[#39ff88]/20 text-[#39ff88] border-[#39ff88]/60"
                        : "bg-[#1b2129] text-[#f5a623] border-[#343f4d]"
                    }`}
                  >
                    {lineId}
                  </span>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-bold text-[#f1f5f9] leading-tight truncate">
                      {npc.name}
                    </div>
                    <div className="text-[11px] text-[#f5c777] mt-0.5 truncate">
                      {LINE_STANCE[lineId]}
                    </div>
                  </div>
                </div>

                {/* 状态徽章 */}
                <div className="shrink-0">
                  {isActive && inCall ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#39ff88]/15 border border-[#39ff88]/60 text-[9px] font-bold tracking-[0.12em] text-[#39ff88]">
                      ACTIVE
                    </span>
                  ) : isCodeReadyTarget ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#f5a623]/20 border border-[#f5a623]/70 text-[9px] font-bold tracking-[0.1em] text-[#ffd98a]">
                      <KeyRound className="w-2.5 h-2.5" />
                      DIAL HERE
                    </span>
                  ) : isUrgent ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#ff3b30]/20 border border-[#ff3b30]/75 text-[9px] font-bold tracking-[0.12em] text-[#ff8780]">
                      <AlertTriangle className="w-2.5 h-2.5" />
                      RINGING
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#181f27] border border-[#2d3846] text-[9px] font-semibold tracking-[0.1em] text-[#8392a2]">
                      HOLD
                    </span>
                  )}
                </div>
              </div>

              {/* 紧急原因或暴怒语音锁定提示 */}
              {isUrgent && npc.urgentReason && (
                <div className="mt-2 text-[10px] text-[#ffa8a3] bg-[#ff3b30]/10 border border-[#ff3b30]/30 rounded px-2 py-1 leading-snug">
                  {npc.urgentReason}
                </div>
              )}

              {npc.interruptible === "dtmf" && (
                <div className="mt-2 flex items-center gap-1.5 text-[10px] font-semibold text-[#ffd180] bg-[#f5a623]/15 border border-[#f5a623]/50 rounded px-2 py-1">
                  <Lock className="w-3 h-3 shrink-0" />
                  SHOUTING · PRESS # TO CALM DOWN
                </div>
              )}

              {/* Trust / Panic 进度条 */}
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                <div>
                  <div className="flex justify-between text-[9px] tracking-[0.12em] text-[#8593a2] mb-1">
                    <span>TRUST</span>
                    <span className="text-[#cde8d8]">{npc.trust}%</span>
                  </div>
                  <div className="h-1.5 rounded-sm bg-[#090c0f] border border-[#242c37] overflow-hidden">
                    <div
                      className="h-full bg-[#39ff88] transition-all duration-300"
                      style={{ width: `${npc.trust}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-[9px] tracking-[0.12em] text-[#8593a2] mb-1">
                    <span>PANIC</span>
                    <span
                      className={
                        npc.panic >= 80
                          ? "text-[#ff6b63] font-bold"
                          : "text-[#f7d8a8]"
                      }
                    >
                      {npc.panic}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-sm bg-[#090c0f] border border-[#242c37] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        npc.panic >= 80 ? "bg-[#ff3b30]" : "bg-[#f5a623]"
                      }`}
                      style={{ width: `${npc.panic}%` }}
                    />
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-auto pt-2 border-t border-[#232b35] text-[10px] text-[#8a98a6] leading-relaxed">
        Click any line or press keys <span className="text-[#f5a623] font-semibold">1–4</span> to switch mid-call without hanging up. Press <span className="text-[#f5a623] font-semibold">#</span> to calm a shouting caller.
      </div>
    </aside>
  );
}
