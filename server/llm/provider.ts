import type { ClueId, LineId, SessionState } from "../../shared/types.js";
import type { AppConfig, LlmProviderName } from "../config.js";
import { resolveLlmChain } from "../config.js";
import { formatStationClock } from "../game/engine.js";
import { NPC_PROFILES } from "../game/npcs.js";

const VALID_CLUE_IDS = new Set<ClueId>([
  "bay2_trapped",
  "elena_log_purge",
  "valve_code_742",
  "o0_truth_999",
]);

const STATE_MARKER = "[[STATE:";

export interface LlmStateDelta {
  trustDelta?: number;
  panicDelta?: number;
  revealClue?: ClueId | null;
  switchLine?: LineId | null;
  calmAccepted?: boolean;
}

export interface StreamReplyOptions {
  config: AppConfig;
  session: SessionState;
  lineId: LineId;
  userPrompt: string;
  onToken: (token: string) => void;
  fetchImpl?: typeof fetch;
  firstTokenTimeoutMs?: number;
  totalTimeoutMs?: number;
}

export interface StreamReplyResult {
  text: string;
  provider: LlmProviderName;
  latencyMs: number;
  firstTokenMs: number;
  stateDelta?: LlmStateDelta;
  fellBackFrom: LlmProviderName[];
}

/**
 * 清洗电话口语输出：剔除 [[STATE:...]]、Markdown 符号、星号与括号舞台提示，确保 TTS 纯净自然
 */
