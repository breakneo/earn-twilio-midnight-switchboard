import dotenv from "dotenv";

// 加载本地 .env（如果存在），绝不硬编码任何密钥
dotenv.config();

export type LlmProviderName = "gemini" | "openai" | "anthropic" | "scripted";

export interface AppConfig {
  port: number;
  publicBaseUrl: string;
  sessionStorePath: string;
  llmProvider: LlmProviderName;
  geminiApiKey: string;
  geminiModel: string;
  openaiApiKey: string;
  openaiModel: string;
  anthropicApiKey: string;
  anthropicModel: string;
  twilioAccountSid: string;
  twilioAuthToken: string;
  twilioApiKey: string;
  twilioApiSecret: string;
  twilioTwimlAppSid: string;
  twilioPhoneNumber: string;
  twilioTtsProvider: string;
  twilioTranscriptionProvider: string;
  twilioSpeechModel: string;
  outboundAllowlist: string[];
  rateLimitPerMin: number;
}

function parseProvider(raw: string | undefined): LlmProviderName {
  const normalized = (raw || "gemini").trim().toLowerCase();
  if (
    normalized === "gemini" ||
    normalized === "openai" ||
    normalized === "anthropic" ||
    normalized === "scripted" ||
    normalized === "mock"
  ) {
    return normalized === "mock" ? "scripted" : normalized;
  }
  return "gemini";
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseAllowlist(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = parsePositiveInt(env.PORT, 3001);
  const publicBaseUrl = (
    env.PUBLIC_BASE_URL || `http://localhost:${port}`
  ).replace(/\/+$/, "");

  return {
    port,
    publicBaseUrl,
    sessionStorePath: env.SESSION_STORE_PATH || "./data/sessions.json",
    llmProvider: parseProvider(env.LLM_PROVIDER),
    geminiApiKey: (env.GEMINI_API_KEY || "").trim(),
    geminiModel: (env.GEMINI_MODEL || "gemini-2.5-flash").trim(),
    openaiApiKey: (env.OPENAI_API_KEY || "").trim(),
    openaiModel: (env.OPENAI_MODEL || "gpt-4o-mini").trim(),
    anthropicApiKey: (env.ANTHROPIC_API_KEY || "").trim(),
    anthropicModel: (env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest").trim(),
    twilioAccountSid: (env.TWILIO_ACCOUNT_SID || "").trim(),
    twilioAuthToken: (env.TWILIO_AUTH_TOKEN || "").trim(),
    twilioApiKey: (env.TWILIO_API_KEY || "").trim(),
    twilioApiSecret: (env.TWILIO_API_SECRET || "").trim(),
    twilioTwimlAppSid: (env.TWILIO_TWIML_APP_SID || "").trim(),
    twilioPhoneNumber: (env.TWILIO_PHONE_NUMBER || "").trim(),
    twilioTtsProvider: (env.TWILIO_TTS_PROVIDER || "Google").trim(),
    twilioTranscriptionProvider: (
      env.TWILIO_TRANSCRIPTION_PROVIDER || "Deepgram"
    ).trim(),
    twilioSpeechModel: (env.TWILIO_SPEECH_MODEL || "nova-3-general").trim(),
    outboundAllowlist: parseAllowlist(env.OUTBOUND_ALLOWLIST),
    rateLimitPerMin: parsePositiveInt(env.RATE_LIMIT_PER_MIN, 6),
  };
}

export function isTwilioVoiceTokenConfigured(cfg: AppConfig): boolean {
  return Boolean(
    cfg.twilioAccountSid &&
      cfg.twilioApiKey &&
      cfg.twilioApiSecret &&
      cfg.twilioTwimlAppSid
  );
}

export function isTwilioOutboundConfigured(cfg: AppConfig): boolean {
  return Boolean(
    cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioPhoneNumber
  );
}

export function resolveActiveLlmMode(cfg: AppConfig): LlmProviderName {
  if (cfg.llmProvider === "gemini" && cfg.geminiApiKey) return "gemini";
  if (cfg.llmProvider === "openai" && cfg.openaiApiKey) return "openai";
  if (cfg.llmProvider === "anthropic" && cfg.anthropicApiKey) {
    return "anthropic";
  }
  return "scripted";
}
