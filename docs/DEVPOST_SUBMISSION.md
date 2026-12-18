# Midnight Switchboard — Devpost Submission Pack

> Ready-to-paste English submission package for the **Twilio Voice AI Hackathon ($30,000)**.

---

## Core Devpost Metadata

- **Project Name:** `Midnight Switchboard`
- **Tagline (53 / 60 chars):** `Four Callers. One Live Phone Call. 13 Minutes to Y2K.`
- **Track:** `Track 2: The Voice-First NPC`
- **Live Twilio Phone Number:** `+1 (229) 321-5933`
- **Live Web Companion Console:** [`https://midnight-46-250-171-153.sslip.io`](https://midnight-46-250-171-153.sslip.io)
- **GitHub Repository:** `https://github.com/breakneo/earn-twilio-midnight-switchboard`
- **License:** `MIT`
- **Contact:** `hi@breakneo.cv`
- **Architecture Visual:** [`docs/architecture.svg`](architecture.svg)

---

## Judge Testing Guide (90-Second Speedrun)

Judges can experience **Midnight Switchboard** in two zero-setup ways—no account creation, no app install, and no API keys required:

### Option A — Call the Live Twilio Hotline (Recommended · 10 Seconds)
1. **Dial `+1 (229) 321-5933`** from any phone.
2. **Hear Line 1 (Dr. Marcus Vance)** in an ElevenLabs `flash_v2_5` neural voice demanding you vent Reactor Deck B immediately. Try interrupting him mid-sentence—ConversationRelay handles live barge-in automatically.
3. **Hot-Patch Lines with DTMF (`1`–`4`)**: Press `2` (Elena Rostova, Corporate PR), `3` (Kai Mercer, hiding in Vent 3-C), and `4` (O-0 Legacy Mainframe). Watch how all four accents, voices, and personas swap in milliseconds **without ever dropping the call**.
4. **Test Dynamic Voice-Lock (`#`)**: Press `1` to return to Vance and provoke him (e.g., *"Elena says you're unstable, shut up"*). Above `80%` panic, he locks out voice interruptions (`interruptible: "dtmf"`) and shouts over you—press **`#`** to send the switchboard calm chime and force his Bay 2 confession.
5. **Trigger an Ending + Autonomous Callback**: Press `3`, tell Kai *"I trust you, I'm not working for Elena, give me the valve code"* to unlock **`742#`**, then dial **`742#`** to rescue Bay 2 (or explore `999#` / `000#`). **Hang up**—within seconds, the caller you rescued, betrayed, or exposed initiates a real **Twilio Outbound Callback** back to your phone.

### Option B — Retro 1999 Web Companion Console
1. Open **[`https://midnight-46-250-171-153.sslip.io`](https://midnight-46-250-171-153.sslip.io)** in any desktop or mobile browser.
2. Click **`ANSWER EMERGENCY CALL`** (all four opening greetings are pre-warmed into the server's Deepgram Aura-2 LRU cache at startup for instant playback; when Twilio public webhooks are active, the console automatically upgrades to a live `@twilio/voice-sdk` WebRTC softphone).
3. Use the 4-line Patch Bay, 12-key DTMF keypad (or keyboard `1`–`4`, `#`), live microphone, or contextual quick-ask prompts to play through all four endings and answer the incoming follow-up callback modal.

---

## Devpost Story

### Inspiration
Most voice AI demos treat a phone call like a single-threaded customer support chatbot: one polite voice, one turn at a time, and the moment you hang up, the world ceases to exist. We asked a different question: **what if the telephone itself—its keypad tones, line holds, voice barge-ins, and unexpected incoming rings—were the entire game controller?**

Inspired by classic 1990s crisis thrillers, *Papers, Please*, and live radio dramas, we imagined **Station 9**: an Arctic subsea relay thirteen minutes before the Y2K rollover (`December 31, 1999 · 23:47:00`). Four desperate callers are trapped on separate switchboard trunks, lying about each other in real time. You never leave the phone. Every decision happens through what you say, who you interrupt, which DTMF tone you press, and who dares to call you back when you slam the receiver down.

### What it does
**Midnight Switchboard** is a real-time, multi-character voice-first thriller powered by **Twilio ConversationRelay**:

- **Zero-Drop Multi-NPC Voice Hot-Patching**: On a single unbroken PSTN or `@twilio/voice-sdk` call, pressing DTMF `1`–`4` (or saying *"switch to line 3"*) instantly swaps the active caller's persona, isolated trunk memory, and Twilio ConversationRelay `<Language>` voice profile across four distinct ElevenLabs `flash_v2_5` neural voices (`en-US`, `en-AU`, `en-IN`, `en-GB`).
- **Dynamic Interruption Mechanics (`interruptible: "any" ↔ "dtmf"`)**: Interruptibility isn't static—it's a gameplay mechanic. When Chief Engineer Dr. Marcus Vance spikes past `80%` panic, he switches to `interruptible: "dtmf"` and shouts straight over your voice until you transmit the switchboard calm tone (`#`) via keypad or cross-check evidence on another line.
- **Cross-Line Emergent Memory**: Secrets travel across trunks. Leak intern Kai Mercer's hiding spot in Vent 3-C to Corporate Crisis Director Elena Rostova on Line 2, and Line 3 immediately flashes `URGENT` as security seals his duct—transforming his dialogue and locking out his rescue code.
- **Four Branching Endings**: Uncover verified directives through interrogation to unlock and dial **`742#`** (Manual Valve Reset — Rescue Bay 2), **`999#`** (Epoch Broadcast — Unseal O-0's Black-Box Archive), **`000#`** (Corporate Cover-Up), or let the countdown hit **`00:00:00`** (Midnight Meltdown).
- **Autonomous Outbound Callbacks After Hangup**: Disconnecting does not reset the story. The server persists your session state, chooses the most dramatically aggrieved or grateful caller, and places a real **Twilio Calls REST API** outbound callback—either to your PSTN phone (guarded by E.164 validation, allowlist, and sliding-window rate limits) or directly to your browser softphone (`client:operator-<sessionId>`)—with full post-ending interactive conversation.
- **Retro 1999 CRT Companion Console**: A zero-fourth-wall brushed-steel switchboard UI streaming live telemetry over WebSockets, paired with a pre-warmed **Deepgram Aura-2** neural TTS proxy (`POST /api/tts` with 64-entry LRU cache and instant barge-in cancellation) so judges can test via phone or browser with zero cold-start lag.

### How we built it
- **Telephony & Voice Pipeline**: Express + TypeScript backend serving XML-escaped `<Connect><ConversationRelay>` TwiML (`POST /twiml/voice` & `POST /twiml/outbound`) with four `<Language>` nodes (`ElevenLabs` `flash_v2_5` default + `Deepgram` `nova-3-general` STT), protected by timing-safe HMAC-SHA1 `X-Twilio-Signature` middleware.
- **WebSocket State Orchestrator (`WS /ws/conversation-relay`)**: Handles `setup`, `prompt`, `dtmf`, `switch_line`, `interrupt`, and `error` frames. Before streaming every turn, the server emits `{ type: "language", ttsLanguage }` and syncs telemetry so voice switches happen cleanly from the first word with zero cross-line bleed and strictly one opening greeting.
- **3-Tier Low-Latency Streaming LLM Failover**: Streams responses from **Google Gemini 2.5 Flash** (`thinkingConfig: { thinkingBudget: 0 }` for sub-2s TTFT), automatically failing over on HTTP 429 or `>4.5s` first-token timeout to **Groq (`qwen/qwen3.8-27b`)**, and finally to a deterministic dramatic local engine. A custom `SpokenStreamFilter` strips Markdown/stage directions in real time while capturing optional trailing `[[STATE:{...}]]` JSON deltas (`trustDelta`, `panicDelta`, `revealClue`, `switchLine`, `calmAccepted`).
- **Pre-Warmed Web Neural TTS & Browser Softphone**: A backend Deepgram Aura-2 proxy (`aura-2-orpheus-en`, `aura-2-thalia-en`, `aura-2-apollo-en`, `aura-2-hyperion-en` with automatic Aura-1 fallback) asynchronously pre-warms all four opening lines into an in-memory LRU cache on startup without blocking HTTP binding. On public HTTPS hosts, the React + Vite + Tailwind frontend automatically registers an official `@twilio/voice-sdk` `Device` via HS256 JWT tokens (`POST /api/voice-token`).

### Challenges we ran into
- **Preventing Cross-Line Voice Bleed & Double Greetings**: Early ConversationRelay prototypes suffered from TwiML `welcomeGreeting` racing against WebSocket `setup` greetings and occasional voice lag during rapid `1`–`4` DTMF switches. We unified all four voice profiles into a single source of truth, removed duplicate TwiML greetings in favor of `<Parameter name="openingLine">`, and enforced strict `{ type: "language" }` + state sync sequencing before every token stream.
- **Keeping LLM Latency Phone-Natural Without Breaking Character**: Telephony exposes every second of dead air and every stray asterisk or stage direction. Tuning Gemini 2.5 Flash with `thinkingBudget: 0`, writing a zero-latency lookahead `SpokenStreamFilter`, and adding automatic 4.5s first-token failover to Groq kept calls snappy and strictly plain-spoken.
- **Eliminating Cold-Start Web Audio Delays & Prosody Clipping**: Initial web sessions waited 3–6 seconds for cold Deepgram synthesis on opening lines, and single ALL-CAPS interjections (like `"NO!"`) were lightly clipped by `aura-2-orpheus-en`. Adding fault-tolerant, non-blocking startup pre-warming of all four greetings and refining Vance's enraged onset phrasing eliminated both issues cleanly.
- **Preventing False-Positive Betrayals & Spoiler Shortcuts**: Early keyword matching accidentally treated confronting Elena (*"what are you hiding?"*) as betraying Kai, and players could blind-dial `742#` without investigating. We built a dedicated `detectKaiBetrayalToElena` analyzer with explicit protective-phrase exclusions and added O-0 authorization locks requiring real cross-line verification.

### Accomplishments that we're proud of
- **Four Distinct Neural Callers on One Live Phone Call**: Calling `+1 (229) 321-5933` genuinely feels like operating an analog crisis switchboard in 1999—hot-patching voices via keypad tones with live barge-in and zero dropped calls.
- **Real Autonomous Outbound Callbacks**: Watching your phone ring five seconds after you hang up—and hearing Kai confront you from Vent 3-C or thank you from Bay 2—creates an unforgettable "the NPC remembered me" moment.
- **Production-Grade Resilience & 47 Automated Tests**: Full TypeScript coverage, 47 unit/security/failover/warmup/ConversationRelay E2E tests, zero plaintext secrets on disk, HMAC-SHA1 Twilio webhook verification, and one-click Render/Docker deployment.

### What we learned
- Telephony constraints (barge-in timing, DTMF tone cadence, short 1–3 sentence spoken turns, and silence intolerance) make voice agents dramatically better storytellers when embraced as core UX mechanics rather than hidden behind chat paradigms.
- Pairing deterministic narrative guardrails (state machines, authorization locks, per-line isolated history) with streaming LLMs gives you the best of both worlds: improvisational voice acting that never breaks plot integrity or leaks secrets prematurely.

### What's next
- **Multi-Party Bridge Mode**: Patching two callers onto the same conference trunk so Dr. Vance and Elena Rostova argue live while you moderate.
- **Procedural Crisis Shifts**: Dynamic nightly scenarios (orbital relay, Arctic icebreaker, deep-mine shaft) with shareable shift seeds and replayable black-box audio transcripts.
- **Real Hardware Rotary/Switchboard Integration**: Connecting a physical 1980s FXS analog switchboard via an ATA adapter straight into Twilio SIP Trunking for live arcade installations.

---

## Built With

`Twilio Voice` · `Twilio ConversationRelay` · `Twilio Voice JS SDK` · `Twilio Calls REST API` · `ElevenLabs` · `Deepgram` · `Google Gemini` · `Groq` · `TypeScript` · `Node.js` · `Express` · `WebSockets` · `React` · `Vite` · `Tailwind CSS` · `Vitest` · `Docker`

---

## Superteam Earn — Proof of Work Resume Material

> Ready to copy directly into a Superteam Earn profile or PoW submission form.

- **Project Title:** `Midnight Switchboard`
- **Description (177 / 180 chars — verified exact count):**
  `Built Midnight Switchboard, a real-time 4-NPC voice thriller on Twilio ConversationRelay, ElevenLabs, Deepgram & Gemini with DTMF hot-patching and autonomous outbound callbacks.`
- **Skills:** `Full-Stack Development`, `AI & Voice Engineering`
- **Sub Skills:** `TypeScript`, `Node.js`, `React`, `Twilio ConversationRelay`, `WebSockets`, `Streaming LLMs`, `Voice AI`, `ElevenLabs`, `Deepgram`
- **Link:** `https://github.com/breakneo/earn-twilio-midnight-switchboard`
