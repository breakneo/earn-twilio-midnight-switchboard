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
import { formatDirectDialNumber, toTelHref } from "../utils/phoneFormat";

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

const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;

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
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [dispatching, setDispatching] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const unlockedCount = clues.filter((c) => c.unlocked).length;

  const validatePhoneValue = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (!E164_PHONE_REGEX.test(trimmed)) {
      return "Enter a valid E.164 phone number starting with + and country code (e.g. +14155550199).";
    }
    return null;
  };

  const handlePhoneChange = (next: string) => {
    setPhoneInput(next);
    if (phoneTouched || phoneError) {
      setPhoneError(validatePhoneValue(next));
    }
  };

  const handlePhoneBlur = () => {
    if (!phoneInput.trim()) {
      setPhoneTouched(false);
      setPhoneError(null);
      return;
    }
    setPhoneTouched(true);
    setPhoneError(validatePhoneValue(phoneInput));
  };

  const handlePhoneDispatch = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = phoneInput.trim();
    if (!trimmed) return;
    setPhoneTouched(true);
    const err = validatePhoneValue(trimmed);
    if (err) {
      setPhoneError(err);
      return;
    }
    setPhoneError(null);
    setDispatching(true);
    try {
      await onTriggerCallback(trimmed, false);
    } finally {
      setDispatching(false);
    }
  };

  const handleTestCallback = async () => {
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
            <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#e2e9f0]">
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
                  ? "bg-[#13201a] border-[#39ff88]/55 text-[#dff7e8]"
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
                  {clue.unlocked
                    ? clue.title
                    : `LOCKED INTEL · LINE ${clue.sourceLine}`}
                </span>
              </div>
              {clue.unlocked ? (
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#b7d9c5]">
                  {clue.summary}
                </p>
              ) : (
                <p className="mt-1 text-[10px] tracking-[0.06em] text-[#677685]">
                  Question Line {clue.sourceLine} to uncover this clue.
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 回拨触发区 */}
      <div className="border-t border-[#252e38] pt-3">
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-2">
            <PhoneCall className="w-4 h-4 text-[#f5a623]" />
            <h3 className="font-display text-xs font-bold tracking-[0.16em] text-[#e2e9f0]">
              INCOMING CALLBACK
            </h3>
          </div>
          <span className="text-[9px] tracking-[0.12em] text-[#8d9aa8]">
            {liveTrunkReady ? "PHONE READY" : "CONSOLE READY"}
          </span>
        </div>

        <p className="text-[11px] text-[#8d9cab] leading-snug mb-2.5">
          Hang up or click below to receive a live callback from the caller you
          provoked.
        </p>

        {pendingCallback && (
          <div className="mb-2.5 rounded bg-[#1b1710] border border-[#f5a623]/40 p-2 text-[11px] text-[#f5d89f]">
            <div className="font-bold text-[#f5a623] text-[10px] tracking-[0.12em]">
              NEXT CALLER: {pendingCallback.npcName.toUpperCase()}
            </div>
            <p className="mt-0.5 leading-snug text-[#d6c29a]">
              {pendingCallback.reason}
            </p>
          </div>
        )}

        <form onSubmit={handlePhoneDispatch} noValidate className="space-y-2">
          <button
            type="button"
            disabled={dispatching}
            onClick={handleTestCallback}
            className="w-full py-2 px-3 rounded bg-[#212933] hover:border-[#f5a623] border border-[#3a4758] font-display text-xs font-bold tracking-[0.1em] text-[#f4f7fa] cursor-pointer transition disabled:opacity-50"
          >
            Test Incoming Callback
          </button>

          <div>
            <div
              id="callback-phone-hint"
              className="text-[10px] text-[#7c8c9c] mb-1"
            >
              International format (E.164): +14155550199
            </div>
            <div className="flex gap-1.5">
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                pattern="^\+[1-9]\d{6,14}$"
                value={phoneInput}
                onChange={(e) => handlePhoneChange(e.target.value)}
                onBlur={handlePhoneBlur}
                aria-label="Phone number for callback"
                aria-invalid={phoneError ? "true" : "false"}
                aria-describedby={
                  phoneError
                    ? "callback-phone-hint callback-phone-error"
                    : "callback-phone-hint"
                }
                placeholder="+14155550199"
                className={`flex-1 min-w-0 bg-[#090c0f] border focus:outline-none rounded px-2.5 py-1.5 text-xs text-[#e8eff6] placeholder:text-[#5b6978] ${
                  phoneError
                    ? "border-[#ff5a4f] focus:border-[#ff5a4f]"
                    : "border-[#2b3542] focus:border-[#f5a623]"
                }`}
              />
              <button
                type="submit"
                disabled={dispatching || !phoneInput.trim()}
                className="px-3 py-1.5 rounded bg-[#f5a623] hover:bg-[#ffba42] text-[#111418] font-display text-[11px] font-bold tracking-[0.08em] cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              >
                Call My Phone
              </button>
            </div>
            {phoneError && (
              <p
                id="callback-phone-error"
                role="alert"
                className="mt-1.5 rounded px-2 py-1 text-[11px] bg-[#261414] border border-[#ff3b30]/50 text-[#ffb0aa]"
              >
                {phoneError}
              </p>
            )}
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
            STATION SETTINGS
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
              <span className="text-[#9aa7b6]">Voice &amp; Sound Effects</span>
              <button
                type="button"
                onClick={onToggleMute}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1b222b] border border-[#313d4d] text-[11px] text-[#e8eff6] cursor-pointer hover:border-[#f5a623]"
              >
                {muted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-[#ff6b63]" />
                    Muted
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[#39ff88]" />
                    Sound On
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9aa7b6]">Direct Dial Number</span>
              {trunkPhoneNumber && toTelHref(trunkPhoneNumber) ? (
                <a
                  href={toTelHref(trunkPhoneNumber) || undefined}
                  className="text-[#f5d89f] hover:text-[#fbbf24] underline decoration-[#f5a623]/40 underline-offset-2 font-mono text-[11px]"
                >
                  {formatDirectDialNumber(trunkPhoneNumber)}
                </a>
              ) : (
                <span className="text-[#e8eff6] font-mono text-[11px]">
                  Browser Console
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void onResetShift()}
              className="w-full mt-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-[#231818] hover:bg-[#341f1f] border border-[#ff3b30]/40 text-[#ffb0aa] font-display text-[11px] font-bold tracking-[0.12em] cursor-pointer transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Shift (23:47:00)
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
