export interface TwilioCallLike {
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
  status?: () => string;
  disconnect?: () => void;
}

export interface TwilioCallLifecycleHandlers {
  onAccepted: () => void;
  onEnded: () => void;
  onPreAcceptFallback: (reason: string, error?: unknown) => void;
}

export interface TwilioCallLifecycleHandle {
  markManualEnd: () => void;
  isAccepted: () => boolean;
  hasFallbackTriggered: () => boolean;
}

export const DESK_MONITOR_FALLBACK_NOTICE =
  "Acoustic headset offline — routed via desk monitor.";

/**
 * Binds lifecycle listeners to a live voice call and ensures any pre-accept
 * failure (such as denied/missing microphone PermissionDeniedError 31401 or
 * early disconnect/cancel/reject before the call reaches `accept`) triggers
 * the desk-monitor fallback exactly once without leaking duplicate end events.
 */
export function bindTwilioCallLifecycle(
  call: TwilioCallLike,
  handlers: TwilioCallLifecycleHandlers
): TwilioCallLifecycleHandle {
  let accepted = false;
  let manualEnd = false;
  let settled = false;
  let fallbackTriggered = false;

  const handleAccept = () => {
    if (settled || manualEnd || accepted) return;
    accepted = true;
    handlers.onAccepted();
  };

  const handleTermination = (reason: string, error?: unknown) => {
    if (settled) return;
    settled = true;

    if (!accepted && !manualEnd) {
      fallbackTriggered = true;
      handlers.onPreAcceptFallback(reason, error);
      return;
    }

    handlers.onEnded();
  };

  call.on("accept", handleAccept);
  call.on("error", (err?: unknown) => handleTermination("error", err));
  call.on("disconnect", () => handleTermination("disconnect"));
  call.on("cancel", () => handleTermination("cancel"));
  call.on("reject", () => handleTermination("reject"));

  // Guard against the microtask race where getUserMedia rejection closes the
  // call before connect() resolves and listeners are attached.
  const initialStatus =
    typeof call.status === "function"
      ? String(call.status() || "").toLowerCase()
      : "";
  if (initialStatus === "open") {
    handleAccept();
  } else if (initialStatus === "closed") {
    handleTermination("closed_before_accept");
  }

  return {
    markManualEnd: () => {
      manualEnd = true;
    },
    isAccepted: () => accepted,
    hasFallbackTriggered: () => fallbackTriggered,
  };
}
