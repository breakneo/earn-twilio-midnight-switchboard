import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import {
  bindTwilioCallLifecycle,
  DESK_MONITOR_FALLBACK_NOTICE,
  type TwilioCallLike,
} from "../web/src/hooks/twilioCallLifecycle.js";
import {
  formatDirectDialNumber,
  toTelHref,
} from "../web/src/utils/phoneFormat.js";

class MockTwilioCall extends EventEmitter implements TwilioCallLike {
  private _status: string;

  constructor(initialStatus = "connecting") {
    super();
    this._status = initialStatus;
  }

  status(): string {
    return this._status;
  }

  setStatus(next: string): void {
    this._status = next;
  }

  disconnect(): void {
    this._status = "closed";
    this.emit("disconnect");
  }
}

describe("P0 Twilio Pre-Accept Mic Denial Fallback Lifecycle", () => {
  it("triggers desk-monitor fallback exactly once when error (31401 PermissionDeniedError) precedes disconnect before accept", () => {
    const call = new MockTwilioCall("connecting");
    const onAccepted = vi.fn();
    const onEnded = vi.fn();
    const onPreAcceptFallback = vi.fn();

    const handle = bindTwilioCallLifecycle(call, {
      onAccepted,
      onEnded,
      onPreAcceptFallback,
    });

    const err = Object.assign(new Error("PermissionDeniedError"), {
      code: 31401,
      name: "PermissionDeniedError",
    });
    call.setStatus("closed");
    call.emit("error", err);
    call.emit("disconnect");
    call.emit("cancel");

    expect(handle.isAccepted()).toBe(false);
    expect(handle.hasFallbackTriggered()).toBe(true);
    expect(onPreAcceptFallback).toHaveBeenCalledTimes(1);
    expect(onPreAcceptFallback).toHaveBeenCalledWith("error", err);
    expect(onEnded).not.toHaveBeenCalled();
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it("triggers desk-monitor fallback exactly once when disconnect precedes error (exact @twilio/voice-sdk getUserMedia rejection sequence)", () => {
    const call = new MockTwilioCall("connecting");
    const onAccepted = vi.fn();
    const onEnded = vi.fn();
    const onPreAcceptFallback = vi.fn();

    const handle = bindTwilioCallLifecycle(call, {
      onAccepted,
      onEnded,
      onPreAcceptFallback,
    });

    const err = Object.assign(new Error("PermissionDeniedError"), {
      code: 31401,
      name: "PermissionDeniedError",
    });
    call.setStatus("closed");
    call.emit("disconnect");
    call.emit("error", err);

    expect(handle.hasFallbackTriggered()).toBe(true);
    expect(onPreAcceptFallback).toHaveBeenCalledTimes(1);
    expect(onPreAcceptFallback).toHaveBeenCalledWith("disconnect", undefined);
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("recovers immediately if call is already closed before listeners are attached (microtask race)", () => {
    const call = new MockTwilioCall("closed");
    const onAccepted = vi.fn();
    const onEnded = vi.fn();
    const onPreAcceptFallback = vi.fn();

    const handle = bindTwilioCallLifecycle(call, {
      onAccepted,
      onEnded,
      onPreAcceptFallback,
    });

    // Subsequent late events from SDK must be ignored
    call.emit("error", { code: 31401 });
    call.emit("disconnect");

    expect(handle.hasFallbackTriggered()).toBe(true);
    expect(onPreAcceptFallback).toHaveBeenCalledTimes(1);
    expect(onPreAcceptFallback).toHaveBeenCalledWith(
      "closed_before_accept",
      undefined
    );
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("ends normally without fallback when disconnect occurs after accept", () => {
    const call = new MockTwilioCall("connecting");
    const onAccepted = vi.fn();
    const onEnded = vi.fn();
    const onPreAcceptFallback = vi.fn();

    const handle = bindTwilioCallLifecycle(call, {
      onAccepted,
      onEnded,
      onPreAcceptFallback,
    });

    call.setStatus("open");
    call.emit("accept");
    call.disconnect();

    expect(handle.isAccepted()).toBe(true);
    expect(handle.hasFallbackTriggered()).toBe(false);
    expect(onAccepted).toHaveBeenCalledTimes(1);
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(onPreAcceptFallback).not.toHaveBeenCalled();
  });

  it("ends normally without fallback when operator manually hangs up before accept", () => {
    const call = new MockTwilioCall("connecting");
    const onAccepted = vi.fn();
    const onEnded = vi.fn();
    const onPreAcceptFallback = vi.fn();

    const handle = bindTwilioCallLifecycle(call, {
      onAccepted,
      onEnded,
      onPreAcceptFallback,
    });

    handle.markManualEnd();
    call.disconnect();

    expect(handle.isAccepted()).toBe(false);
    expect(handle.hasFallbackTriggered()).toBe(false);
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(onPreAcceptFallback).not.toHaveBeenCalled();
  });

  it("keeps the desk-monitor fallback notice strictly in-universe (zero fourth-wall terms)", () => {
    expect(DESK_MONITOR_FALLBACK_NOTICE).toBeTruthy();
    const banned = /\b(AI|LLM|Twilio|WebRTC|SDK|Deepgram|Mock|Simulator|NPC|WebSocket|Chatbot)\b/i;
    expect(DESK_MONITOR_FALLBACK_NOTICE).not.toMatch(banned);
  });
});

describe("P2 Station Settings Direct Dial Phone Formatting", () => {
  it("formats NANP E.164 numbers consistently as +1 (XXX) XXX-XXXX and generates RFC 3966 tel: URIs", () => {
    expect(formatDirectDialNumber("+12293215933")).toBe("+1 (229) 321-5933");
    expect(formatDirectDialNumber("+1 (229) 321-5933")).toBe("+1 (229) 321-5933");
    expect(formatDirectDialNumber("+442079460958")).toBe("+442079460958");
    expect(formatDirectDialNumber(null)).toBe("");

    expect(toTelHref("+12293215933")).toBe("tel:+12293215933");
    expect(toTelHref("+1 (229) 321-5933")).toBe("tel:+12293215933");
    expect(toTelHref(null)).toBeNull();
  });
});
