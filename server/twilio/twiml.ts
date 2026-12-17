import type { AppConfig } from "../config.js";
import type { LineId, NpcId, NpcProfile } from "../../shared/types.js";
import { NPC_BY_ID, NPC_PROFILES } from "../game/npcs.js";

/**
 * 严格 XML 转义，防止通过参数或开场白注入恶意 TwiML 标签
 */
export function escapeXml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function toWebsocketUrl(baseUrl: string, pathname: string): string {
  const normalized = baseUrl.replace(/\/+$/, "");
  if (normalized.startsWith("https://")) {
    return `wss://${normalized.slice("https://".length)}${pathname}`;
  }
  if (normalized.startsWith("http://")) {
    return `ws://${normalized.slice("http://".length)}${pathname}`;
  }
  return `wss://${normalized}${pathname}`;
}

/**
 * 按当前 TTS Provider (Google / ElevenLabs) 选择角色专属声线
 */
export function resolveNpcRelayVoice(
  profile: NpcProfile,
  ttsProvider: string,
  forLanguageSlot = false
): string {
  if (ttsProvider.trim().toLowerCase() === "elevenlabs") {
    return profile.relayVoices.elevenlabs;
  }
  return forLanguageSlot ? profile.relayVoices.google : profile.voiceId;
}

/**
 * 生成 4 位角色各自独立的 <Language> 配置，支持单通 ConversationRelay 电话内
 * 通过 { type: "language", ttsLanguage } 与 { type: "text", lang } 动态切声不挂断。
 */
function buildNpcLanguageElements(config: AppConfig): string[] {
  const lines: LineId[] = [1, 2, 3, 4];
  return lines.map((line) => {
    const p = NPC_PROFILES[line];
    const voice = resolveNpcRelayVoice(p, config.twilioTtsProvider, true);
    return `      <Language code="${escapeXml(p.ttsLanguage)}" ttsProvider="${escapeXml(
      config.twilioTtsProvider
    )}" voice="${escapeXml(voice)}" transcriptionProvider="${escapeXml(
      config.twilioTranscriptionProvider
    )}" speechModel="${escapeXml(config.twilioSpeechModel)}" />`;
  });
}

function resolvePrimaryTtsLanguage(profile: NpcProfile, ttsProvider: string): string {
  if (ttsProvider.trim().toLowerCase() === "elevenlabs") {
    return profile.ttsLanguage;
  }
  // 确保默认顶层 voice 与 ttsLanguage 区域一致（如 en-US-Neural2-J -> en-US, en-GB-Neural2-D -> en-GB）
  const match = profile.voiceId.match(/^([a-z]{2}-[A-Z]{2})-/);
  return match ? match[1] : profile.ttsLanguage;
}

export interface VoiceTwimlOptions {
  baseUrl?: string;
  sessionId?: string;
  callerId?: string;
  lineId?: LineId;
  welcomeGreeting?: string;
  interruptible?: "any" | "dtmf" | "none";
}

/**
 * 生成标准 Twilio ConversationRelay TwiML（呼入 / Voice JS SDK 拨入）
 */
export function buildVoiceTwiml(
  config: AppConfig,
  opts: VoiceTwimlOptions = {}
): string {
  const lineId: LineId = opts.lineId || 1;
  const profile = NPC_PROFILES[lineId];
  const baseUrl = opts.baseUrl || config.publicBaseUrl;
  const wsUrl = toWebsocketUrl(baseUrl, "/ws/conversation-relay");
  const primaryVoice = resolveNpcRelayVoice(profile, config.twilioTtsProvider, false);
  const primaryLang = resolvePrimaryTtsLanguage(profile, config.twilioTtsProvider);

  const greeting =
    opts.welcomeGreeting ||
    `Midnight Switchboard, Station Nine. ${profile.greeting}`;
  const interruptible = opts.interruptible || "any";

  const languageNodes = buildNpcLanguageElements(config);
  const params: string[] = [];
  if (opts.sessionId) {
    params.push(
      `      <Parameter name="sessionId" value="${escapeXml(opts.sessionId)}" />`
    );
  }
  if (opts.callerId) {
    params.push(
      `      <Parameter name="callerId" value="${escapeXml(opts.callerId)}" />`
    );
  }
  params.push(
    `      <Parameter name="initialLine" value="${escapeXml(String(lineId))}" />`
  );

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Response>`,
    `  <Connect>`,
    `    <ConversationRelay url="${escapeXml(wsUrl)}" welcomeGreeting="${escapeXml(
      greeting
    )}" welcomeGreetingInterruptible="${escapeXml(
      interruptible
    )}" voice="${escapeXml(primaryVoice)}" ttsLanguage="${escapeXml(
      primaryLang
    )}" transcriptionLanguage="en-US" ttsProvider="${escapeXml(
      config.twilioTtsProvider
    )}" transcriptionProvider="${escapeXml(
      config.twilioTranscriptionProvider
    )}" speechModel="${escapeXml(
      config.twilioSpeechModel
    )}" dtmfDetection="true" interruptible="${escapeXml(interruptible)}">`,
    ...languageNodes,
    ...params,
    `    </ConversationRelay>`,
    `  </Connect>`,
    `</Response>`,
  ].join("\n");
}

export interface OutboundTwimlOptions {
  baseUrl?: string;
  sessionId: string;
  npcId: NpcId;
  openingLine?: string;
}

/**
 * 生成 NPC 主动回拨专用 TwiML，接通即用对应 NPC 声线对质
 */
export function buildOutboundTwiml(
  config: AppConfig,
  opts: OutboundTwimlOptions
): string {
  const profile = NPC_BY_ID[opts.npcId] || NPC_PROFILES[1];
  const baseUrl = opts.baseUrl || config.publicBaseUrl;
  const wsUrl = toWebsocketUrl(baseUrl, "/ws/conversation-relay");
  const primaryVoice = resolveNpcRelayVoice(profile, config.twilioTtsProvider, false);
  const primaryLang = resolvePrimaryTtsLanguage(profile, config.twilioTtsProvider);
  const greeting = opts.openingLine || profile.greeting;
  const languageNodes = buildNpcLanguageElements(config);

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Response>`,
    `  <Connect>`,
    `    <ConversationRelay url="${escapeXml(wsUrl)}" welcomeGreeting="${escapeXml(
      greeting
    )}" welcomeGreetingInterruptible="any" voice="${escapeXml(
      primaryVoice
    )}" ttsLanguage="${escapeXml(primaryLang)}" transcriptionLanguage="en-US" ttsProvider="${escapeXml(
      config.twilioTtsProvider
    )}" transcriptionProvider="${escapeXml(
      config.twilioTranscriptionProvider
    )}" speechModel="${escapeXml(
      config.twilioSpeechModel
    )}" dtmfDetection="true" interruptible="any">`,
    ...languageNodes,
    `      <Parameter name="sessionId" value="${escapeXml(opts.sessionId)}" />`,
    `      <Parameter name="npcId" value="${escapeXml(profile.npcId)}" />`,
    `      <Parameter name="initialLine" value="${escapeXml(String(profile.lineId))}" />`,
    `      <Parameter name="callback" value="true" />`,
    `    </ConversationRelay>`,
    `  </Connect>`,
    `</Response>`,
  ].join("\n");
}
