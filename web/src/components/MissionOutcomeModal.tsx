import {
  CheckCircle2,
  PhoneIncoming,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import type { EndingId, LineId, SessionState } from "@shared/types";

interface MissionOutcomeModalProps {
  session: SessionState;
  onHearCallback: () => void;
  onPlayAgain: () => void;
  onClose: () => void;
}

const OUTCOME_META: Record<
  EndingId,
  {
    badge: string;
    headline: string;
    accentClass: string;
    borderClass: string;
    icon: "save" | "truth" | "warn";
  }
> = {
  RESCUE_VALVE_RESET: {
    badge: "ENDING 1 OF 4 · RESCUE",
    headline: "ALL HANDS SAVED",
    accentClass: "text-[#39ff88]",
    borderClass: "border-[#39ff88]/70",
    icon: "save",
  },
  HIDDEN_TRUTH_AWAKENED: {
    badge: "ENDING 2 OF 4 · SECRET ARCHIVE",
    headline: "CORE AWAKENING",
    accentClass: "text-[#38bdf8]",
    borderClass: "border-[#38bdf8]/70",
    icon: "truth",
  },
  PROTOCOL_OVERRIDE_COVERUP: {
    badge: "ENDING 3 OF 4 · COVER-UP",
    headline: "MELTDOWN COVER-UP",
    accentClass: "text-[#f5a623]",
    borderClass: "border-[#f5a623]/70",
    icon: "warn",
  },
  MELTDOWN_MIDNIGHT: {
    badge: "ENDING 4 OF 4 · ZERO HOUR",
    headline: "STATION LOST",
    accentClass: "text-[#ff6b63]",
    borderClass: "border-[#ff3b30]/75",
    icon: "warn",
  },
};

function getNpcFinalAttitude(session: SessionState, lineId: LineId): string {
  const npc = session.npcs[lineId];
  if (lineId === 3 && session.kaiBetrayed) return "Betrayed";
  if (lineId === 2 && session.elenaExposed) return "Hostile";
  if (npc.trust >= 65) return "Grateful";
  if (npc.panic >= 80) return "Panicked";
  if (npc.trust <= 30) return "Distrustful";
  return "Guarded";
}

export function MissionOutcomeModal({
  session,
  onHearCallback,
  onPlayAgain,
  onClose,
}: MissionOutcomeModalProps) {
  if (!session.ending) return null;
  const meta = OUTCOME_META[session.ending];
  const unlockedClues = session.clues.filter((c) => c.unlocked).length;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center overflow-y-auto overscroll-contain p-3 sm:p-6">
      <div
        className={`metal-panel rounded-xl max-w-xl w-full my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain p-4 sm:p-6 border-2 ${meta.borderClass} shadow-[0_0_50px_rgba(0,0,0,0.85)] relative`}
      >
        {/* 顶部报告头 + 右侧独立关闭按钮（弹性布局彻底杜绝窄屏文字与 X 按钮重叠） */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="h-11 w-11 rounded-lg bg-[#0d1217] border border-[#2e3947] flex items-center justify-center shrink-0 mt-0.5">
              {meta.icon === "save" ? (
                <CheckCircle2 className="w-6 h-6 text-[#39ff88]" />
              ) : meta.icon === "truth" ? (
                <Sparkles className="w-6 h-6 text-[#38bdf8]" />
              ) : (
                <ShieldAlert className="w-6 h-6 text-[#f5a623]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div
                data-testid="outcome-report-badge"
                className="text-[10px] font-bold tracking-[0.16em] sm:tracking-[0.2em] text-[#95a4b3] leading-snug break-words"
              >
                STATION 9 INCIDENT REPORT · {meta.badge}
              </div>
              <h2
                className={`font-display text-xl sm:text-2xl md:text-3xl font-bold tracking-[0.12em] mt-0.5 leading-tight ${meta.accentClass}`}
              >
                {meta.headline}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Inspect console transcript"
            className="shrink-0 p-1.5 rounded bg-[#181e26] hover:bg-[#242c37] border border-[#323e4d] text-[#9fb0c2] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 命运揭晓 */}
        <p className="mt-4 text-sm text-[#e1e9f0] leading-relaxed bg-[#0c1015] border border-[#26313e] rounded-lg p-3.5">
          {session.endingSummary}
        </p>

        {/* 线索数 + 4 位角色最终态度 */}
        <div className="mt-4 flex items-center justify-between text-xs text-[#9cb0c2] px-1">
          <span>CLUES UNCOVERED</span>
          <span className="font-display font-bold text-[#39ff88] tracking-[0.12em]">
            {unlockedClues} / {session.clues.length}
          </span>
        </div>

        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {([1, 2, 3, 4] as LineId[]).map((lineId) => {
            const npc = session.npcs[lineId];
            return (
              <div
                key={lineId}
                className="rounded-md bg-[#0e1318] border border-[#242e3a] px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-display font-bold text-[#eef3f7] break-words sm:truncate">
                    L{lineId} · {npc.name}
                  </div>
                  <div className="text-[10px] text-[#8393a3]">
                    Trust {npc.trust}% · Panic {npc.panic}%
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-[#1a222c] border border-[#313e4f] text-[10px] font-semibold text-[#ffd98a] shrink-0">
                  {getNpcFinalAttitude(session, lineId)}
                </span>
              </div>
            );
          })}
        </div>

        {/* 双主操作按钮 */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onHearCallback}
            className="flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-[#f5a623] hover:bg-[#ffba42] text-[#11151a] font-display text-xs font-bold tracking-[0.14em] cursor-pointer transition shadow-[0_0_20px_rgba(245,166,35,0.28)]"
          >
            <PhoneIncoming className="w-4 h-4" />
            ANSWER FOLLOW-UP CALL
          </button>
          <button
            type="button"
            onClick={onPlayAgain}
            className="flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-[#1c242e] hover:bg-[#25303d] border border-[#384759] text-[#edf3f8] font-display text-xs font-bold tracking-[0.14em] cursor-pointer transition"
          >
            <RotateCcw className="w-4 h-4" />
            PLAY AGAIN (ANOTHER ENDING)
          </button>
        </div>
      </div>
    </div>
  );
}
