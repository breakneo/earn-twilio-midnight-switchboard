import type { LineId } from "../../shared/types.js";
import type { AppConfig } from "../config.js";
import { NPC_PROFILES } from "../game/npcs.js";

export const MAX_TTS_TEXT_LENGTH = 600;
export const TTS_LRU_MAX_ENTRIES = 64;
const DEFAULT_TTS_TIMEOUT_MS = 12_000;
const DEEPGRAM_SPEAK_ENDPOINT = "https://api.deepgram.com/v1/speak";

/**
 * 内存 LRU 音频缓存（缓存固定开场白与高频短句，零延迟秒播且节省额度）
 */
export class NeuralTtsLruCache {
  private readonly entries = new Map<string, { audio: Buffer; model: string }>();

  constructor(private readonly maxEntries = TTS_LRU_MAX_ENTRIES) {}

  get(key: string): { audio: Buffer; model: string } | undefined {
    const existing = this.entries.get(key);
    if (!existing) return undefined;
    // 刷新 LRU 热度顺序
    this.entries.delete(key);
    this.entries.set(key, existing);
    return existing;
  }

  set(key: string, value: { audio: Buffer; model: string }): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(key, value);
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}

export interface NeuralTtsRequest {
  text: string;
  lineId: LineId;
}

export type NeuralTtsResult =
  | {
      ok: true;
      audio: Buffer;
      cacheHit: boolean;
      modelUsed: string;
    }
  | {
      ok: false;
      status: 400 | 503;
      reason:
        | "invalid_line"
        | "empty_text"
        | "text_too_long"
        | "neural_tts_unconfigured"
        | "upstream_unavailable";
    };

