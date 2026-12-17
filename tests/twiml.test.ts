import { describe, expect, it } from "vitest";
import { loadConfig } from "../server/config.js";
import {
  buildOutboundTwiml,
  buildVoiceTwiml,
  escapeXml,
  toWebsocketUrl,
} from "../server/twilio/twiml.js";

describe("TwiML Generation & XML Security", () => {
  const baseConfig = loadConfig({
    PUBLIC_BASE_URL: "https://switchboard.example.com",
    TWILIO_TTS_PROVIDER: "Google",
    TWILIO_TRANSCRIPTION_PROVIDER: "Deepgram",
    TWILIO_SPEECH_MODEL: "nova-3-general",
  });

  it("escapes all XML special characters cleanly", () => {
    const raw = `<script>alert("x" & 'y')</script>`;
    expect(escapeXml(raw)).toBe(
      "&lt;script&gt;alert(&quot;x&quot; &amp; &apos;y&apos;)&lt;/script&gt;"
    );
  });

  it("converts http/https URLs to ws/wss WebSocket URLs", () => {
    expect(toWebsocketUrl("https://demo.ngrok.app/", "/ws/conversation-relay")).toBe(
      "wss://demo.ngrok.app/ws/conversation-relay"
    );
    expect(toWebsocketUrl("http://localhost:3001", "/ws/conversation-relay")).toBe(
      "ws://localhost:3001/ws/conversation-relay"
    );
  });

  it("generates valid ConversationRelay voice TwiML with escaped attributes", () => {
    const xml = buildVoiceTwiml(baseConfig, {
      sessionId: `sess_"<bad>&'`,
      callerId: "+14155550199",
      lineId: 1,
    });

    expect(xml).toContain(`<?xml version="1.0" encoding="UTF-8"?>`);
    expect(xml).toContain(`<Response>`);
    expect(xml).toContain(`<Connect>`);
    expect(xml).toContain(
      `url="wss://switchboard.example.com/ws/conversation-relay"`
    );
    expect(xml).toContain(`dtmfDetection="true"`);
    expect(xml).toContain(`interruptible="any"`);
    expect(xml).toContain(
      `value="sess_&quot;&lt;bad&gt;&amp;&apos;"`
    );
    expect(xml).not.toContain(`sess_"<bad>`);
  });

  it("generates outbound callback TwiML with unified NPC voice/language and zero duplicate welcomeGreeting", () => {
    const xml = buildOutboundTwiml(baseConfig, {
      sessionId: "st9_cb01",
      npcId: "kai",
      openingLine: "Operator—why did you tell Elena where I was hiding?",
    });

    expect(xml).not.toContain(`welcomeGreeting=`);
    expect(xml).toContain(`voice="en-IN-Neural2-B" ttsLanguage="en-IN"`);
    expect(xml).toContain(`<Language code="en-IN" ttsProvider="Google" voice="en-IN-Neural2-B"`);
    expect(xml).toContain(`<Parameter name="npcId" value="kai" />`);
    expect(xml).toContain(`<Parameter name="initialLine" value="3" />`);
    expect(xml).toContain(`<Parameter name="callback" value="true" />`);
    expect(xml).toContain(
      `<Parameter name="openingLine" value="Operator—why did you tell Elena where I was hiding?" />`
    );
  });
});
