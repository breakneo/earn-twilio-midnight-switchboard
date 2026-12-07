import { useEffect } from "react";
import type { LineId } from "@shared/types";
import { DossierDrawer } from "./components/DossierDrawer";
import { IncomingCallModal } from "./components/IncomingCallModal";
import { PatchBay } from "./components/PatchBay";
import { SwitchboardDeck } from "./components/SwitchboardDeck";
import { TopStatusBar } from "./components/TopStatusBar";
import { useSwitchboard } from "./hooks/useSwitchboard";

export function App() {
  const sb = useSwitchboard();

  // 全局 DTMF 键盘快捷键（1-4 / 0-9 / * / #），当焦点不在输入框内时触发
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (/^[0-9*#]$/.test(e.key)) {
        sb.sendDtmf(e.key);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sb]);

  if (!sb.session) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="metal-panel rounded-lg px-6 py-5 text-center">
          <div className="font-display text-sm tracking-[0.2em] text-[#f5a623]">
            INITIALIZING STATION 9 SWITCHBOARD...
          </div>
          <p className="text-xs text-[#8f9ba8] mt-1">
            Warming emergency vacuum tubes & checking subsea trunks
          </p>
        </div>
      </div>
    );
  }

  const activeNpc = sb.session.npcs[sb.session.activeLine];

  const handleSelectLine = (lineId: LineId) => {
    if (!sb.inCall) {
      sb.pickUp();
      return;
    }
    sb.sendDtmf(String(lineId));
  };

  return (
    <div className="min-h-screen max-w-[1440px] mx-auto p-3 md:p-4 flex flex-col gap-3">
      <TopStatusBar
        remainingSeconds={sb.displayRemainingSeconds}
        coreTempC={sb.session.coreTempC}
        inCall={sb.inCall}
        endingTitle={sb.session.endingTitle}
        liveTrunkReady={sb.liveTrunkReady}
        onPickUp={() => sb.pickUp()}
        onHangUp={sb.hangUp}
      />

      <main className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 items-stretch">
        <div className="lg:col-span-3 flex flex-col">
          <PatchBay
            npcs={sb.session.npcs}
            activeLine={sb.session.activeLine}
            inCall={sb.inCall}
            onSelectLine={handleSelectLine}
          />
        </div>

        <div className="lg:col-span-6 flex flex-col">
          <SwitchboardDeck
            activeNpc={activeNpc}
            activeLine={sb.session.activeLine}
            inCall={sb.inCall}
            isSpeaking={sb.isSpeaking}
            isListening={sb.isListening}
            speechSupported={sb.speechSupported}
            dtmfBuffer={sb.session.dtmfBuffer}
            transcript={sb.session.transcript}
            streamingText={sb.streamingText}
            endingTitle={sb.session.endingTitle}
            endingSummary={sb.session.endingSummary}
            onSendPrompt={sb.sendPrompt}
            onSendDtmf={sb.sendDtmf}
            onInterrupt={sb.sendInterrupt}
            onToggleListening={sb.toggleListening}
            onPickUp={() => sb.pickUp()}
          />
        </div>

        <div className="lg:col-span-3 flex flex-col">
          <DossierDrawer
            clues={sb.session.clues}
            pendingCallback={sb.session.pendingCallback}
            muted={sb.muted}
            trunkPhoneNumber={sb.trunkPhoneNumber}
            liveTrunkReady={sb.liveTrunkReady}
            outboundNotice={sb.outboundNotice}
            onToggleMute={sb.toggleMute}
            onTriggerCallback={sb.triggerOutboundCallback}
            onResetShift={sb.resetShift}
          />
        </div>
      </main>

      {sb.incomingRing && (
        <IncomingCallModal
          callbackPlan={sb.incomingRing}
          onAnswer={sb.answerIncoming}
          onDismiss={sb.dismissIncoming}
        />
      )}
    </div>
  );
}

export default App;
