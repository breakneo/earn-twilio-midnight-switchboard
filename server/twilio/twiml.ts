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
 * 按当前 TTS Provider (Google / ElevenLabs) 选择角色专属声线（顶层属性与 <Language> 子节点 100% 单一数据源）
 */
export function resolveNpcRelayVoice(
  profile: NpcProfile,
  ttsProvider: string
): string {
  if (ttsProvider.trim().toLowerCase() === "elevenlabs") {
    return profile.relayVoices.elevenlabs;
  }
  return profile.relayVoices.google;
}

/**
 * 生成 4 位角色各自独立的 <Language> 配置，支持单通 ConversationRelay 电话内
 * 通过 { type: "language", ttsLanguage } 与 { type: "text", lang } 动态切声不挂断。
 */
function buildNpcLanguageElements(config: AppConfig): string[] {
  const lines: LineId[] = [1, 2, 3, 4];
  return lines.map((line) => {
    const p = NPC_PROFILES[line];
    const voice = resolveNpcRelayVoice(p, config.twilioTtsProvider);
    return `      <Language code="${escapeXml(p.ttsLanguage)}" ttsProvider="${escapeXml(
      config.twilioTtsProvider
    )}" voice="${escapeXml(voice)}" transcriptionProvider="${escapeXml(
      config.twilioTranscriptionProvider
    )}" speechModel="${escapeXml(config.twilioSpeechModel)}" />`;
  });
}

export function resolvePrimaryTtsLanguage(profile: NpcProfile): string {
  return profile.ttsLanguage;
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
 * 开场白统一由 WebSocket setup 下发 { type: "language" } 后流式单次播报，杜绝双重开场白与开场串声。
 */
export function buildVoiceTwiml(
  config: AppConfig,
  opts: VoiceTwimlOptions = {}
): string {
  const lineId: LineId = opts.lineId || 1;
  const profile = NPC_PROFILES[lineId];
  const baseUrl = opts.baseUrl || config.publicBaseUrl;
  const wsUrl = toWebsocketUrl(baseUrl, "/ws/conversation-relay");
  const primaryVoice = resolveNpcRelayVoice(profile, config.twilioTtsProvider);
  const primaryLang = resolvePrimaryTtsLanguage(profile);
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
    `      <Parameter name="npcId" value="${escapeXml(profile.npcId)}" />`
  );
  params.push(
    `      <Parameter name="initialLine" value="${escapeXml(String(lineId))}" />`
  );
  if (opts.welcomeGreeting) {
    params.push(
      `      <Parameter name="openingLine" value="${escapeXml(opts.welcomeGreeting)}" />`
    );
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Response>`,
    `  <Connect>`,
    `    <ConversationRelay url="${escapeXml(wsUrl)}" voice="${escapeXml(
      primaryVoice
    )}" ttsLanguage="${escapeXml(primaryLang)}" transcriptionLanguage="en-US" ttsProvider="${escapeXml(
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
 * 生成主动回拨专用 TwiML，顶层声线、语言码与 <Language> 子节点 100% 匹配对应角色；
 * 开场白经 Parameter 透传给 WS setup 统一单次播报，彻底消除双重开场白。
 */
export function buildOutboundTwiml(
  config: AppConfig,
  opts: OutboundTwimlOptions
): string {
  const profile = NPC_BY_ID[opts.npcId] || NPC_PROFILES[1];
  const baseUrl = opts.baseUrl || config.publicBaseUrl;
  const wsUrl = toWebsocketUrl(baseUrl, "/ws/conversation-relay");
  const primaryVoice = resolveNpcRelayVoice(profile, config.twilioTtsProvider);
  const primaryLang = resolvePrimaryTtsLanguage(profile);
  const greeting = opts.openingLine || profile.greeting;
  const languageNodes = buildNpcLanguageElements(config);

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Response>`,
    `  <Connect>`,
    `    <ConversationRelay url="${escapeXml(wsUrl)}" voice="${escapeXml(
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
    `      <Parameter name="openingLine" value="${escapeXml(greeting)}" />`,
    `    </ConversationRelay>`,
    `  </Connect>`,
    `</Response>`,
  ].join("\n");
}
