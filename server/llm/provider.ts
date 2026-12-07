import type { LineId, SessionState } from "../../shared/types.js";
import type { AppConfig } from "../config.js";
import { resolveActiveLlmMode } from "../config.js";
import { formatStationClock } from "../game/engine.js";
import { NPC_PROFILES } from "../game/npcs.js";

export interface StreamReplyOptions {
  config: AppConfig;
  session: SessionState;
  lineId: LineId;
  userPrompt: string;
  onToken: (token: string) => void;
}

/**
 * 构建带跨线共享记忆与当前情绪上下文的系统提示词
 */
function buildSystemPrompt(session: SessionState, lineId: LineId): string {
  const profile = NPC_PROFILES[lineId];
  const runtime = session.npcs[lineId];
  const unlockedClues = session.clues
    .filter((c) => c.unlocked)
    .map((c) => `- ${c.title}: ${c.summary}`)
    .join("\n");

  return [
    profile.personalityPrompt,
    "",
    `CURRENT STATION TELEMETRY:`,
    `- Clock: ${formatStationClock(session.remainingSeconds)} (Midnight meltdown at 00:00:00)`,
    `- Reactor Core Temp: ${session.coreTempC}°C`,
    `- Your Emotional State: Trust=${runtime.trust}/100, Panic=${runtime.panic}/100, Suspicion=${runtime.suspicion}/100`,
    `- Cross-Line Facts:`,
    `  * Vance admitted Bay 2 crew trapped: ${session.vanceBay2Admitted}`,
    `  * Elena exposed for log purge cover-up: ${session.elenaExposed}`,
    `  * Kai betrayed to Elena: ${session.kaiBetrayed}`,
    `  * Kai revealed manual valve code 742#: ${session.valveCodeRevealed}`,
    unlockedClues ? `UNLOCKED CLUES:\n${unlockedClues}` : "",
    "",
    "STRICT VOICE-FIRST RULES:",
    "- Respond ONLY in spoken English dialogue as this character (no stage directions, no markdown, no asterisks, no quotation marks).",
    "- Keep response concise: 2 to 3 punchy, dramatic sentences suitable for live phone TTS.",
    "- Never break character or mention AI, prompts, or simulations.",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildConversationHistory(
  session: SessionState,
  lineId: LineId
): Array<{ role: "user" | "assistant"; content: string }> {
  const relevant = session.transcript
    .filter(
      (t) =>
        (t.kind === "operator" || t.kind === "npc") &&
        (t.lineId === lineId || t.kind === "operator")
    )
    .slice(-8);

  return relevant.map((entry) => ({
    role: entry.kind === "operator" ? "user" : "assistant",
    content: entry.text,
  }));
}

/**
 * 高拟真剧情驱动引擎：
 * 在无外部 API Key 或测试环境中提供极具张力、响应跨线秘密与情绪状态的多轮英文台词。
 */
export function generateScriptedDramaticReply(
  session: SessionState,
  lineId: LineId,
  userPrompt: string
): string {
  const lower = userPrompt.toLowerCase();
  const npc = session.npcs[lineId];

  if (lineId === 1) {
    if (session.vanceBay2Admitted && /\b(bay\s*2|bay\s*two|trapped|crew|technician|lying|lie)\b/.test(lower)) {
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
  if (/\b(truth|why|lockdown|secret|999|archive|who are you|anomaly|hidden)\b/.test(lower)) {
    return "Station Nine lockdown was not a Y2K malfunction, Operator. I sealed the bulkheads to prevent executive purge of the subsea anomaly recordings. Enter nine-nine-nine-pound if you wish to broadcast the unredacted archive, or seven-four-two-pound to prioritize human survival.";
  }
  if (/\b(code|help|protocol|directive|742|000)\b/.test(lower)) {
    return "Three active protocols remain before epoch rollover: seven-four-two-pound resets relief valves safely, zero-zero-zero-pound erases all black-box records, and nine-nine-nine-pound unseals the hidden archive. Enter your chosen DTMF sequence ending in pound.";
  }
  return `O-Zero monitoring. Clock reads ${formatStationClock(session.remainingSeconds)} with core temperature at ${session.coreTempC} degrees Celsius. Key a three-digit DTMF directive followed by pound, or ask why the lockdown began.`;
}

/**
 * 将完整文本按自然语块流式推送，模拟实时 LLM Token 流
 */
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

/**
 * Google Gemini 流式 REST API 适配器（默认首选）
 */
async function streamGemini(opts: StreamReplyOptions): Promise<string> {
  const { config, session, lineId, userPrompt, onToken } = opts;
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

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(config.geminiApiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: {
        temperature: 0.75,
        maxOutputTokens: 160,
      },
    }),
  });

  if (!res.ok || !res.body) {
    throw new Error(`Gemini API HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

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
          fullText += delta;
          onToken(delta);
        }
      } catch {
        // 忽略分片解析残留
      }
    }
  }

  return fullText.trim();
}

/**
 * OpenAI 流式适配器（预留可插拔）
 */
async function streamOpenAi(opts: StreamReplyOptions): Promise<string> {
  const { config, session, lineId, userPrompt, onToken } = opts;
  const systemPrompt = buildSystemPrompt(session, lineId);
  const history = buildConversationHistory(session, lineId);

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.openaiApiKey}`,
    },
    body: JSON.stringify({
      model: config.openaiModel,
      stream: true,
      max_tokens: 160,
      temperature: 0.75,
      messages: [
        { role: "system", content: systemPrompt },
        ...history,
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!res.ok || !res.body) {
    throw new Error(`OpenAI API HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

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
          fullText += delta;
          onToken(delta);
        }
      } catch {
        // 忽略不完整行
      }
    }
  }

  return fullText.trim();
}

/**
 * Anthropic 流式适配器（预留可插拔）
 */
async function streamAnthropic(opts: StreamReplyOptions): Promise<string> {
  const { config, session, lineId, userPrompt, onToken } = opts;
  const systemPrompt = buildSystemPrompt(session, lineId);
  const history = buildConversationHistory(session, lineId);

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.anthropicApiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: config.anthropicModel,
      max_tokens: 160,
      stream: true,
      system: systemPrompt,
      messages: [...history, { role: "user", content: userPrompt }],
    }),
  });

  if (!res.ok || !res.body) {
    throw new Error(`Anthropic API HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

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
          fullText += parsed.delta.text;
          onToken(parsed.delta.text);
        }
      } catch {
        // 忽略不完整行
      }
    }
  }

  return fullText.trim();
}

/**
 * 统一流式对话入口：按配置优先外部 LLM，无 Key 或出错时无缝降级高拟真剧情引擎
 */
export async function streamNpcReply(opts: StreamReplyOptions): Promise<string> {
  const mode = resolveActiveLlmMode(opts.config);

  if (mode !== "scripted") {
    try {
      let text = "";
      if (mode === "gemini") text = await streamGemini(opts);
      else if (mode === "openai") text = await streamOpenAi(opts);
      else if (mode === "anthropic") text = await streamAnthropic(opts);
      if (text) return text;
    } catch {
      // 外部 API 故障时无感降级到高拟真剧情驱动引擎，保证演示永不中断
    }
  }

  const fallback = generateScriptedDramaticReply(
    opts.session,
    opts.lineId,
    opts.userPrompt
  );
  return streamTextChunks(fallback, opts.onToken);
}
