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
  - Top Y2K countdown bar (`23:47:00`), core temperature gauge, and `PICK UP / HANG UP` handset toggle.
  - 4-line Patch Bay with live Trust/Panic meters, `URGENT` flashing alerts, and `VOICE LOCKED · PRESS #` indicator.
  - Live CRT transcript tape, 12-key tactile DTMF keypad + keyboard shortcuts, Web Speech API mic input, SpeechSynthesis 4-voice playback, and synthesized Web Audio DTMF/click/chime/ring effects.
  - Clue Dossier, Callback Dispatch drawer, and incoming priority callback ringing modal.

### M1.5 First-Time Player UX Overhaul (Completed)
- **Strict Per-Session Isolation**: Web console sessions are isolated per browser tab (`sessionStorage` + `POST /api/session { forceNew: true }` + `web:<sessionId>` caller scoping) so fresh visitors never inherit old logs, while live PSTN callers (`From` E.164 numbers) keep cross-call memory persistence.
- **3-Second Onboarding**: Added `IntroBriefingModal` (`MIDNIGHT SWITCHBOARD · DEC 31, 1999 · 23:47 · 13 MIN TO MELTDOWN`) with 2-sentence premise, 3-step guide, and glowing `ANSWER EMERGENCY CALL` CTA.
- **Plain-English Controls & Zero Jargon**: Replaced obscure telecom labels with intuitive actions (`Answer Call` / `End Call`, `Click to Speak`, `Interrupt Caller`, `Send`, `PHONE LINES (Press 1–4 to Switch)`, `Test Incoming Callback`, `Call My Phone`, plus visible top-bar `Sound On` & `New Shift`).
- **Guided Gameplay Flow**: Added live dynamic `Current Objective` banner (3-step progression), contextual `Quick Ask` interrogation chips, sequential DTMF `Dial 742# / 000# / 999#` shortcuts on Line 4, live voice waveform visualizer, caller stance tags, and `MissionOutcomeModal` with `Hear NPC Callback` and `Play Again`.

### Self-Test Commands
- `npm test` — Vitest unit & ConversationRelay end-to-end suite.
- `npm run build` — Server `tsc` build + Vite production bundle.
- Production smoke test — Launch `dist/server/server/index.js`, verify `GET /`, `GET /api/health`, `POST /twiml/voice`, and live WebSocket `setup -> prompt -> dtmf(2) -> interrupt -> dtmf(742#) -> disconnect -> persisted callback`.

---

## M2: Live Twilio Validation & Submission Package (Pending)
- [ ] Apply Twilio `$25` Hackathon Promo Code and populate `.env` (`TWILIO_*`, `GEMINI_API_KEY`, `PUBLIC_BASE_URL`).
- [ ] Run live PSTN phone call + real outbound callback test over HTTPS tunnel (`ngrok` / deployed URL).
- [ ] Tune Twilio ConversationRelay TTS voice profiles on live calls and record 3-minute English Demo video for Devpost submission.