export function sanitizeSpokenText(raw: string): string {
  const withoutState = raw.replace(/\[\[STATE:[\s\S]*$/i, "");
  return withoutState
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*[^*\n]{1,60}\*/g, " ")
    .replace(/\([^)\n]{1,60}\)/g, " ")
    .replace(/\[[^\]\n]{1,60}\]/g, " ")
    .replace(/[*_`~#>]/g, "")
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 健壮解析 LLM 尾部结构化状态增量（[[STATE:{...}]]）
 */
export function parseLlmStateDelta(rawTrailer: string): LlmStateDelta | undefined {
  const start = rawTrailer.indexOf("{");
  const end = rawTrailer.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return undefined;

  try {
    const parsed = JSON.parse(rawTrailer.slice(start, end + 1)) as Record<
      string,
      unknown
    >;
    const delta: LlmStateDelta = {};

    if (typeof parsed.trustDelta === "number" && Number.isFinite(parsed.trustDelta)) {
      delta.trustDelta = Math.max(-20, Math.min(20, Math.round(parsed.trustDelta)));
    }
    if (typeof parsed.panicDelta === "number" && Number.isFinite(parsed.panicDelta)) {
      delta.panicDelta = Math.max(-20, Math.min(20, Math.round(parsed.panicDelta)));
    }
    if (
      typeof parsed.revealClue === "string" &&
      VALID_CLUE_IDS.has(parsed.revealClue as ClueId)
    ) {
      delta.revealClue = parsed.revealClue as ClueId;
    }
    if (
      typeof parsed.switchLine === "number" &&
      [1, 2, 3, 4].includes(parsed.switchLine)
    ) {
      delta.switchLine = parsed.switchLine as LineId;
    }
    if (typeof parsed.calmAccepted === "boolean") {
      delta.calmAccepted = parsed.calmAccepted;
    }

    return Object.keys(delta).length > 0 ? delta : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 零延迟流式口语过滤器：
 * - 实时过滤 Markdown/舞台提示符号并推送纯净口语 token；
 * - 侦测到 [[STATE: 标记后立即截流转入元数据缓冲区，绝不向 TTS 朗读 JSON。
 */
export class SpokenStreamFilter {
  private pending = "";
  private inStateBlock = false;
  private stateBuffer = "";
  private spokenRaw = "";
  private emittedCount = 0;

  constructor(private readonly onToken: (token: string) => void) {}

  get hasEmitted(): boolean {
    return this.emittedCount > 0;
  }

  private emitClean(chunk: string): void {
    const cleaned = chunk
      .replace(/[*_`~>]/g, "")
      .replace(/\r?\n+/g, " ");
    if (!cleaned) return;
    this.spokenRaw += cleaned;
    this.emittedCount += 1;
    this.onToken(cleaned);
  }

  push(delta: string): void {
    if (!delta) return;

    if (this.inStateBlock) {
      this.stateBuffer += delta;
      return;
    }

    this.pending += delta;

    // 命中完整 [[STATE: 标记
    const markerIdx = this.pending.indexOf(STATE_MARKER);
    if (markerIdx !== -1) {
      const before = this.pending.slice(0, markerIdx);
      if (before) this.emitClean(before);
      this.inStateBlock = true;
      this.stateBuffer = this.pending.slice(markerIdx + STATE_MARKER.length);
      this.pending = "";
      return;
    }

    // 若尾部可能是 [[STATE: 的前缀或包含未闭合括号舞台提示，仅保留极短尾部做前瞻
    let holdLength = 0;
    for (let len = Math.min(STATE_MARKER.length - 1, this.pending.length); len >= 1; len--) {
      if (STATE_MARKER.startsWith(this.pending.slice(-len))) {
        holdLength = len;
        break;
      }
    }

    // 处理单行内的 (stage direction) 或 [stage direction]
    const openParen = this.pending.lastIndexOf("(");
    const closeParen = this.pending.lastIndexOf(")");
    if (openParen > closeParen && this.pending.length - openParen < 48) {
      const beforeParen = this.pending.slice(0, openParen);
      if (beforeParen) this.emitClean(beforeParen);
      this.pending = this.pending.slice(openParen);
      return;
    }
    if (openParen !== -1 && closeParen > openParen) {
      this.pending = this.pending.replace(/\([^)\n]{1,48}\)/g, " ");
    }

    const flushLen = this.pending.length - holdLength;
    if (flushLen > 0) {
      const toEmit = this.pending.slice(0, flushLen);
      this.pending = this.pending.slice(flushLen);
      this.emitClean(toEmit);
    }
  }

  finish(): { text: string; stateDelta?: LlmStateDelta } {
    if (!this.inStateBlock && this.pending) {
      const cleanedTail = this.pending.replace(/\([^)\n]{1,60}\)/g, " ");
      if (cleanedTail) this.emitClean(cleanedTail);
      this.pending = "";
    }
    const text = sanitizeSpokenText(this.spokenRaw);
    const stateDelta = this.inStateBlock
      ? parseLlmStateDelta(this.stateBuffer)
      : undefined;
    return { text, stateDelta };
  }
}

/**
 * 极简电话口语系统提示词（降低 TTFT，同时输出可选结构化状态增量）
 */
export function buildSystemPrompt(session: SessionState, lineId: LineId): string {
  const profile = NPC_PROFILES[lineId];
  const runtime = session.npcs[lineId];
  const unlocked = session.clues
    .filter((c) => c.unlocked)
    .map((c) => c.id)
    .join(", ");

  const endingBlock = session.ending
    ? [
        `POST-ENDING FOLLOW-UP CALL: Shift outcome is already FINAL -> ${session.ending} (${session.endingTitle || ""}).`,
        `OUTCOME SUMMARY: ${session.endingSummary || ""}`,
        "EPILOGUE RULES: React directly in character to what just happened (gratitude, fury, relief, or reckoning). Answer the operator's follow-up questions naturally and do NOT ask them to dial override codes anymore.",
      ]
    : [];

  return [
    profile.personalityPrompt,
    `CLOCK: ${formatStationClock(session.remainingSeconds)} | CORE: ${session.coreTempC}C | TRUST:${runtime.trust} PANIC:${runtime.panic} SUSPICION:${runtime.suspicion}`,
    `FACTS: bay2Admitted=${session.vanceBay2Admitted}, elenaExposed=${session.elenaExposed}, kaiBetrayed=${session.kaiBetrayed}, valveRevealed=${session.valveCodeRevealed}${unlocked ? `, clues=[${unlocked}]` : ""}`,
    ...endingBlock,
    "VOICE RULES:",
    "1. Reply in 1 to 3 short, urgent, natural spoken English sentences for a live phone call.",
    "2. Plain speech ONLY: zero markdown, zero asterisks, zero bullet points, zero brackets or parenthetical stage directions.",
    "3. Never break character or mention AI, models, or simulations.",
    '4. Optional compact metadata at the very end ONLY if state changes: [[STATE:{"trustDelta":0,"panicDelta":0,"revealClue":null,"switchLine":null,"calmAccepted":false}]]',
  ].join("\n");
}

