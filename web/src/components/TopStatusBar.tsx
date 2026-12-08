import {
  Phone,
  PhoneOff,
  Radio,
  RotateCcw,
  Thermometer,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { LineId } from "@shared/types";

interface TopStatusBarProps {
  remainingSeconds: number;
  coreTempC: number;
  inCall: boolean;
  activeLine: LineId;
  endingTitle: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onNewShift: () => void;
  onPickUp: () => void;
  onHangUp: () => void;
}

function formatClock(remainingSeconds: number): string {
  const clamped = Math.max(0, Math.min(780, Math.floor(remainingSeconds)));
  if (clamped === 0) return "00:00:00";
  const totalSec = 24 * 3600 - clamped;
  const h = Math.floor(totalSec / 3600) % 24;
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

export function TopStatusBar({
  remainingSeconds,
  coreTempC,
  inCall,
  activeLine,
  endingTitle,
  muted,
  onToggleMute,
  onNewShift,
  onPickUp,
  onHangUp,
}: TopStatusBarProps) {
  const clockText = formatClock(remainingSeconds);
  const criticalTime = remainingSeconds <= 180;
  const tempPct = Math.max(0, Math.min(100, ((coreTempC - 40) / 70) * 100));
  const tempColor =
    coreTempC >= 95
      ? "bg-[#ff3b30]"
      : coreTempC >= 82
        ? "bg-[#f5a623]"
        : "bg-[#39ff88]";

  return (
    <header className="metal-panel rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      {/* 站点铭牌 */}
      <div className="flex items-center gap-3">
        <div className="h-9 w-9 rounded bg-[#101418] border border-[#f5a623]/40 flex items-center justify-center shadow-inner">
          <Radio className="w-5 h-5 text-[#f5a623]" />
        </div>
        <div>
          <h1 className="font-display text-base md:text-lg font-bold tracking-[0.14em] text-[#f4f7fa] leading-none">
            MIDNIGHT SWITCHBOARD
          </h1>
          <p className="text-[11px] tracking-[0.16em] text-[#8f9ba8] mt-1">
            STATION 9 · ARCTIC SUBSEA RELAY · DEC 31 1999
          </p>
        </div>
      </div>

      {/* 千年虫时钟 + 核心温度表 */}
      <div className="flex items-center gap-4 md:gap-5">
        <div className="bg-[#090c0f] border border-[#28313c] rounded px-3 py-1.5 text-center">
          <div className="text-[9px] uppercase tracking-[0.18em] text-[#7e8b99]">
            TIME TO MIDNIGHT
          </div>
          <div
            className={`font-display text-xl font-bold tracking-[0.12em] leading-tight ${
              criticalTime
                ? "text-[#ff3b30] animate-pulse"
                : "text-[#f5a623]"
            }`}
          >
            {clockText}
          </div>
        </div>

        <div className="min-w-[132px]">
          <div className="flex items-center justify-between text-[10px] tracking-[0.12em] text-[#98a6b5] mb-1">
            <span className="flex items-center gap-1">
              <Thermometer className="w-3.5 h-3.5 text-[#f5a623]" />
              CORE TEMP
            </span>
            <span
              className={
                coreTempC >= 95
                  ? "text-[#ff3b30] font-semibold"
                  : "text-[#e3ebf3] font-semibold"
              }
            >
              {coreTempC.toFixed(1)}°C
            </span>
          </div>
          <div className="h-2.5 w-full rounded-sm bg-[#090c0f] border border-[#2a3340] overflow-hidden p-[1px]">
            <div
              className={`h-full rounded-[1px] transition-all duration-500 ${tempColor}`}
              style={{ width: `${tempPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* 状态指示 + 音量开关 + 重开 + 接听/挂断 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="hidden xl:flex items-center gap-2 px-2.5 py-1.5 rounded bg-[#0c1014] border border-[#242d37] text-[11px] font-medium">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              inCall
                ? "bg-[#39ff88] shadow-[0_0_8px_#39ff88]"
                : "bg-[#f5a623]/70"
            }`}
          />
          <span className="text-[#d2dce6]">
            {endingTitle
              ? "Mission Complete"
              : inCall
                ? `On Call · Line ${activeLine}`
                : "Standby"}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          title="Toggle voice and sound effects"
          className="flex items-center gap-1.5 px-2.5 py-2 rounded bg-[#141920] hover:border-[#f5a623] border border-[#2d3745] text-[11px] font-semibold text-[#d7e0ea] cursor-pointer transition"
        >
          {muted ? (
            <>
              <VolumeX className="w-3.5 h-3.5 text-[#ff6b63]" />
              <span className="hidden sm:inline">Muted</span>
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5 text-[#39ff88]" />
              <span className="hidden sm:inline">Sound On</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onNewShift}
          title="Start a clean new shift"
          className="flex items-center gap-1.5 px-2.5 py-2 rounded bg-[#141920] hover:border-[#f5a623] border border-[#2d3745] text-[11px] font-semibold text-[#d7e0ea] cursor-pointer transition"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#f5a623]" />
          <span className="hidden sm:inline">New Shift</span>
        </button>

        {inCall ? (
          <button
            type="button"
            onClick={onHangUp}
            className="flex items-center gap-2 px-4 py-2 rounded font-display text-xs font-bold tracking-[0.14em] bg-[#c92a2a] hover:bg-[#e03131] text-white border border-[#ff6b6b]/50 shadow-[0_0_16px_rgba(255,59,48,0.3)] cursor-pointer transition"
          >
            <PhoneOff className="w-4 h-4" />
            End Call
          </button>
        ) : (
          <button
            type="button"
            onClick={onPickUp}
            className="flex items-center gap-2 px-4 py-2 rounded font-display text-xs font-bold tracking-[0.14em] bg-[#1f7a4c] hover:bg-[#26965d] text-[#ecfff4] border border-[#39ff88]/50 shadow-[0_0_16px_rgba(57,255,136,0.22)] cursor-pointer transition"
          >
            <Phone className="w-4 h-4" />
            Answer Call
          </button>
        )}
      </div>
    </header>
  );
}
