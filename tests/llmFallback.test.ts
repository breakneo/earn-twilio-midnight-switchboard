import { describe, expect, it } from "vitest";
import { loadConfig, resolveLlmChain } from "../server/config.js";
import { applyLlmStateDelta, createNewSession } from "../server/game/engine.js";
import {
  parseLlmStateDelta,
  sanitizeSpokenText,
  SpokenStreamFilter,
  streamNpcReply,
} from "../server/llm/provider.js";

function makeSseResponse(lines: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(`${line}\n`));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "Content-Type": "text/event-stream" },
  });
}

describe("Multi-Tier LLM Engine (Gemini -> Groq -> Scripted) & Structured Deltas", () => {
  it("resolves fallback chain cleanly based on configured keys", () => {
    const both = loadConfig({
      LLM_PROVIDER: "gemini",
      GEMINI_API_KEY: "gem-test",
      GROQ_API_KEY: "gsk-test",
    });
    expect(resolveLlmChain(both)).toEqual(["gemini", "groq", "scripted"]);

    const groqOnly = loadConfig({
      LLM_PROVIDER: "gemini",
      GEMINI_API_KEY: "",
      GROQ_API_KEY: "gsk-test",
    });
    expect(resolveLlmChain(groqOnly)).toEqual(["groq", "scripted"]);

    const scriptedForced = loadConfig({
      LLM_PROVIDER: "scripted",
      GEMINI_API_KEY: "gem-test",
      GROQ_API_KEY: "gsk-test",
    });
    expect(resolveLlmChain(scriptedForced)).toEqual(["scripted"]);
  });

  it("strips markdown/stage directions and never leaks [[STATE:...]] JSON to TTS tokens", () => {
    const emitted: string[] = [];
    const filter = new SpokenStreamFilter((t) => emitted.push(t));

    const chunks = [
      "**Listen**, Operator! ",
      "(panting heavily) Bay Two ",
      "is still sealed! [[ST",
      'ATE:{"trustDelta":10,"panicDelta":-8,"revealClue":"bay2_trapped","calmAccepted":true}]]',
    ];
    for (const c of chunks) {
      filter.push(c);
    }
    const { text, stateDelta } = filter.finish();

    const joined = emitted.join("");
    expect(joined).not.toContain("[[STATE");
    expect(joined).not.toContain("trustDelta");
    expect(joined).not.toContain("**");
    expect(text).toBe("Listen, Operator! Bay Two is still sealed!");
    expect(stateDelta).toEqual({
      trustDelta: 10,
      panicDelta: -8,
      revealClue: "bay2_trapped",
      calmAccepted: true,
    });

    expect(
      sanitizeSpokenText(`*slams console* "Vent **now**!" [static] (shouting)`)
    ).toBe("Vent now!");
    expect(parseLlmStateDelta(`{"trustDelta":999,"panicDelta":-999,"switchLine":3}`)).toEqual({
      trustDelta: 20,
      panicDelta: -20,
      switchLine: 3,
    });
  });

  it("fails over seamlessly from Gemini 429 to Groq llama-3.3-70b-versatile", async () => {
    const cfg = loadConfig({
      LLM_PROVIDER: "gemini",
      GEMINI_API_KEY: "gem_fake_key",
      GEMINI_MODEL: "gemini-2.5-flash",
      GROQ_API_KEY: "gsk_fake_key",
      GROQ_BASE_URL: "https://api.groq.com/openai/v1",
      GROQ_MODEL: "llama-3.3-70b-versatile",
    });
    const session = createNewSession("llm_failover_429");
    const calledUrls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response("Rate limit exceeded", { status: 429 });
      }
      if (url.includes("api.groq.com")) {
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Hold the line, Operator! "}}]}',
          'data: {"choices":[{"delta":{"content":"Two techs are trapped in Bay Two."}}]}',
          'data: {"choices":[{"delta":{"content":" [[STATE:{\\"trustDelta\\":6,\\"revealClue\\":\\"bay2_trapped\\"}]]"}}]}',
          "data: [DONE]",
        ]);
      }
      throw new Error("Unexpected fetch");
    };

    const tokens: string[] = [];
    const result = await streamNpcReply({
      config: cfg,
      session,
      lineId: 1,
      userPrompt: "Vance, who is trapped in Bay 2?",
      onToken: (t) => tokens.push(t),
      fetchImpl: mockFetch,
    });

    expect(result.provider).toBe("groq");
    expect(result.fellBackFrom).toEqual(["gemini"]);
    expect(result.text).toBe("Hold the line, Operator! Two techs are trapped in Bay Two.");
    expect(tokens.join("")).not.toContain("[[STATE");
    expect(result.stateDelta).toEqual({ trustDelta: 6, revealClue: "bay2_trapped" });
    expect(calledUrls).toHaveLength(2);
  });

  it("fails over to Groq on Gemini first-token timeout (>4.5s) and to scripted if Groq also fails", async () => {
    const cfg = loadConfig({
      LLM_PROVIDER: "gemini",
      GEMINI_API_KEY: "gem_fake_key",
      GROQ_API_KEY: "gsk_fake_key",
    });
    const session = createNewSession("llm_timeout_test");

    const slowAndFailingFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        });
      }
      return new Response("Groq unavailable", { status: 503 });
    };

    const tokens: string[] = [];
    const result = await streamNpcReply({
      config: cfg,
      session,
      lineId: 1,
      userPrompt: "Tell me what is happening",
      onToken: (t) => tokens.push(t),
      fetchImpl: slowAndFailingFetch,
      firstTokenTimeoutMs: 60,
      totalTimeoutMs: 120,
    });

    expect(result.provider).toBe("scripted");
    expect(result.fellBackFrom).toEqual(["gemini", "groq"]);
    expect(result.text.length).toBeGreaterThan(20);
    expect(tokens.join("")).toBe(result.text);
  });

  it("enforces narrative guardrails when applying LLM structured deltas", () => {
    const session = createNewSession("delta_guardrail");
    session.kaiBetrayed = true;
    session.npcs[3].trust = 80;

    // Even if LLM suggests revealing 742#, Kai must NOT unlock it when betrayed
    applyLlmStateDelta(session, 3, { revealClue: "valve_code_742", trustDelta: 5 });
    expect(session.valveCodeRevealed).toBe(false);
    expect(session.clues.find((c) => c.id === "valve_code_742")?.unlocked).toBe(false);

    // Vance calmAccepted reduces panic and unlocks Bay 2 clue when requested
    session.npcs[1].panic = 84;
    session.npcs[1].interruptible = "dtmf";
    applyLlmStateDelta(session, 1, {
      calmAccepted: true,
      panicDelta: -25,
      revealClue: "bay2_trapped",
    });
    expect(session.vanceBay2Admitted).toBe(true);
    expect(session.clues.find((c) => c.id === "bay2_trapped")?.unlocked).toBe(true);
  });
});
