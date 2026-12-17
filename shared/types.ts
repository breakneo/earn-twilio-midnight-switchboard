// 前后端共享的 Midnight Switchboard 领域类型定义

export type LineId = 1 | 2 | 3 | 4;

export type NpcId = "vance" | "elena" | "kai" | "o0";

export type InterruptibleMode = "any" | "dtmf" | "none";

export type EndingId =
  | "RESCUE_VALVE_RESET"
  | "HIDDEN_TRUTH_AWAKENED"
  | "PROTOCOL_OVERRIDE_COVERUP"
  | "MELTDOWN_MIDNIGHT";

export type ClueId =
  | "bay2_trapped"
  | "elena_log_purge"
  | "valve_code_742"
  | "o0_truth_999";

export interface NpcProfile {
  lineId: LineId;
  npcId: NpcId;
  name: string;
  codename: string;
  role: string;
  location: string;
  extension: string;
  /** Twilio ConversationRelay 推荐声线 ID (ElevenLabs 默认) */
  voiceId: string;
  /** Twilio ConversationRelay 多线动态切声对应的英文区域语言码 */
  ttsLanguage: string;
  /** 不同 TTS Provider 下的高辨识度声线映射（支持 ElevenLabs / Google） */
  relayVoices: {
    google: string;
    elevenlabs: string;
  };
  /** 网页端神经语音（Deepgram Aura-2 主声线 + Aura-1 自动平滑回退） */
  deepgramVoices: {
    aura2: string;
    aura1: string;
  };
  /** 本地浏览器语音合成自然音调/语速兜底配置（严禁极端变声） */
  browserVoice: {
    rate: number;
    pitch: number;
    preferredGender: "male" | "female" | "neutral";
  };
  greeting: string;
  personalityPrompt: string;
  hiddenSecret: string;
  initialTrust: number;
  initialPanic: number;
  initialSuspicion: number;
}

export interface NpcRuntimeState {
  lineId: LineId;
  npcId: NpcId;
  name: string;
  codename: string;
  role: string;
  location: string;
  extension: string;
  voiceId: string;
  trust: number;
  panic: number;
  suspicion: number;
  interruptible: InterruptibleMode;
  enraged: boolean;
  urgent: boolean;
  urgentReason: string | null;
  cutOff: boolean;
  turns: number;
}

export interface ClueEntry {
  id: ClueId;
  title: string;
  summary: string;
  sourceLine: LineId;
  unlocked: boolean;
  unlockedAt?: string;
}

export type TranscriptKind =
  | "npc"
  | "operator"
  | "system"
  | "dtmf"
  | "interrupt"
  | "ending";

export interface TranscriptEntry {
  id: string;
  timestamp: string;
  stationClock: string;
  kind: TranscriptKind;
  lineId?: LineId;
  npcId?: NpcId;
  speaker: string;
  text: string;
  interrupted?: boolean;
  meta?: Record<string, string | number | boolean>;
}

export interface CallbackPlan {
  id: string;
  sessionId: string;
  npcId: NpcId;
  lineId: LineId;
  npcName: string;
  reason: string;
  openingLine: string;
  createdAt: string;
  triggered: boolean;
  mode: "twilio" | "local";
}

export interface SessionState {
  sessionId: string;
  callerId: string;
  callCount: number;
  inCall: boolean;
  activeLine: LineId;
  /** 距离 00:00:00 的剩余秒数，初始为 780 秒（即 23:47:00） */
  remainingSeconds: number;
  /** 反应堆核心温度 (°C)，随时间与恐慌升高 */
  coreTempC: number;
  lockdownActive: boolean;
  logsPurged: boolean;
  kaiBetrayed: boolean;
  elenaExposed: boolean;
  vanceBay2Admitted: boolean;
  valveCodeRevealed: boolean;
  dtmfBuffer: string;
  ending: EndingId | null;
  endingTitle: string | null;
  endingSummary: string | null;
  npcs: Record<LineId, NpcRuntimeState>;
  clues: ClueEntry[];
  transcript: TranscriptEntry[];
  pendingCallback: CallbackPlan | null;
  createdAt: string;
  updatedAt: string;
}

export interface TelemetryEvent {
  type:
    | "state_sync"
    | "line_switched"
    | "transcript"
    | "interruptible_changed"
    | "urgent_alert"
    | "clue_unlocked"
    | "ending_triggered"
    | "callback_ready"
    | "call_connected"
    | "call_ended"
    | "token_chunk";
  sessionId: string;
  timestamp: string;
  payload: Record<string, unknown>;
}