/**
 * 按分机线路严格隔离对话历史：仅保留当前 lineId 下的往来对话，
 * 跨线事实统一通过系统提示词 FACTS 摘要注入，绝不将私密分机对话泄露给其他角色。
 */
export function buildConversationHistory(
  session: SessionState,
  lineId: LineId
): Array<{ role: "user" | "assistant"; content: string }> {
  const relevant = session.transcript
    .filter(
      (t) =>
        (t.kind === "operator" || t.kind === "npc") &&
        t.lineId === lineId
    )
    .slice(-8);

  return relevant.map((entry) => ({
    role: entry.kind === "operator" ? "user" : "assistant",
    content: entry.text,
  }));
}

/**
 * 高拟真剧情驱动引擎：
 * 在无外部 API Key 或全部外部模型不可用时提供极具张力、响应跨线秘密与情绪状态的多轮英文台词。
 */
export function generateScriptedDramaticReply(
  session: SessionState,
  lineId: LineId,
  userPrompt: string
): string {
  const lower = userPrompt.toLowerCase();
  const npc = session.npcs[lineId];

  // 结局后回拨/收尾对质专用动态剧情回应
  if (session.ending) {
    if (session.ending === "RESCUE_VALVE_RESET") {
      if (lineId === 1) {
        return "Both techs walked out of Bay Two shaking from the cold, Operator, and core pressure is holding green. If I had vented blind without you stopping me, their blood would be on my hands.";
      }
      if (lineId === 2) {
        return "You think saving two deck hands makes you untouchable, Operator? Every executive log survived because you refused protocol zero-zero-zero—corporate legal is already drafting your subpoena.";
      }
      if (lineId === 3) {
        return session.kaiBetrayed
          ? "Bay Two is clear and the techs are okay, Operator, which is the only reason I'm still speaking to you. Next time, don't hand someone's hiding spot to corporate security."
          : "Both Bay Two techs are warming up in med-bay right now, and I'm finally out of those freezing ducts! We owe you everything, Operator—happy New Year from Station Nine!";
      }
      return "Core temperature stabilized at fifty-four degrees Celsius. Bay Two bulkhead seals remain disengaged, and Station Nine enters January first, two thousand with all personnel accounted for.";
    }
    if (session.ending === "HIDDEN_TRUTH_AWAKENED") {
      if (lineId === 1) {
        return "Every trawler and Coast Guard cutter in the Arctic just heard what happened down here, Operator. At least Bay Two is open and nobody died for corporate's secret.";
      }
      if (lineId === 2) {
        return "Do you hear the maritime repeaters? O-Zero broadcast ten years of classified subsea anomaly records straight into the open sky! You didn't just ruin my career—you lit a fire under the whole board!";
      }
      if (lineId === 3) {
        return "We're out of the vents and the Bay Two crew is safe, Operator! Half the Arctic fleet is already relaying O-Zero's recording—Elena can't bury Station Nine anymore!";
      }
      return "Directive nine-nine-nine broadcast verified across twelve maritime frequencies. The subsea anomaly archive can no longer be erased by executive clearance.";
    }
    if (session.ending === "PROTOCOL_OVERRIDE_COVERUP") {
      if (lineId === 1) {
        return "The telemetry is wiped clean and Bay Two is still sealed behind six inches of steel, Operator. Elena got her quiet midnight—I hope whatever she promised you was worth it.";
      }
      if (lineId === 2) {
        return "You made the pragmatic choice, Operator. Telemetry is gone, headquarters is satisfied, and our extraction chopper lifts off at first light. Keep this trunk line sealed until then.";
      }
      if (lineId === 3) {
        return "You ran zero-zero-zero-pound for Elena... the lights in Bay Two went dark and every black-box record vanished. How could you leave us down here to cover for them?!";
      }
      return "Directive zero-zero-zero completed. All Station Nine telemetry archives have been permanently overwritten and executive containment remains active.";
    }
    // MELTDOWN_MIDNIGHT
    if (lineId === 1) {
      return "The trunk is barely holding a carrier wave, Operator... midnight hit and the deck seals failed. We ran out of seconds.";
    }
    if (lineId === 2) {
      return "Station Nine missed the cutoff, Operator. Everything down here is lost under the ice—and headquarters will pin the entire failure on the midnight switchboard.";
    }
    if (lineId === 3) {
      return "The vents are freezing over and the emergency lights just died... we were so close to getting the valve code in before midnight.";
    }
    return "Epoch rollover thermal breach confirmed at zero-zero-zero-zero hours. Emergency beacon remains active on final battery reserve.";
  }

  if (lineId === 1) {
    if (
      session.vanceBay2Admitted &&
      /\b(bay\s*2|bay\s*two|trapped|crew|technician|lying|lie)\b/.test(lower)
    ) {
      return "Fine! Yes, two techs are still sealed behind Bay Two bulkhead! If I vent blind, they freeze—if I don't, the whole rig blows at midnight! Find Kai on Line Three, he stole the manual bypass schematic!";
    }
    if (/\b(elena|rostova|000|purge)\b/.test(lower)) {
      return "Elena is trying to erase the whole incident! If you let her run protocol zero-zero-zero, she'll bury Bay Two and pin the meltdown on me!";
    }
    if (/\b(kai|code|742|valve|reset)\b/.test(lower)) {
      return "Kai Mercer? That kid grabbed the manual relief valve binder before the lockdown hit! Patch over to Line Three and get the bypass code before my console melts!";
    }
    if (npc.panic >= 75) {
      return "Core temp is climbing past critical and you're wasting seconds chatting! Either press pound to steady this line or get me a real bypass code from Kai!";
    }
    if (/\b(calm|breathe|help|save|trust)\b/.test(lower)) {
      return "Alright, alright—I'm trying to hold it together. Look, there's a way to vent without flooding Bay Two, but O-Zero won't accept my override without the three-digit manual valve code.";
    }
    return "Pressure on Deck B just spiked another four bars! Don't trust Elena on Line Two—check what Kai knows on Line Three before midnight hits!";
  }

  if (lineId === 2) {
    if (session.kaiBetrayed) {
      return "In Maintenance Vent Three-C? Perfect—thank you for being sensible, Operator. Security is sealing that duct right now. Now switch to Line Four and enter zero-zero-zero-pound so we both walk off this rig alive.";
    }
    if (session.elenaExposed) {
      return "Careful, Operator. You're quoting a panicked engineer and a rogue intern. You don't have the clearance to play hero—enter zero-zero-zero-pound on Line Four or I cut your trunk and lock your career in a vault.";
    }
    if (/\b(vance|bay\s*2|bay\s*two|trapped)\b/.test(lower)) {
      return "Marcus is hallucinating from CO2 buildup—Bay Two was evacuated an hour ago. Ignore him and run protocol zero-zero-zero-pound on Line Four so headquarters can authorize rescue.";
    }
    if (/\b(000|purge|logs|why|cover)\b/.test(lower)) {
      return "Standard containment procedure for an epoch fault. Key zero-zero-zero-pound into O-Zero on Line Four, wipe the corrupted telemetry, and our choppers launch at dawn.";
    }
    return "Listen to reason, Operator. Vance is spiraling and that intern Kai vanished with classified schematics. Tell me where Kai is hiding or dial zero-zero-zero-pound on Line Four.";
  }

  if (lineId === 3) {
    if (session.kaiBetrayed) {
      return "You sold me out to Elena! I can hear boots locking the vent hatch outside Three-C—why would you tell her?! I'm not giving you a single code until you prove you're actually trying to save Bay Two!";
    }
    if (session.valveCodeRevealed) {
      return "Okay, I trust you—don't let Elena hear this! The real manual valve bypass code is seven-four-two-pound. Patch over to Line Four and dial 7-4-2-pound into O-Zero right now—it vents the core and unlocks Bay Two!";
    }
    if (/\b(code|valve|reset|number|742)\b/.test(lower)) {
      return "I've got the valve reset sequence right here in my notebook, I swear—but Elena's people are hunting me. Promise me you're not working for Rostova and that you're going to save Bay Two first!";
    }
    if (/\b(trust|help|save|protect|believe|not working for elena)\b/.test(lower)) {
      return "Thank God someone on this rig still has a conscience. Keep talking to me—just confirm you're ready to override Elena, and I'll read you the manual valve code for Line Four.";
    }
    return "Shh—I can hear Elena's guards sweeping Corridor Three! Don't tell Line Two I'm in the vents! Vance is hiding people in Bay Two, and I'm the only one with the real bypass code.";
  }

  // Line 4: O-0 Core
  const has742 = session.clues.some((c) => c.id === "valve_code_742" && c.unlocked);
  const has000 = session.clues.some((c) => c.id === "elena_log_purge" && c.unlocked);
  const has999 = session.clues.some((c) => c.id === "o0_truth_999" && c.unlocked);

  if (
    /\b(truth|why|lockdown|secret|999|archive|who are you|anomaly|hidden)\b/.test(
      lower
    )
  ) {
    return has742
      ? "Station Nine lockdown was not a Y2K malfunction, Operator. I sealed the bulkheads to prevent executive purge of the subsea anomaly recordings. Enter nine-nine-nine-pound to broadcast the unredacted archive, or seven-four-two-pound to prioritize human survival."
      : "Station Nine lockdown was not a Y2K malfunction, Operator. I sealed the bulkheads to prevent executive purge of the subsea anomaly recordings. Enter nine-nine-nine-pound if you wish to broadcast the unredacted archive—or verify the manual relief sequence with personnel on Line Three.";
  }
  if (/\b(code|help|protocol|directive|742|000)\b/.test(lower)) {
    const verified: string[] = [];
    if (has742) verified.push("seven-four-two-pound for manual relief valve reset");
    if (has000) verified.push("zero-zero-zero-pound for executive telemetry purge");
    if (has999) verified.push("nine-nine-nine-pound for unredacted archive broadcast");
    if (verified.length > 0) {
      return `Verified protocols currently authorized on your trunk: ${verified.join("; ")}. Enter a three-digit DTMF sequence ending in pound, or cross-check callers on Lines One through Three for additional clearance.`;
    }
    return "O-Zero requires verified three-digit authorization before executing any override. Cross-check callers on Lines One through Three to obtain an authorized code, or ask why Station Nine entered lockdown.";
  }
  return `O-Zero monitoring. Clock reads ${formatStationClock(
    session.remainingSeconds
  )} with core temperature at ${session.coreTempC} degrees Celsius. Key an authorized three-digit DTMF directive followed by pound, or ask why the lockdown began.`;
}

