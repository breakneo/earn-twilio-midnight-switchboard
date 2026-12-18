import dotenv from "dotenv";

// 加载本地 .env（如果存在），绝不硬编码任何密钥
dotenv.config();

export type LlmProviderName = "gemini" | "groq" | "openai" | "anthropic" | "scripted";

export interface AppConfig {
  port: number;
  publicBaseUrl: string;
  sessionStorePath: string;
  llmProvider: LlmProviderName;
  geminiApiKey: string;
  geminiModel: string;
  groqApiKey: string;
  groqBaseUrl: string;
  groqModel: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
  anthropicApiKey: string;
  anthropicModel: string;
  deepgramApiKey: string;
  ttsWarmup: boolean;
  twilioAccountSid: string;
  twilioAuthToken: string;
  twilioApiKey: string;
  twilioApiSecret: string;
  twilioTwimlAppSid: string;
  twilioPhoneNumber: string;
  twilioValidateSignature: boolean;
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
    normalized === "groq" ||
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

function parseBoolean(raw: string | undefined, fallback = false): boolean {
  if (raw === undefined || raw === "") return fallback;
  const normalized = raw.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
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
    env.PUBLIC_BASE_URL ||
    env.RENDER_EXTERNAL_URL ||
    `http://localhost:${port}`
  ).replace(/\/+$/, "");
  const isTestEnv =
    (env.NODE_ENV || "").trim().toLowerCase() === "test" || Boolean(env.VITEST);

  return {
    port,
    publicBaseUrl,
    sessionStorePath: env.SESSION_STORE_PATH || "./data/sessions.json",
    llmProvider: parseProvider(env.LLM_PROVIDER),
    geminiApiKey: (env.GEMINI_API_KEY || "").trim(),
    geminiModel: (env.GEMINI_MODEL || "gemini-2.5-flash").trim(),
    groqApiKey: (env.GROQ_API_KEY || "").trim(),
    groqBaseUrl: (env.GROQ_BASE_URL || "https://api.groq.com/openai/v1")
      .trim()
      .replace(/\/+$/, ""),
    groqModel: (env.GROQ_MODEL || "qwen/qwen3.8-27b").trim(),
    openaiApiKey: (env.OPENAI_API_KEY || "").trim(),
    openaiBaseUrl: (env.OPENAI_BASE_URL || "https://api.openai.com/v1")
      .trim()
      .replace(/\/+$/, ""),
    openaiModel: (env.OPENAI_MODEL || "gpt-4o-mini").trim(),
    anthropicApiKey: (env.ANTHROPIC_API_KEY || "").trim(),
    anthropicModel: (env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest").trim(),
    deepgramApiKey: (env.DEEPGRAM_API_KEY || "").trim(),
    ttsWarmup: isTestEnv ? false : parseBoolean(env.TTS_WARMUP, true),
    twilioAccountSid: (env.TWILIO_ACCOUNT_SID || "").trim(),
    twilioAuthToken: (env.TWILIO_AUTH_TOKEN || "").trim(),
    twilioApiKey: (env.TWILIO_API_KEY || "").trim(),
    twilioApiSecret: (env.TWILIO_API_SECRET || "").trim(),
    twilioTwimlAppSid: (env.TWILIO_TWIML_APP_SID || "").trim(),
    twilioPhoneNumber: (env.TWILIO_PHONE_NUMBER || "").trim(),
    twilioValidateSignature: parseBoolean(env.TWILIO_VALIDATE_SIGNATURE, false),
    twilioTtsProvider: (env.TWILIO_TTS_PROVIDER || "ElevenLabs").trim(),
    twilioTranscriptionProvider: (
      env.TWILIO_TRANSCRIPTION_PROVIDER || "Deepgram"
    ).trim(),
    twilioSpeechModel: (env.TWILIO_SPEECH_MODEL || "nova-3-general").trim(),
    outboundAllowlist: parseAllowlist(env.OUTBOUND_ALLOWLIST),
    rateLimitPerMin: parsePositiveInt(env.RATE_LIMIT_PER_MIN, 6),
  };
}

export function isPublicHttpsUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host !== "localhost" &&
      host !== "127.0.0.1" &&
      host !== "0.0.0.0" &&
      host !== "::1"
    );
  } catch {
    return false;
  }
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

export function isTwilioClientOutboundConfigured(cfg: AppConfig): boolean {
  return Boolean(
    cfg.twilioAccountSid &&
      cfg.twilioAuthToken &&
      isPublicHttpsUrl(cfg.publicBaseUrl)
  );
}

function hasProviderKey(cfg: AppConfig, provider: LlmProviderName): boolean {
  if (provider === "gemini") return Boolean(cfg.geminiApiKey);
  if (provider === "groq") return Boolean(cfg.groqApiKey);
  if (provider === "openai") return Boolean(cfg.openaiApiKey);
  if (provider === "anthropic") return Boolean(cfg.anthropicApiKey);
  return true;
}

/**
 * 解析自动容灾 LLM 调用链：
 * 例如配置 Gemini + Groq 时返回 ["gemini", "groq", "scripted"]；
 * 仅配 scripted 或无外部 Key 时返回 ["scripted"]。
 */
export function resolveLlmChain(cfg: AppConfig): LlmProviderName[] {
  if (cfg.llmProvider === "scripted") {
    return ["scripted"];
  }

  const orderedCandidates: LlmProviderName[] = [
    cfg.llmProvider,
    "gemini",
    "groq",
    "openai",
    "anthropic",
  ];
  const chain: LlmProviderName[] = [];

  for (const candidate of orderedCandidates) {
    if (chain.includes(candidate)) continue;
    if (hasProviderKey(cfg, candidate)) {
      chain.push(candidate);
    }
  }

  chain.push("scripted");
  return chain;
}

export function resolveActiveLlmMode(cfg: AppConfig): LlmProviderName {
  return resolveLlmChain(cfg)[0] || "scripted";
}
