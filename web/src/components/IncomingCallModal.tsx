import { PhoneIncoming, PhoneOff } from "lucide-react";
import type { CallbackPlan } from "@shared/types";

interface IncomingCallModalProps {
  callbackPlan: CallbackPlan;
  onAnswer: () => void;
  onDismiss: () => void;
}

export function IncomingCallModal({
  callbackPlan,
  onAnswer,
  onDismiss,
}: IncomingCallModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-start sm:items-center justify-center overflow-y-auto overscroll-contain p-3 sm:p-6">
      <div className="metal-panel urgent-flash rounded-xl max-w-md w-full my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain p-5 border-2 border-[#ff3b30]">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-full bg-[#ff3b30]/20 border border-[#ff3b30] flex items-center justify-center animate-bounce">
            <PhoneIncoming className="w-6 h-6 text-[#ff7068]" />
          </div>
          <div>
            <div className="text-[10px] font-bold tracking-[0.2em] text-[#ff8780]">
              INCOMING PRIORITY CALLBACK · LINE {callbackPlan.lineId}
            </div>
            <h3 className="font-display text-xl font-bold text-white mt-0.5">
              {callbackPlan.npcName}
            </h3>
          </div>
        </div>

        <p className="mt-3.5 text-xs text-[#d6dee7] leading-relaxed bg-[#0c1014] border border-[#28313d] rounded p-3">
          {callbackPlan.reason}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onDismiss}
            className="flex items-center justify-center gap-2 py-2.5 rounded bg-[#212730] hover:bg-[#2c3440] border border-[#3a4554] font-display text-xs font-bold tracking-[0.14em] text-[#cbd5e1] cursor-pointer"
          >
            <PhoneOff className="w-4 h-4" />
            IGNORE
          </button>
          <button
            type="button"
            onClick={onAnswer}
            className="flex items-center justify-center gap-2 py-2.5 rounded bg-[#1f7a4c] hover:bg-[#26965d] border border-[#39ff88]/70 font-display text-xs font-bold tracking-[0.14em] text-white shadow-[0_0_20px_rgba(57,255,136,0.3)] cursor-pointer"
          >
            <PhoneIncoming className="w-4 h-4" />
            ANSWER LINE
          </button>
        </div>
      </div>
    </div>
  );
}
