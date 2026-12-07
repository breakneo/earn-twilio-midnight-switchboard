import { AlertTriangle, Lock, RadioReceiver } from "lucide-react";
import type { LineId, NpcRuntimeState } from "@shared/types";

interface PatchBayProps {
  npcs: Record<LineId, NpcRuntimeState>;
  activeLine: LineId;
  inCall: boolean;
  onSelectLine: (lineId: LineId) => void;
}

const LINE_ORDER: LineId[] = [1, 2, 3, 4];

export function PatchBay({
  npcs,
  activeLine,
  inCall,
  onSelectLine,
}: PatchBayProps) {
  return (
    <aside className="metal-panel rounded-lg p-3.5 flex flex-col gap-3">
      <div className="flex items-center justify-between border-b border-[#252e38] pb-2">
        <div className="flex items-center gap-2">
          <RadioReceiver className="w-4 h-4 text-[#f5a623]" />
          <h2 className="font-display text-xs font-bold tracking-[0.18em] text-[#e2e9f0]">
            PATCH BAY · LINES 1–4
          </h2>
        </div>
        <span className="text-[10px] tracking-[0.12em] text-[#7e8b99]">
          DTMF 1–4
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
        {LINE_ORDER.map((lineId) => {
          const npc = npcs[lineId];
          const isActive = activeLine === lineId;
          const isUrgent = npc.urgent && !isActive;

          return (
            <button
              key={lineId}
              type="button"
              onClick={() => onSelectLine(lineId)}
              className={`text-left rounded-md p-3 border transition cursor-pointer relative overflow-hidden ${
                isActive
                  ? "bg-[#1a241f] border-[#39ff88]/70 shadow-[inset_0_0_16px_rgba(57,255,136,0.12)]"
                  : isUrgent
                    ? "bg-[#231416] border-[#ff3b30] urgent-flash"
                    : "bg-[#11151a] border-[#262f3a] hover:border-[#f5a623]/70"
              }`}
            >
              {/* 顶部线路号 + 指示灯 */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center justify-center h-6 w-6 rounded-sm font-display text-xs font-bold border ${
                      isActive
                        ? "bg-[#39ff88]/20 text-[#39ff88] border-[#39ff88]/60"
                        : "bg-[#1b2129] text-[#f5a623] border-[#343f4d]"
                    }`}
                  >
                    {lineId}
                  </span>
                  <div>
                    <div className="font-display text-sm font-bold text-[#f1f5f9] leading-tight">
                      {npc.name}
                    </div>
                    <div className="text-[10px] tracking-[0.1em] text-[#8d9aa8]">
                      {npc.codename} · {npc.extension}
                    </div>
                  </div>
                </div>

                {/* 状态 LED */}
                <div className="flex items-center gap-1.5">
                  {isUrgent ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#ff3b30]/20 border border-[#ff3b30]/70 text-[9px] font-bold tracking-[0.14em] text-[#ff8780]">
                      <AlertTriangle className="w-3 h-3" />
                      URGENT
                    </span>
                  ) : (
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        isActive && inCall
                          ? "bg-[#39ff88] shadow-[0_0_8px_#39ff88]"
                          : isActive
                            ? "bg-[#f5a623] shadow-[0_0_6px_#f5a623]"
                            : "bg-[#394554]"
                      }`}
                    />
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
                  VOICE LOCKED · PRESS # CALM TONE
                </div>
              )}

              {/* Trust / Panic 模拟刻度条 */}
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

      <div className="mt-auto pt-2 border-t border-[#232b35] text-[10px] text-[#7f8c9a] leading-relaxed">
        Tip: Press keys <span className="text-[#f5a623]">1–4</span> to hot-patch lines mid-call, or <span className="text-[#f5a623]">#</span> to send the desk calm tone.
      </div>
    </aside>
  );
}