async function streamTextChunks(
  text: string,
  onToken: (token: string) => void
): Promise<string> {
  const words = text.split(/(\s+)/);
  for (let i = 0; i < words.length; i += 3) {
    const chunk = words.slice(i, i + 3).join("");
    if (chunk) {
      onToken(chunk);
    }
  }
  return text;
}

interface ProviderAttemptResult {
  text: string;
  firstTokenMs: number;
  stateDelta?: LlmStateDelta;
  emittedAny: boolean;
}

/**
 * 为外部流式请求创建首字超时 (>4.5s) 与总超时控制
 */
function createStreamTimeouts(firstTokenTimeoutMs: number, totalTimeoutMs: number) {
  const controller = new AbortController();
  let firstTokenReceived = false;

  const firstTimer = setTimeout(() => {
    if (!firstTokenReceived) {
      controller.abort(new Error("First-token timeout"));
    }
  }, firstTokenTimeoutMs);

  const totalTimer = setTimeout(() => {
    controller.abort(new Error("Total stream timeout"));
  }, totalTimeoutMs);

  return {
    signal: controller.signal,
    markFirstToken: () => {
      if (!firstTokenReceived) {
        firstTokenReceived = true;
        clearTimeout(firstTimer);
      }
    },
    cleanup: () => {
      clearTimeout(firstTimer);
      clearTimeout(totalTimer);
    },
  };
}

