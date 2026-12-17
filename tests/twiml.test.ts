import { describe, expect, it } from "vitest";
import { loadConfig } from "../server/config.js";
import {
  buildOutboundTwiml,
  buildVoiceTwiml,
  escapeXml,
  toWebsocketUrl,
} from "../server/twilio/twiml.js";

describe("TwiML Generation & XML Security", () => {
  const defaultElevenLabsConfig = loadConfig({
    PUBLIC_BASE_URL: "https://switchboard.example.com",
    TWILIO_TRANSCRIPTION_PROVIDER: "Deepgram",
    TWILIO_SPEECH_MODEL: "nova-3-general",
  });

  const googleConfig = loadConfig({
    PUBLIC_BASE_URL: "https://switchboard.example.com",
    TWILIO_TTS_PROVIDER: "Google",
    TWILIO_TRANSCRIPTION_PROVIDER: "Deepgram",
    TWILIO_SPEECH_MODEL: "nova-3-general",
  });

  it("defaults TWILIO_TTS_PROVIDER to ElevenLabs with aligned flash_v2_5 voices across all 4 <Language> nodes", () => {
    expect(defaultElevenLabsConfig.twilioTtsProvider).toBe("ElevenLabs");

    const xml = buildVoiceTwiml(defaultElevenLabsConfig, {
      sessionId: "st9_el01",
      callerId: "+14155550199",
      lineId: 1,
    });

    expect(xml).toContain(`ttsProvider="ElevenLabs"`);
    expect(xml).toContain(
      `voice="pNInz6obpgDQGcFmaJgB-flash_v2_5-1.08_0.8_0.7" ttsLanguage="en-US"`
    );
    expect(xml).toContain(
      `<Language code="en-US" ttsProvider="ElevenLabs" voice="pNInz6obpgDQGcFmaJgB-flash_v2_5-1.08_0.8_0.7"`
    );
    expect(xml).toContain(
      `<Language code="en-AU" ttsProvider="ElevenLabs" voice="EXAVITQu4vr4xnSDxMaL-flash_v2_5-1.0_0.9_0.8"`
    );
    expect(xml).toContain(
      `<Language code="en-IN" ttsProvider="ElevenLabs" voice="TX3LPaxmHKxFdv7VOQHJ-flash_v2_5-1.15_0.75_0.7"`
    );
    expect(xml).toContain(
      `<Language code="en-GB" ttsProvider="ElevenLabs" voice="JBFqnCBsd6RMkjVDRZzb-flash_v2_5-0.9_0.95_0.85"`
    );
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
    const xml = buildVoiceTwiml(defaultElevenLabsConfig, {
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

  it("generates outbound callback TwiML with unified NPC voice/language and zero duplicate welcomeGreeting (ElevenLabs default + Google override)", () => {
    const elevenXml = buildOutboundTwiml(defaultElevenLabsConfig, {
      sessionId: "st9_cb01",
      npcId: "kai",
      openingLine: "Operator—why did you tell Elena where I was hiding?",
    });

    expect(elevenXml).not.toContain(`welcomeGreeting=`);
    expect(elevenXml).toContain(
      `voice="TX3LPaxmHKxFdv7VOQHJ-flash_v2_5-1.15_0.75_0.7" ttsLanguage="en-IN"`
    );
    expect(elevenXml).toContain(
      `<Language code="en-IN" ttsProvider="ElevenLabs" voice="TX3LPaxmHKxFdv7VOQHJ-flash_v2_5-1.15_0.75_0.7"`
    );
    expect(elevenXml).toContain(`<Parameter name="npcId" value="kai" />`);
    expect(elevenXml).toContain(`<Parameter name="initialLine" value="3" />`);
    expect(elevenXml).toContain(`<Parameter name="callback" value="true" />`);
    expect(elevenXml).toContain(
      `<Parameter name="openingLine" value="Operator—why did you tell Elena where I was hiding?" />`
    );

    const googleXml = buildOutboundTwiml(googleConfig, {
      sessionId: "st9_cb02",
      npcId: "kai",
      openingLine: "Operator—why did you tell Elena where I was hiding?",
    });
    expect(googleXml).not.toContain(`welcomeGreeting=`);
    expect(googleXml).toContain(`voice="en-IN-Neural2-B" ttsLanguage="en-IN"`);
    expect(googleXml).toContain(
      `<Language code="en-IN" ttsProvider="Google" voice="en-IN-Neural2-B"`
    );
  });
});
