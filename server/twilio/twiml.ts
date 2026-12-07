import type { AppConfig } from "../config.js";
import type { LineId, NpcId } from "../../shared/types.js";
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

  const greeting =
    opts.welcomeGreeting ||
    `Midnight Switchboard, Station Nine. ${profile.greeting}`;
  const interruptible = opts.interruptible || "any";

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
    )}" voice="${escapeXml(profile.voiceId)}" ttsProvider="${escapeXml(
      config.twilioTtsProvider
    )}" transcriptionProvider="${escapeXml(
      config.twilioTranscriptionProvider
    )}" speechModel="${escapeXml(
      config.twilioSpeechModel
    )}" dtmfDetection="true" interruptible="${escapeXml(interruptible)}">`,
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
  const greeting = opts.openingLine || profile.greeting;

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Response>`,
    `  <Connect>`,
    `    <ConversationRelay url="${escapeXml(wsUrl)}" welcomeGreeting="${escapeXml(
      greeting
    )}" voice="${escapeXml(profile.voiceId)}" ttsProvider="${escapeXml(
      config.twilioTtsProvider
    )}" transcriptionProvider="${escapeXml(
      config.twilioTranscriptionProvider
    )}" speechModel="${escapeXml(
      config.twilioSpeechModel
    )}" dtmfDetection="true" interruptible="any">`,
    `      <Parameter name="sessionId" value="${escapeXml(opts.sessionId)}" />`,
    `      <Parameter name="npcId" value="${escapeXml(profile.npcId)}" />`,
    `      <Parameter name="initialLine" value="${escapeXml(String(profile.lineId))}" />`,
    `      <Parameter name="callback" value="true" />`,
    `    </ConversationRelay>`,
    `  </Connect>`,
    `</Response>`,
  ].join("\n");
}