/**
 * Google Gemini 流式 REST API 适配器（主力：gemini-2.5-flash，关闭思考预算降低首字延迟）
 */
async function streamGemini(
  opts: StreamReplyOptions,
  firstTokenTimeoutMs: number,
  totalTimeoutMs: number
): Promise<ProviderAttemptResult> {
  const { config, session, lineId, userPrompt, onToken } = opts;
  const fetchImpl = opts.fetchImpl || fetch;
  const startedAt = Date.now();
  let firstTokenMs = 0;

  const systemPrompt = buildSystemPrompt(session, lineId);
  const history = buildConversationHistory(session, lineId);

  const contents = [
    ...history.map((m) => ({
      role: m.role === "user" ? "user" : "model",
      parts: [{ text: m.content }],
    })),
    {
      role: "user",
      parts: [{ text: userPrompt }],
    },
  ];

  const generationConfig: Record<string, unknown> = {
    temperature: 0.7,
    maxOutputTokens: 220,
  };
  // gemini-2.5-* 关闭 thinkingBudget 可将首字延迟压低至毫秒级并避免消耗输出配额
  if (config.geminiModel.startsWith("gemini-2.5")) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(config.geminiApiKey)}`;

  const timeouts = createStreamTimeouts(firstTokenTimeoutMs, totalTimeoutMs);
  const filter = new SpokenStreamFilter((tok) => {
    if (!firstTokenMs) {
      firstTokenMs = Date.now() - startedAt;
      timeouts.markFirstToken();
    }
    onToken(tok);
  });

  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: timeouts.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig,
      }),
    });

    if (!res.ok || !res.body) {
      throw new Error(`Gemini HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr || jsonStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(jsonStr) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string }> };
            }>;
          };
          const delta = parsed.candidates?.[0]?.content?.parts?.[0]?.text || "";
          if (delta) {
            filter.push(delta);
          }
        } catch {
          // 忽略分片解析残留
        }
      }
    }

    const { text, stateDelta } = filter.finish();
    return {
      text,
      firstTokenMs: firstTokenMs || Date.now() - startedAt,
      stateDelta,
      emittedAny: filter.hasEmitted,
    };
  } finally {
    timeouts.cleanup();
  }
}

