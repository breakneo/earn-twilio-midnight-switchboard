import { useEffect, useState } from "react";
import type { LineId } from "@shared/types";
import { DossierDrawer } from "./components/DossierDrawer";
import { IncomingCallModal } from "./components/IncomingCallModal";
import { IntroBriefingModal } from "./components/IntroBriefingModal";
import { MissionOutcomeModal } from "./components/MissionOutcomeModal";
import { PatchBay } from "./components/PatchBay";
import { SwitchboardDeck } from "./components/SwitchboardDeck";
import { TopStatusBar } from "./components/TopStatusBar";
import { useSwitchboard } from "./hooks/useSwitchboard";

export function App() {
  const sb = useSwitchboard();
  const [outcomeDismissed, setOutcomeDismissed] = useState(false);

  // 每当开启全新对局或结局变化时自动恢复结局弹窗显示
  useEffect(() => {
    setOutcomeDismissed(false);
  }, [sb.session?.sessionId, sb.session?.ending]);

  // 全局 DTMF 键盘快捷键（0-9 / * / #），当焦点不在输入框且无引导遮罩时触发
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (sb.showIntro) return;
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
            Warming emergency vacuum tubes &amp; checking subsea phone lines
          </p>
        </div>
      </div>
    );
  }

  const activeNpc = sb.session.npcs[sb.session.activeLine];
  const hasReadyCode =
    !sb.session.ending &&
    sb.session.clues.some(
      (c) =>
        (c.id === "valve_code_742" || c.id === "o0_truth_999") && c.unlocked
    );

  const handleSelectLine = (lineId: LineId) => {
    if (!sb.inCall) {
      sb.pickUp({ initialLine: lineId });
      return;
    }
    sb.switchLine(lineId);
  };

  const handleHearOutcomeCallback = () => {
    setOutcomeDismissed(true);
    void sb.triggerOutboundCallback(undefined, true);
  };

  const handlePlayAgain = () => {
    setOutcomeDismissed(false);
    void sb.startNewShift(false);
  };

  const showOutcomeModal =
    Boolean(sb.session.ending) && !outcomeDismissed && !sb.incomingRing;

  return (
    <div className="min-h-screen max-w-[1440px] mx-auto p-3 md:p-4 flex flex-col gap-3">
      <TopStatusBar
        remainingSeconds={sb.displayRemainingSeconds}
        coreTempC={sb.session.coreTempC}
        inCall={sb.inCall}
        activeLine={sb.session.activeLine}
        endingTitle={sb.session.endingTitle}
        muted={sb.muted}
        onToggleMute={sb.toggleMute}
        onNewShift={() => void sb.startNewShift(true)}
        onPickUp={() => sb.pickUp()}
        onHangUp={sb.hangUp}
      />

      <main className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 items-stretch">
        <div className="lg:col-span-3 flex flex-col">
          <PatchBay
            npcs={sb.session.npcs}
            activeLine={sb.session.activeLine}
            inCall={sb.inCall}
            highlightLine4={hasReadyCode}
            hasEnding={Boolean(sb.session.ending)}
            onSelectLine={handleSelectLine}
          />
        </div>

        <div className="lg:col-span-6 flex flex-col">
          <SwitchboardDeck
            session={sb.session}
            activeNpc={activeNpc}
            activeLine={sb.session.activeLine}
            inCall={sb.inCall}
            isSpeaking={sb.isSpeaking}
            isThinking={sb.isThinking}
            isListening={sb.isListening}
            speechSupported={sb.speechSupported}
            dtmfBuffer={sb.session.dtmfBuffer}
            transcript={sb.displayTranscript}
            streamingText={sb.streamingText}
            streamingLineId={sb.streamingLineId}
            consoleNotice={sb.consoleNotice}
            onSendPrompt={sb.sendPrompt}
            onSendDtmf={sb.sendDtmf}
            onSwitchLine={sb.switchLine}
            onDialSequence={sb.dialSequence}
            onInterrupt={sb.sendInterrupt}
            onToggleListening={sb.toggleListening}
            onPickUp={() => sb.pickUp()}
            onOpenOutcome={() => setOutcomeDismissed(false)}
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
            onResetShift={() => sb.startNewShift(true)}
          />
        </div>
      </main>

      {sb.showIntro && !sb.inCall && (
        <IntroBriefingModal
          onAnswerEmergencyCall={() => sb.pickUp({ initialLine: 1 })}
        />
      )}

      {showOutcomeModal && (
        <MissionOutcomeModal
          session={sb.session}
          onHearCallback={handleHearOutcomeCallback}
          onPlayAgain={handlePlayAgain}
          onClose={() => setOutcomeDismissed(true)}
        />
      )}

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