async function fetchDeepgramModelAudio(
  apiKey: string,
  model: string,
  text: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<{ ok: true; audio: Buffer } | { ok: false; status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      return { ok: false, status: 503 };
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }
  const url = `${DEEPGRAM_SPEAK_ENDPOINT}?model=${encodeURIComponent(
    model
  )}&encoding=mp3`;

  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return { ok: false, status: res.status };
    }

    const arrayBuf = await res.arrayBuffer();
    const audio = Buffer.from(arrayBuf);
    if (audio.length === 0) {
      return { ok: false, status: 502 };
    }
    return { ok: true, audio };
  } catch {
    return { ok: false, status: 503 };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

export interface TtsWarmupState {
  enabled: boolean;
  inProgress: boolean;
  ready: boolean;
  total: number;
  cached: number;
  failed: number;
}

export const WARMUP_LINE_IDS: readonly LineId[] = [1, 2, 3, 4];

/**
 * 通过 Deepgram Aura-2 合成真人电影级角色语音（MP3 二进制流）：
 * - 若 aura-2-* 模型返回 400/404，自动平滑降级到同气质 aura-* v1 音色；
 * - 命中 LRU 缓存时毫秒级直出；
 * - 未配 Key 或上游异常时安全返回 503，交由前端静默降级至自然语音兜底。
 */
export async function synthesizeNeuralSpeech(
  config: AppConfig,
  req: NeuralTtsRequest,
  options?: {
    fetchImpl?: typeof fetch;
    cache?: NeuralTtsLruCache;
    timeoutMs?: number;
    signal?: AbortSignal;
  }
): Promise<NeuralTtsResult> {
  if (![1, 2, 3, 4].includes(req.lineId)) {
    return { ok: false, status: 400, reason: "invalid_line" };
  }

  const normalizedText = req.text.trim().replace(/\s+/g, " ");
  if (!normalizedText) {
    return { ok: false, status: 400, reason: "empty_text" };
  }
  if (normalizedText.length > MAX_TTS_TEXT_LENGTH) {
    return { ok: false, status: 400, reason: "text_too_long" };
  }

  if (!config.deepgramApiKey) {
    return { ok: false, status: 503, reason: "neural_tts_unconfigured" };
  }

  const cache = options?.cache;
  const cacheKey = `${req.lineId}:${normalizedText}`;
  const cached = cache?.get(cacheKey);
  if (cached) {
    return {
      ok: true,
      audio: cached.audio,
      cacheHit: true,
      modelUsed: cached.model,
    };
  }

  const profile = NPC_PROFILES[req.lineId];
  const fetchImpl = options?.fetchImpl || fetch;
  const timeoutMs = options?.timeoutMs || DEFAULT_TTS_TIMEOUT_MS;

  const primary = await fetchDeepgramModelAudio(
    config.deepgramApiKey,
    profile.deepgramVoices.aura2,
    normalizedText,
    fetchImpl,
    timeoutMs,
    options?.signal
  );

  if (primary.ok) {
    cache?.set(cacheKey, {
      audio: primary.audio,
      model: profile.deepgramVoices.aura2,
    });
    return {
      ok: true,
      audio: primary.audio,
      cacheHit: false,
      modelUsed: profile.deepgramVoices.aura2,
    };
  }

  // Aura-2 模型若返回 400/404，自动平滑回退到 Aura-1 同气质声线
  if (primary.status === 400 || primary.status === 404) {
    const fallback = await fetchDeepgramModelAudio(
      config.deepgramApiKey,
      profile.deepgramVoices.aura1,
      normalizedText,
      fetchImpl,
      timeoutMs,
      options?.signal
    );
    if (fallback.ok) {
      cache?.set(cacheKey, {
        audio: fallback.audio,
        model: profile.deepgramVoices.aura1,
      });
      return {
        ok: true,
        audio: fallback.audio,
        cacheHit: false,
        modelUsed: profile.deepgramVoices.aura1,
      };
    }
  }

  return { ok: false, status: 503, reason: "upstream_unavailable" };
}

/**
 * 服务启动异步预热 4 条线路固定开场白至现有 TTS LRU 缓存：
 * - 单句异常仅打 warn 日志，绝不中断其他线路预热或导致进程崩溃；
 * - 绝不阻塞 HTTP 端口监听与 /api/health。
 */
export async function warmupOpeningGreetings(
  config: AppConfig,
  cache: NeuralTtsLruCache,
  options?: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    signal?: AbortSignal;
    onProgress?: (state: TtsWarmupState) => void;
    logger?: Pick<Console, "info" | "warn">;
  }
): Promise<TtsWarmupState> {
  const total = WARMUP_LINE_IDS.length;
  const logger = options?.logger || console;

  if (!config.deepgramApiKey || !config.ttsWarmup) {
    const disabledState: TtsWarmupState = {
      enabled: false,
      inProgress: false,
      ready: false,
      total,
      cached: 0,
      failed: 0,
    };
    options?.onProgress?.({ ...disabledState });
    return disabledState;
  }

  const state: TtsWarmupState = {
    enabled: true,
    inProgress: true,
    ready: false,
    total,
    cached: 0,
    failed: 0,
  };
  options?.onProgress?.({ ...state });

  await Promise.allSettled(
    WARMUP_LINE_IDS.map(async (lineId) => {
      const profile = NPC_PROFILES[lineId];
      try {
        const result = await synthesizeNeuralSpeech(
          config,
          { lineId, text: profile.greeting },
          {
            fetchImpl: options?.fetchImpl,
            cache,
            timeoutMs: options?.timeoutMs,
            signal: options?.signal,
          }
        );
        if (result.ok) {
          state.cached += 1;
        } else {
          state.failed += 1;
          logger.warn(
            `[Midnight Switchboard] TTS warmup skipped Line ${lineId} (${profile.npcId}): ${result.reason}`
          );
        }
      } catch (err) {
        state.failed += 1;
        logger.warn(
          `[Midnight Switchboard] TTS warmup error on Line ${lineId} (${profile.npcId}): ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      } finally {
        options?.onProgress?.({ ...state });
      }
    })
  );

  state.inProgress = false;
  state.ready = state.cached === total;
  options?.onProgress?.({ ...state });

  if (state.ready) {
    logger.info(
      `[Midnight Switchboard] TTS opening greetings warmed (${state.cached}/${state.total} cached).`
    );
  } else {
    logger.warn(
      `[Midnight Switchboard] TTS warmup partial (${state.cached}/${state.total} cached, ${state.failed} failed).`
    );
  }

  return { ...state };
}