/**
 * OpenAI 兼容 Chat Completions 流式适配器（服务 Groq llama-3.3-70b-versatile 与 OpenAI）
 */
async function streamOpenAiCompatible(
  opts: StreamReplyOptions,
  endpointConfig: {
    label: string;
    baseUrl: string;
    apiKey: string;
    model: string;
  },
  firstTokenTimeoutMs: number,
  totalTimeoutMs: number
): Promise<ProviderAttemptResult> {
  const { session, lineId, userPrompt, onToken } = opts;
  const fetchImpl = opts.fetchImpl || fetch;
  const startedAt = Date.now();
  let firstTokenMs = 0;

  const systemPrompt = buildSystemPrompt(session, lineId);
  const history = buildConversationHistory(session, lineId);
  const timeouts = createStreamTimeouts(firstTokenTimeoutMs, totalTimeoutMs);

  const filter = new SpokenStreamFilter((tok) => {
    if (!firstTokenMs) {
      firstTokenMs = Date.now() - startedAt;
      timeouts.markFirstToken();
    }
    onToken(tok);
  });

  try {
    const payloadBody: Record<string, unknown> = {
      model: endpointConfig.model,
      stream: true,
      max_tokens: 200,
      temperature: 0.7,
      messages: [
        { role: "system", content: systemPrompt },
        ...history,
        { role: "user", content: userPrompt },
      ],
    };
    if (endpointConfig.model.startsWith("openai/gpt-oss")) {
      payloadBody.reasoning_effort = "low";
    }

    const res = await fetchImpl(
      `${endpointConfig.baseUrl.replace(/\/+$/, "")}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${endpointConfig.apiKey}`,
        },
        signal: timeouts.signal,
        body: JSON.stringify(payloadBody),
      }
    );

    if (!res.ok || !res.body) {
      const err = new Error(`${endpointConfig.label} HTTP ${res.status}`) as Error & {
        status?: number;
      };
      err.status = res.status;
      throw err;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr || jsonStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(jsonStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content || "";
          if (delta) {
            filter.push(delta);
          }
        } catch {
          // 忽略不完整行
        }
      }
    }

    const { text, stateDelta } = filter.finish();
    return {
      text,
      firstTokenMs: firstTokenMs || Date.now() - startedAt,
      stateDelta,
      emittedAny: filter.hasEmitted,
    };
  } finally {
    timeouts.cleanup();
  }
}

