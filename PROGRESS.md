# PROGRESS — Midnight Switchboard

## M1: Full-Stack Core & Local Companion Console (Completed)

### Delivered
- **Game Engine & 4-NPC Crisis State Machine (`server/game/npcs.ts`, `server/game/engine.ts`)**
  - 4 switchboard extensions: Dr. Marcus Vance (Line 1), Elena Rostova (Line 2), Kai Mercer (Line 3), O-0 Core (Line 4).
  - Real-time `trust` / `panic` / `suspicion` tracking, Dr. Vance rage threshold (`panic >= 80` → `interruptible: "dtmf"`, calmed via DTMF `#`).
  - Cross-line emergent memory (betraying Kai to Elena triggers Line 3 panic spike & `URGENT` flash; confronting Elena unlocks cover-up intel; earning Kai's trust `>= 60` unlocks `742#`).
  - DTMF hot-patching (`1`–`4`), voice switch intent parsing, and 4 endings (`742#`, `999#`, `000#`, and `00:00:00` meltdown).
- **Pluggable Streaming LLM Layer (`server/llm/provider.ts`)**
  - Google Gemini (`gemini-2.5-flash`) SSE streaming adapter as primary provider.
  - Pluggable OpenAI & Anthropic streaming adapters plus dramatic local scripted engine fallback for zero-key play and deterministic tests.
- **Twilio ConversationRelay, Voice Token & Outbound Callbacks (`server/twilio/`)**
  - `POST /twiml/voice` & `POST /twiml/outbound` with strict XML escaping.
  - `WS /ws/conversation-relay` handling `setup`, `prompt`, `dtmf`, `interrupt`, and `error` with streaming `{ type: "text", token, last, interruptible }` and `language` control frames, synced to `/ws/telemetry`.
  - `POST /api/voice-token` HS256 Twilio Voice Access Token signing with automatic local fallback.
  - `POST /api/outbound-call` with E.164 validation, sliding-window rate limiting, optional `OUTBOUND_ALLOWLIST`, and Twilio Calls REST API integration.
  - Atomic JSON `SessionStore` (`server/store/sessionStore.ts`) preserving cross-call memory and queued NPC callbacks.
- **Retro Station 9 Web Companion Console (`web/`)**
  - Industrial brushed-metal + CRT console UI (strictly in-universe copy, zero fourth-wall breaks).
  - Top Y2K countdown bar (`23:47:00`), core temperature gauge, and `Answer Call / End Call` handset toggle.
  - 4-line Patch Bay with live Trust/Panic meters, `URGENT` flashing alerts, and `VOICE LOCKED · PRESS #` indicator.
  - Live CRT transcript tape, 12-key tactile DTMF keypad + keyboard shortcuts, Web Speech API mic input, SpeechSynthesis 4-voice playback, and synthesized Web Audio DTMF/click/chime/ring effects.
  - Clue Dossier, Callback Dispatch drawer, and incoming priority callback ringing modal.

### M1.5 First-Time Player UX Overhaul (Completed)
- **Strict Per-Session Isolation**: Web console sessions are isolated per browser tab (`sessionStorage` + `POST /api/session { forceNew: true }` + `web:<sessionId>` caller scoping) so fresh visitors never inherit old logs, while live PSTN callers (`From` E.164 numbers) keep cross-call memory persistence.
- **3-Second Onboarding**: Added `IntroBriefingModal` (`MIDNIGHT SWITCHBOARD · DEC 31, 1999 · 23:47 · 13 MIN TO MELTDOWN`) with 2-sentence premise, 3-step guide, and glowing `ANSWER EMERGENCY CALL` CTA.
- **Plain-English Controls & Zero Jargon**: Replaced obscure telecom labels with intuitive actions (`Answer Call` / `End Call`, `Click to Speak`, `Interrupt Caller`, `Send`, `PHONE LINES (Press 1–4 to Switch)`, `Test Incoming Callback`, `Call My Phone`, plus visible top-bar `Sound On` & `New Shift`).
- **Guided Gameplay Flow**: Added live dynamic `Current Objective` banner (3-step progression), contextual `Quick Ask` interrogation chips, sequential DTMF `Dial 742# / 000# / 999#` shortcuts on Line 4, live voice waveform visualizer, caller stance tags, and `MissionOutcomeModal` with `Hear NPC Callback` and `Play Again`.

---

## M2: Live Twilio Voice SDK + Multi-Tier Free LLM Integration Base (Completed)

### Delivered
- **Zero-Plaintext macOS Keychain Runtime Bootstrap & Webhook Sync (`scripts/`, `server/config.ts`)**
  - Added `scripts/start-with-keychain.sh` (`npm run start:live` / `npm run dev:live`) to dynamically load Twilio and free-tier LLM credentials from macOS Keychain into process env at runtime (missing items silently skipped, `.env` and explicit shell env take precedence, zero secrets printed).
  - Added `scripts/sync-twilio-webhooks.mjs` (`npm run twilio:sync-webhooks`, supports `--dry-run`) to sync TwiML App `VoiceUrl` (and optional PSTN `TWILIO_PHONE_NUMBER` inbound `VoiceUrl`) when an explicit public HTTPS `PUBLIC_BASE_URL` is supplied.
  - Extended `server/config.ts` and `.env.example` with `GROQ_API_KEY`, `GROQ_BASE_URL`, `GROQ_MODEL`, `OPENAI_BASE_URL`, and `TWILIO_VALIDATE_SIGNATURE`.
  - Upgraded `GET /api/health` with sanitized `llmChain` and `twilioReady` capability reporting (`voiceSdkReady`, `voiceSdkLiveReady`, `pstnNumberReady`, `clientOutboundReady`, `publicTunnelReady`, `signatureValidationEnabled`, `conversationRelayPath`).
- **High-Speed Multi-Tier Failover LLM Engine (`server/llm/provider.ts`, `server/game/engine.ts`)**
  - Tuned Google Gemini (`gemini-2.5-flash` with `thinkingConfig: { thinkingBudget: 0 }`) for ultra-low TTFT, 1–3 punchy spoken sentences, zero Markdown/stage-direction artifacts, and zero-latency streaming separation of optional `[[STATE:{...}]]` structured deltas (`trustDelta`, `panicDelta`, `revealClue`, `switchLine`, `calmAccepted`).
  - Added Groq OpenAI-compatible fast failover (`qwen/qwen3.8-27b` default + automatic 404 model fallback if a retired model ID such as `llama-3.3-70b-versatile` is configured) when Gemini hits HTTP 429, error, or >4.5s first-token timeout, followed by the deterministic local scripted engine so play never stalls or throws stack traces.
  - Added `applyLlmStateDelta` in `server/game/engine.ts` enforcing narrative guardrails (e.g., Kai never reveals `742#` if betrayed).
- **Real `@twilio/voice-sdk` Browser Softphone & Dual-Mode Switchboard (`web/`, `server/twilio/`)**
  - Installed official `@twilio/voice-sdk` (`2.19.2`, code-split cleanly by Vite) and wired `useSwitchboard.ts` to initialize and register a real `Device` whenever `/api/voice-token` returns a live Twilio JWT with a public HTTPS tunnel (`device.connect`, `call.sendDigits`, `device.on("incoming")` callback pickup, and automatic token refresh), while preserving seamless local desk fallback on `http://localhost`.
  - Upgraded `server/twilio/voiceToken.ts` (`VoiceGrant` with `incoming.allow: true`, `outgoing.application_sid`, `operator-<sessionId>` identity, `liveVoiceReady` flag) and `server/twilio/outbound.ts` to support zero-roaming-fee browser softphone callbacks (`client:operator-<sessionId>`) even before a PSTN number is attached, alongside E.164 PSTN callbacks with allowlist and sliding-window rate limits.
  - Upgraded `web/src/audio/switchboardAudio.ts` 4-character browser voice selection to prioritize natural English voices, blacklist harsh/novelty voices, and assign distinct voices per line.
- **ConversationRelay 4-Voice Protocol & `X-Twilio-Signature` Security (`server/twilio/twiml.ts`, `conversationRelay.ts`, `signature.ts`)**
  - Added 4 distinct `<Language>` voice profiles (`en-US`, `en-AU`, `en-IN`, `en-GB`) supporting both `Google` and `ElevenLabs` TTS providers, paired with per-line `{ type: "language", ttsLanguage }` and per-token `lang` WebSocket frames for mid-call voice switching without disconnecting.
  - Added timing-safe HMAC-SHA1 `X-Twilio-Signature` verification (`server/twilio/signature.ts`), opt-in via `TWILIO_VALIDATE_SIGNATURE=true` for public webhooks.

### M2 Verification Evidence (All Exit Code `0`)
- **Typecheck, Unit/E2E Tests & Production Build**:
  - `npx tsc --noEmit` — passed (`0` errors).
  - `npm test` — 7 test files, 24 tests passed (`gameEngine`, `twiml`, `outboundAndToken`, `sessionIsolation`, `conversationRelay.e2e`, `llmFallback`, `twilioSecurityAndM2`).
  - `npm run build` — server `tsc` + Vite bundle built cleanly (`twilio` SDK code-split into dedicated chunk).
- **Live Free-Tier LLM Benchmarks (Keychain-loaded, zero plaintext logs)**:
  - **Gemini `gemini-2.5-flash`**: `firstTokenMs: 1753ms`, `latencyMs: 2551ms`, 0 Markdown symbols, natural spoken dialogue + structured `stateDelta` parsed cleanly.
  - **Gemini 429 -> Groq Failover**: Groq retired `llama-3.3-70b-versatile` (HTTP 404); auto-fallback & default `qwen/qwen3.8-27b` responded in `firstTokenMs: 1427ms`, `latencyMs: 2006ms` (direct single-turn 383ms), 0 Markdown symbols, seamless zero-error switchover.
- **Live Twilio REST API Read-Only Check (0 Cost)**:
  - `GET /2010-04-01/Accounts/{SID}.json` -> HTTP `200` (`status: active`, `type: Full`).
  - `GET /2010-04-01/Accounts/{SID}/Applications/{AppSid}.json` -> HTTP `200` (`friendly_name: "Midnight Switchboard"`).
  - HS256 `VoiceGrant` JWT header (`cty: twilio-fpa;v=1`), payload (`incoming.allow: true`, `outgoing.application_sid` matched), and HMAC-SHA256 signature verified.
  - `sync-twilio-webhooks.mjs --dry-run` verified read-only against live TwiML App.
- **Production Server + Muted Headless Browser Verification**:
  - Verified `GET /`, `GET /api/health` (zero leaked secrets), `POST /api/voice-token`, `POST /twiml/voice`, and full `WS /ws/conversation-relay` flow (`setup -> prompt [live Gemini] -> dtmf(2) [en-AU voice switch] -> interrupt -> dtmf(742#) -> disconnect -> persisted kai callback`).
  - Verified built UI in muted headless Chromium (`--mute-audio` + silenced `speechSynthesis`): intro modal rendered, `ANSWER EMERGENCY CALL` connected, Line 2 patched cleanly, 0 console/page errors, 0 fourth-wall banned terms (`AI`/`LLM`/`WebSocket`/`Mock`/`Simulator`).

### M2.1 UX Audit & Regression Hardening (Completed)
- **`[BUG-01 | P1]` Post-Ending Callback Interactivity & Fourth-Wall Cleanup (`server/game/engine.ts`, `server/llm/provider.ts`, `web/src/components/MissionOutcomeModal.tsx`, `web/src/components/SwitchboardDeck.tsx`)**
  - Enabled full free-form conversation (Gemini / Groq / scripted epilogue prompts & replies) and live line switching (`1–4` / voice switch) during post-ending follow-up callbacks while strictly locking `session.ending` against overwrite or duplicate modals.
  - Replaced `HEAR NPC CALLBACK` with `ANSWER FOLLOW-UP CALL` and audited UI/scripts to ensure zero fourth-wall terms (`NPC`, `AI`, `LLM`, `WebSocket`, `Mock`, `Simulator`, `Chatbot`).
- **`[BUG-02 | P1]` Single ConversationRelay Greeting & Unified 4-Voice `<Language>` Mapping (`server/game/npcs.ts`, `server/twilio/twiml.ts`, `server/twilio/conversationRelay.ts`)**
  - Unified `voiceId`, `ttsLanguage`, and `relayVoices.google` in `NPC_PROFILES` (`en-US-Journey-D` / `en-US`, `en-AU-Neural2-C` / `en-AU`, `en-IN-Neural2-B` / `en-IN`, `en-GB-Neural2-D` / `en-GB`) so TwiML top-level attributes, `<Language>` children, WS `setup` `{ type: "language" }`, and WS `text` `lang` frames match 100%.
  - Removed duplicate TwiML `welcomeGreeting` attribute (passing custom `openingLine` via XML-escaped `<Parameter>`) so both Twilio calls and local console stream strictly 1 greeting after `{ type: "language" }`.
- **`[BUG-03 | P1]` Zero Cross-Line Voice Bleed & Apple Eloquence Denylist (`server/twilio/conversationRelay.ts`, `web/src/hooks/useSwitchboard.ts`, `web/src/audio/switchboardAudio.ts`)**
  - Broadcast `state_sync` + `{ type: "language" }` before streaming speech on `setup`, `dtmf`, `switch_line`, and `prompt`, and attached explicit `lineId` on local console text frames (plus `lang` fallback) so every line switch uses the target character's voice from the first word.
  - Expanded `HARSH_VOICE_DENYLIST` with all Apple Eloquence voices (`eddy`, `flo`, `grandma`, `grandpa`, `reed`, `rocko`, `sandy`, `shelley`).
- **`[BUG-04 | P1]` Mobile `390×844` Modal Viewport Safety & Name Readability (`web/src/components/IntroBriefingModal.tsx`, `MissionOutcomeModal.tsx`, `IncomingCallModal.tsx`)**
  - Converted modal overlays to `items-start sm:items-center overflow-y-auto overscroll-contain p-3 sm:p-6` with `my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto`, eliminating top clipping (`top >= 0`) and keeping primary CTAs reachable.
  - Changed outcome character grid to `grid-cols-1 sm:grid-cols-2` so all 4 caller names render completely without truncation on `390px` screens.
- **`[BUG-05 | P1]` PatchBay Direct Switch & Monotonic Midnight Clock (`server/game/engine.ts`, `server/twilio/conversationRelay.ts`, `web/src/hooks/useSwitchboard.ts`, `web/src/App.tsx`)**
  - Added dedicated `{ type: "switch_line", lineId }` protocol + `handleDirectLineSwitch` so clicking left PatchBay cards always clears `dtmfBuffer` and switches lines immediately instead of swallowing digits.
  - Enforced monotonic countdown syncing (`Math.min(prev, session.remainingSeconds)`) within an active shift, resetting only on `New Shift` / fresh session.
- **`[BUG-06 | P1]` Spoiler Removal, Authorization Lock & Betrayal Branch Integrity (`IntroBriefingModal.tsx`, `SwitchboardDeck.tsx`, `server/game/engine.ts`, `server/llm/provider.ts`)**
  - Removed `742#` spoiler from `IntroBriefingModal` and O-0 empty-buffer/default prompts.
  - Added O-0 authorization lock rejecting unverified `742#` / `000#` / `999#` codes until their corresponding clue is uncovered via gameplay investigation.
  - Replaced covert Line 2 betrayal prompt with a safe confrontation chip plus an explicitly labeled `[Betray Kai]` warning chip, and added a dedicated `FALLOUT BRANCH` objective banner when `kaiBetrayed` is true.
- **`[BUG-07 | P2]` Instant Optimistic Echo, Live Subtitles, Line 4 Directives Row & Isolated History (`useSwitchboard.ts`, `SwitchboardDeck.tsx`, `server/llm/provider.ts`)**
  - Added instant optimistic operator transcript echo + pulsing responding indicator and real-time `transcript`/`token_chunk` telemetry consumption.
  - Separated Line 4 `READY DIRECTIVES` from `QUICK ASK` so `"Why did you lock down Station 9?"` is never sliced off.
  - Scoped `buildConversationHistory` strictly to `t.lineId === lineId` to prevent private cross-line leakage.
- **`[UX-01]` Standby Keypad, Queued Callback Notice, Client E.164 Validation & Post-Ending Alert Cleanup (`useSwitchboard.ts`, `DossierDrawer.tsx`, `PatchBay.tsx`, `server/game/engine.ts`)**
  - Standby keypad taps auto-answer (`1–4` patch directly to that line); in-call `Call My Phone` queues callback cleanly with explicit feedback; client-side E.164 validation prevents browser console HTTP 400 errors; triggering an ending clears all stale `RINGING` urgent alerts.

### M2.1 Regression Verification Evidence (All Exit Code `0`)
- `npx tsc --noEmit` — `0` errors.
- `npm test` — **8 test files, 29 tests passed** (covering `BUG-01` through `BUG-07` & `UX-01`).
- `npm run build` — server + Vite production bundle succeeded cleanly.
- Muted headless Chromium E2E (`--mute-audio` + silenced `speechSynthesis` spy, 36 assertions passed, 0 console/page errors): verified `390×844` mobile modal geometry (`top >= 0`, zero name truncation), 0-investigation `742#` lock, PatchBay buffer clear, monotonic clock, 4 distinct natural voices with zero Eloquence/cross-line bleed, post-ending follow-up conversation + line switch, E.164 inline validation, standby keypad pickup, and TwiML voice/language alignment.

### M2.2 Betrayal Guardrail & Mobile Layout Hardening (Completed)
- **`[BUG-06 | P1]` Tightened Line 2 Betrayal Detection (`server/game/engine.ts`)**
  - Extracted `detectKaiBetrayalToElena(rawPrompt)` removing bare `hiding` and bare `vent` matches so confronting Elena with `"Vance says Bay 2 is still occupied—are you hiding trapped crew and covering it up?"` (or `"What are you hiding?"` / `"Did you lock Kai out?"`) NEVER triggers `[MEMETIC BREACH]` or drops Kai's trust, while explicit betrayal / vent 3-C / Line 3 location leaks still trigger betrayal cleanly.
  - Added unit regression matrix + real-browser E2E assertions verifying safe confrontation keeps `kaiBetrayed === false`, `kai.trust >= 45`, and `[Betray Kai]` visible, and clicking `[Betray Kai]` transitions cleanly to `FALLOUT BRANCH`.
- **`[BUG-R2-01 | P2]` Eliminated Mobile `390×844` Outcome Modal Header Overlap (`web/src/components/MissionOutcomeModal.tsx`)**
  - Replaced absolute-positioned close `X` button with a flex header (`flex items-start justify-between gap-3`, title `min-w-0 flex-1`, close button `shrink-0`) guaranteeing zero bounding-box overlap between `STATION 9 INCIDENT REPORT` / headline and the close button at any viewport width.
- **Verification Evidence (All Exit Code `0`)**:
  - `npx tsc --noEmit` (`0` errors), `npm test` (**8 files, 29 tests passed**), `npm run build` (clean server + Vite bundle).
  - Muted headless Chromium E2E (**45/45 assertions passed**, 0 console/page errors), including Line 2 safe confrontation vs `[Betray Kai]` flow and `390×844` `getBoundingClientRect()` zero-overlap verification.

### M3: Neural Human Voice Upgrade + Public Cloud Hosting Readiness (Completed)
- **Web Console Neural Voice Proxy (`server/tts/deepgram.ts`, `server/app.ts`, `server/game/npcs.ts`)**
  - Added `POST /api/tts` proxying Deepgram Aura-2 neural speech (`audio/mpeg`) for all 4 callers (`aura-2-orpheus-en`, `aura-2-thalia-en`, `aura-2-apollo-en`, `aura-2-hyperion-en`) with automatic Aura-1 fallback (`aura-orpheus-en`, `aura-asteria-en`, `aura-arcas-en`, `aura-helios-en`) on HTTP 400/404.
  - Added 64-entry in-memory LRU cache (`NeuralTtsLruCache`) for zero-latency repeat greetings/lines, strict 600-character input cap, `X-Voice-Engine: neural` header, and sanitized `GET /api/health` fields (`neuralTtsReady`, `twilioTtsProvider`).
  - Upgraded `web/src/audio/switchboardAudio.ts` and `web/src/hooks/useSwitchboard.ts` to play streamed neural audio through an unlocked `AudioContext` (with `<audio>` fallback), abort in-flight `/api/tts` fetches and stop playback immediately on barge-in / line switch / mute / hang-up, and keep unconfigured local fallback voices strictly within natural ranges (`pitch: 0.95–1.04`, `rate: 0.98–1.06`, zero robotic pitch distortion).
- **Twilio ConversationRelay ElevenLabs Default (`server/config.ts`, `server/twilio/twiml.ts`, `server/twilio/conversationRelay.ts`, `.env.example`)**
  - Switched default `TWILIO_TTS_PROVIDER` to `ElevenLabs` (`flash_v2_5` voices per caller across top-level `<ConversationRelay>`, all 4 `<Language>` nodes, and WS `relayConfig`), preserving `Google` as an optional override and keeping single-greeting + zero-bleed guarantees intact.
- **Public Cloud Deployment & Reverse-Proxy Readiness (`render.yaml`, `Dockerfile`, `.dockerignore`, `server/app.ts`, `server/twilio/voiceToken.ts`, `scripts/start-with-keychain.sh`)**
  - Added `render.yaml` (Render Free Web Service blueprint with `/api/health`), multi-stage Node 22 Alpine `Dockerfile` + `.dockerignore`, and Express `app.set("trust proxy", 1)`.
  - Added `resolveEffectiveBaseUrl` so `/twiml/voice`, `/twiml/outbound`, `/api/voice-token`, `/api/outbound-call`, and `/api/health` auto-detect public `https://` and `wss://` URLs from `Host` + `x-forwarded-proto: https` behind Render/proxies while prioritizing explicit `PUBLIC_BASE_URL` when set.
  - Extended `scripts/start-with-keychain.sh` to load `DEEPGRAM_API_KEY` via configurable macOS Keychain namespace (`KEYCHAIN_PREFIX` / `KEYCHAIN_DEEPGRAM_SERVICE` / `KEYCHAIN_DEEPGRAM_ACCOUNT`) without ever printing plaintext secrets.
- **M3 Verification Evidence (All Exit Code `0`)**:
  - `npx tsc --noEmit` — `0` errors.
  - `npm test` — **9 test files, 36 tests passed** (updated `twiml.test.ts`; added `tests/deepgramTts.test.ts` covering Aura-2 proxy, Aura-1 fallback, LRU cache, length guard, no-key degradation, Render reverse-proxy URL derivation, and Keychain `--check`).
  - `npm run build` — clean server `tsc` + Vite production bundle.
  - **Live Deepgram Aura-2 `/api/tts` Verification (Keychain-loaded, zero plaintext logs)**:
    - `/api/health`: HTTP `200`, `neuralTtsReady: true`, `twilioTtsProvider: "ElevenLabs"`.
    - Line 1 (`aura-2-orpheus-en`, Dr. Marcus Vance): HTTP `200` `audio/mpeg`, `30,528` bytes (`2359ms` miss; `3ms` LRU cache hit).
    - Line 2 (`aura-2-thalia-en`, Elena Rostova): HTTP `200` `audio/mpeg`, `25,776` bytes (`2213ms` miss).
    - Line 3 (`aura-2-apollo-en`, Kai Mercer): HTTP `200` `audio/mpeg`, `25,344` bytes (`1806ms` miss; `393ms` warm direct).
    - Line 4 (`aura-2-hyperion-en`, O-0): HTTP `200` `audio/mpeg`, `41,904` bytes (`2872ms` miss; `477ms` warm direct).
  - Muted headless Chromium E2E (`--mute-audio` + silenced `speechSynthesis`, 18/18 assertions passed, 0 console/page errors, 0 fourth-wall violations): verified desktop (`1440×900`) fallback & neural TTS barge-in/mute flows and mobile (`390×844`) modal geometry & zero-overlap layout.

### M4: Launch Polish & Devpost Submission Pack (Completed)
- **Non-Blocking Startup TTS Greeting Warmup (`UX-M3-02`: `server/tts/deepgram.ts`, `server/app.ts`, `server/config.ts`, `.env.example`)**
  - Added fault-tolerant async `warmupOpeningGreetings` pre-warming all 4 opening greetings into the in-memory `NeuralTtsLruCache` on startup whenever `DEEPGRAM_API_KEY` is configured (auto-disabled in `NODE_ENV=test` / `VITEST` or `TTS_WARMUP=false`), without blocking HTTP binding or `/api/health`.
  - Exposed read-only warmup status fields (`ttsWarmupReady`, `ttsWarmupCached`, `ttsWarmupTotal`, `ttsWarmupInProgress`) on `GET /api/health` and clean `AbortController` cancellation on server close.
- **Line 1 Enraged Onset Prosody Fix (`UX-M3-01`: `server/game/engine.ts`)**
  - Adjusted Dr. Vance's voice-locked interruption opening from bare ALL-CAPS `"NO! STOP TALKING OVER ME!"` to `"No, wait—stop talking over me!"` so `aura-2-orpheus-en` articulates the onset crisply without losing emotional urgency.
- **Repository Audit, Polished `README.md` & Submission Assets (`README.md`, `docs/DEVPOST_SUBMISSION.md`, `docs/architecture.svg`, `docs/DEMO_SCRIPT.md`)**
  - Audited full repo: standard MIT `LICENSE` verified, zero plaintext secrets/tokens, unified `hi@breakneo.cv` contact email, and zero fourth-wall regressions in `web/`.
  - Upgraded `README.md` with 10-second judge quick-try entries (`+1 (229) 321-5933` + `https://midnight-46-250-171-153.sslip.io`), 3-step experience tour, Mermaid system diagram, and 5-criterion judging rubric alignment.
  - Authored `docs/DEVPOST_SUBMISSION.md`, dark CRT `docs/architecture.svg`, reproducible `scripts/build-demo-video.mjs`, and timed `docs/DEMO_SCRIPT.md`.

### M4.1 Pre-Submission Resilience & Quality Polish (Completed)
- **Zero-Deadlock Desk-Monitor Fallback (`web/src/hooks/twilioCallLifecycle.ts`, `web/src/hooks/useSwitchboard.ts`, `web/src/components/SwitchboardDeck.tsx`)**
  - Added pre-accept voice call lifecycle tracking so denied/unavailable microphone errors (`PermissionDeniedError` / `31401`) or pre-accept disconnects seamlessly degrade into the local desk-monitor WebSocket + pre-warmed neural TTS path within `<1s`, displaying an in-universe status notice (`"Acoustic headset offline — routed via desk monitor."`) with zero fourth-wall breaks and zero duplicate teardown.
- **Planar Architecture Diagram (`docs/architecture.svg`)**
  - Rebuilt `docs/architecture.svg` on a `1640×940` grid with dedicated routing corridors and a zero-crossing outer callback return bus; verified zero text overflow or arrow collision via `xmllint` and high-DPI Chromium rendering.
- **Station Settings Phone Formatting (`web/src/utils/phoneFormat.ts`, `web/src/components/DossierDrawer.tsx`)**
  - Unified Direct Dial Number display to `+1 (229) 321-5933` with a clickable RFC 3966 `tel:+12293215933` link.
- **Public Repository Hygiene & Demo Video Pipeline (`scripts/start-with-keychain.sh`, `scripts/build-demo-video.mjs`, `docs/DEMO_SCRIPT.md`)**
  - Removed all machine-specific paths and internal service identifiers in favor of standard relative paths and environment variables.
  - Unified single-source-of-truth narrator audio/captions, preserved full Bay 2 confession and Kai callback lines without mid-sentence clipping, eliminated post-`loudnorm` clipping gain, added active visual spotlighting across the 3 architecture slides, and moved thumbnail tech chips clear of the YouTube bottom-right duration badge.

### M4.2 Final Demo Audio/Visual Polish & Doc Alignment (Completed)
- **Zero-Truncation Hot-Patch Voice Guard (`scripts/build-demo-video.mjs`)**
  - Replaced loose `maxSec` silence trimming with strict `[minSec, maxSec]` sentence-boundary clamping so Cue 3 (Elena: `8.34s`, full `"—do not listen to him."`) and Cue 4 (Kai: `9.69s`, full `"and Vance is lying about Bay Two."`) complete every word cleanly with zero early cut.
  - Added programmatic Anti-Truncation, Anti-Overlap, `< 180s` Duration, and Loudness (`<= -1.0 dB/dBFS`) assertions across all 19 speech tracks (`0ms` truncation, `minGap = 120ms`, `176.73s` / `2:57`, `-16.8 LUFS`, `True Peak -1.4 dBFS`, `max_volume -1.4 dB`).
- **Natural `N11` Narration & `arch-03` Badge Clearance (`scripts/build-demo-video.mjs`)**
  - Replaced `E.164-guarded` in `N11` single-source narration/caption copy with `"guarded outbound calls to your direct U.S. number"` (1:1 spoken-to-caption parity, zero TTS mispronunciation).
  - Shifted `arch-03` focus badge (`badgeX: 1266, badgeW: 326`) cleanly right of `"On Hangup / Ending"` for zero overlap across all 3 architecture slides.
- **Documentation Sync (`README.md`, `docs/DEVPOST_SUBMISSION.md`, `docs/DEMO_SCRIPT.md`)**
  - Synced automated test counts (`47` tests across 10 files) and final demo video duration (`2:57` / `176.73s`) + beat timestamps and mastering specs across all submission docs.