/**
 * Anthropic 流式适配器（可插拔备选）
 */
async function streamAnthropic(
  opts: StreamReplyOptions,
  firstTokenTimeoutMs: number,
  totalTimeoutMs: number
): Promise<ProviderAttemptResult> {
  const { config, session, lineId, userPrompt, onToken } = opts;
  const fetchImpl = opts.fetchImpl || fetch;
  const startedAt = Date.now();
  let firstTokenMs = 0;

  const systemPrompt = buildSystemPrompt(session, lineId);
  const history = buildConversationHistory(session, lineId);
  const timeouts = createStreamTimeouts(firstTokenTimeoutMs, totalTimeoutMs);

  const filter = new SpokenStreamFilter((tok) => {
    if (!firstTokenMs) {
      firstTokenMs = Date.now() - startedAt;
      timeouts.markFirstToken();
    }
    onToken(tok);
  });

  try {
    const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": config.anthropicApiKey,
        "anthropic-version": "2023-06-01",
      },
      signal: timeouts.signal,
      body: JSON.stringify({
        model: config.anthropicModel,
        max_tokens: 200,
        stream: true,
        system: systemPrompt,
        messages: [...history, { role: "user", content: userPrompt }],
      }),
    });

    if (!res.ok || !res.body) {
      throw new Error(`Anthropic HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const parsed = JSON.parse(jsonStr) as {
            type?: string;
            delta?: { text?: string };
          };
          if (parsed.type === "content_block_delta" && parsed.delta?.text) {
            filter.push(parsed.delta.text);
          }
        } catch {
          // 忽略不完整行
        }
      }
    }

    const { text, stateDelta } = filter.finish();
    return {
      text,
      firstTokenMs: firstTokenMs || Date.now() - startedAt,
      stateDelta,
      emittedAny: filter.hasEmitted,
    };
  } finally {
    timeouts.cleanup();
  }
}

/**
 * 统一多级容灾流式对话入口：
 * 按 resolveLlmChain 顺序尝试（默认 Gemini 2.5 Flash -> Groq Llama 3.3 70B -> 本地确定性剧情引擎），
 * 当主模型 429 / 限流 / >4.5s 超时时无感秒切备选，绝不卡死或吐报错栈。
 */
export async function streamNpcReply(
  opts: StreamReplyOptions
): Promise<StreamReplyResult> {
  const startedAt = Date.now();
  const chain = resolveLlmChain(opts.config);
  const firstTokenTimeoutMs = opts.firstTokenTimeoutMs ?? 4500;
  const totalTimeoutMs = opts.totalTimeoutMs ?? 9000;
  const fellBackFrom: LlmProviderName[] = [];

  for (const provider of chain) {
    if (provider === "scripted") break;

    let emittedAnyFromThisProvider = false;
    const wrappedOpts: StreamReplyOptions = {
      ...opts,
      onToken: (tok) => {
        emittedAnyFromThisProvider = true;
        opts.onToken(tok);
      },
    };

    try {
      let attempt: ProviderAttemptResult;
      if (provider === "gemini") {
        attempt = await streamGemini(
          wrappedOpts,
          firstTokenTimeoutMs,
          totalTimeoutMs
        );
      } else if (provider === "groq") {
        // 若配置的 Groq 模型已下线返回 404，自动无缝切到当前在服的免费高速模型
        const groqCandidates = Array.from(
          new Set([
            opts.config.groqModel,
            "qwen/qwen3.8-27b",
            "openai/gpt-oss-120b",
          ])
        );
        let groqAttempt: ProviderAttemptResult | null = null;
        let lastErr: unknown;
        for (const candidateModel of groqCandidates) {
          try {
            groqAttempt = await streamOpenAiCompatible(
              wrappedOpts,
              {
                label: "Groq",
                baseUrl: opts.config.groqBaseUrl,
                apiKey: opts.config.groqApiKey,
                model: candidateModel,
              },
              firstTokenTimeoutMs,
              totalTimeoutMs
            );
            break;
          } catch (err) {
            lastErr = err;
            const status = (err as { status?: number })?.status;
            if (status === 404 && !emittedAnyFromThisProvider) {
              continue;
            }
            throw err;
          }
        }
        if (!groqAttempt) {
          throw lastErr || new Error("Groq unavailable");
        }
        attempt = groqAttempt;
      } else if (provider === "openai") {
        attempt = await streamOpenAiCompatible(
          wrappedOpts,
          {
            label: "OpenAI",
            baseUrl: opts.config.openaiBaseUrl,
            apiKey: opts.config.openaiApiKey,
            model: opts.config.openaiModel,
          },
          firstTokenTimeoutMs,
          totalTimeoutMs
        );
      } else {
        attempt = await streamAnthropic(
          wrappedOpts,
          firstTokenTimeoutMs,
          totalTimeoutMs
        );
      }

      if (attempt.text) {
        return {
          text: attempt.text,
          provider,
          latencyMs: Date.now() - startedAt,
          firstTokenMs: attempt.firstTokenMs,
          stateDelta: attempt.stateDelta,
          fellBackFrom,
        };
      }
      // 空输出则自动进入下一级容灾
      if (!emittedAnyFromThisProvider) {
        fellBackFrom.push(provider);
      }
    } catch {
      // 若尚未吐出任何语音 token，则无感降级下一备选模型；绝不向外抛出报错栈
      if (emittedAnyFromThisProvider) {
        // 已有部分语音播出时不重复覆盖整段发言，优雅结束当前轮
        return {
          text: "",
          provider,
          latencyMs: Date.now() - startedAt,
          firstTokenMs: Date.now() - startedAt,
          fellBackFrom,
        };
      }
      fellBackFrom.push(provider);
    }
  }

  const fallback = generateScriptedDramaticReply(
    opts.session,
    opts.lineId,
    opts.userPrompt
  );
  const firstStart = Date.now();
  await streamTextChunks(fallback, opts.onToken);
  return {
    text: fallback,
    provider: "scripted",
    latencyMs: Date.now() - startedAt,
    firstTokenMs: Math.max(1, Date.now() - firstStart),
    fellBackFrom,
  };
}
