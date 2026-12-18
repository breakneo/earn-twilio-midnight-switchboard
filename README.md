# Midnight Switchboard

> **Station 9 · Arctic Subsea Relay · December 31, 1999 · 23:47:00**
>
> A real-time, multi-character voice-first survival switchboard thriller built for the **Twilio Voice AI Hackathon — Track 2: The Voice-First NPC**.

Thirteen minutes before the Y2K rollover, subsea relay **Station 9** seals under emergency bulkhead lockdown. You are the sole switchboard operator on duty. Across **one unbroken live phone call**, you use your voice and real DTMF keypad tones (`1`–`4`, `*`, `#`) to hot-patch between four autonomous callers with competing agendas—cross-examining contradictions, breaking through voice-override rage with the `#` calm tone, keying a final three-digit directive before midnight, and getting **called back by the caller you provoked or betrayed** after you hang up.

---

## Try It in 10 Seconds (Judges & Players)

| Experience Entry | How to Connect | What You Get |
| --- | --- | --- |
| **Live Twilio PSTN Hotline** | Dial **`+1 (229) 321-5933`** from any phone | Real Twilio Voice + ConversationRelay call with 4 distinct **ElevenLabs `flash_v2_5`** neural voices, Deepgram `nova-3-general` STT, live barge-in, DTMF hot-patching, and real outbound callbacks |
| **Retro Switchboard Web Console** | Open **[`https://midnight-46-250-171-153.sslip.io`](https://midnight-46-250-171-153.sslip.io)** | Interactive 1999 CRT switchboard desk with pre-warmed **Deepgram Aura-2** voices, live telemetry tape, 4-line patch bay, 12-key DTMF pad, and auto-upgraded `@twilio/voice-sdk` WebRTC softphone |

### 3-Step Switchboard Experience Tour
1. **Hot-Patch 4 Voices Without Dropping the Call (`1`–`4`)**: Press DTMF `1`–`4` (or say *"switch to line 3"*) to jump instantaneously between **Dr. Marcus Vance** (Line 1, Reactor Deck), **Elena Rostova** (Line 2, Corporate Crisis Director), **Kai Mercer** (Line 3, Vent 3-C Intern), and **O-0** (Line 4, Legacy Mainframe Core)—switching ConversationRelay `<Language>` voice profiles in milliseconds with zero call drops.
2. **Survive Dynamic Voice-Lock & Calm with `#`**: Push Dr. Vance past `80%` panic and he locks out voice interruptions (`interruptible: "dtmf"`), shouting straight over you until you transmit the switchboard calm chime (`#`) via keypad—or gather counter-evidence on another trunk.
3. **Trigger Multi-Endings & Real Outbound Callbacks**: Uncover cross-line lies to unlock and dial **`742#`** (Rescue Bay 2), **`999#`** (Broadcast O-0's Black-Box Archive), **`000#`** (Corporate Cover-Up), or run down the clock to **`00:00:00`** (Meltdown). **Hang up at any point**—and within seconds, the caller you betrayed, exposed, or rescued initiates a live **Twilio Outbound Call** back to you.

---

## System Architecture

> High-resolution diagram for Devpost & video showcase: [`docs/architecture.svg`](docs/architecture.svg)

```mermaid
flowchart LR
    Caller["PSTN Phone (+1 229-321-5933)\n& @twilio/voice-sdk WebRTC Handset"] -->|Inbound Call / WebRTC| TwiML["Express Server\nPOST /twiml/voice & /twiml/outbound\n(HMAC-SHA1 X-Twilio-Signature)"]
    TwiML -->|"<Connect><ConversationRelay>\n4x <Language> Voice Profiles"| Relay["Twilio ConversationRelay WSS\nWS /ws/conversation-relay\n(Deepgram nova-3 STT · DTMF · Barge-In)"]
    Relay <-->|Token Stream + Language Frames| Engine["Multi-Persona Autonomous State Machine\n(4 Callers · Trust/Panic · Cross-Line Memory\nDynamic interruptible: any/dtmf · 4 Endings)"]
    Engine -->|Primary Stream (0 thinking budget)| Gemini["Google Gemini 2.5 Flash"]
    Gemini -.->|Auto Failover (429 / >4.5s TTFT)| Groq["Groq Qwen (qwen/qwen3.8-27b)"]
    Groq -.->|Deterministic Guardrail| Scripted["Local Dramatic Engine"]
    Engine <--> Store["Atomic JSON Session Store\n(Cross-Call Memory & Callback Queue)"]
    Relay -->|ElevenLabs flash_v2_5 Audio| Caller
    Engine -->|Real-Time Telemetry| Telemetry["WS /ws/telemetry -> Retro CRT Console\n(Deepgram Aura-2 Pre-Warmed LRU TTS)"]
    Engine -->|Hangup Trigger| Outbound["POST /api/outbound-call\n(Twilio Calls REST API\nE.164 Allowlist & Rate Limit)"]
    Outbound -->|Autonomous Callback| Caller
```

---

## Cast of Four Autonomous Callers

| Line | Caller | Voice Profile (Twilio / Web Console) | Motivation & Secret |
| --- | --- | --- | --- |
| **Line 1** | **Dr. Marcus Vance** (`EXT 101`) | ElevenLabs `flash_v2_5` (`en-US`) / Deepgram `aura-2-orpheus-en` | Paranoid Chief Engineer demanding an immediate core vent—hiding two technicians sealed inside Bay 2. Spikes into `interruptible: "dtmf"` rage above `80%` panic. |
| **Line 2** | **Elena Rostova** (`EXT 204`) | ElevenLabs `flash_v2_5` (`en-AU`) / Deepgram `aura-2-thalia-en` | Calculating Corporate Crisis Director pressuring you to dial `000#` to wipe black-box telemetry and hunting intern Kai Mercer. |
| **Line 3** | **Kai Mercer** (`EXT 309`) | ElevenLabs `flash_v2_5` (`en-IN`) / Deepgram `aura-2-apollo-en` | Breathless junior intern hiding in Maintenance Vent 3-C holding the real valve bypass (`742#`). Leaks to Elena immediately spike Line 3 to `URGENT`. |
| **Line 4** | **O-0 Core** (`EXT 000`) | ElevenLabs `flash_v2_5` (`en-GB`) / Deepgram `aura-2-hyperion-en` | Cold 1989 mainframe executing authorized 3-digit `#` directives (`742#`, `000#`, `999#`)—and hiding why it intentionally triggered the lockdown. |

---

## Alignment with Twilio Voice AI Hackathon Judging Criteria

| Judging Criterion | How Midnight Switchboard Delivers |
| --- | --- |
| **Technological Implementation** | Production-grade **Twilio ConversationRelay** (`<Connect><ConversationRelay>` + 4 `<Language>` voice profiles), live `{ type: "language" }` mid-call voice hot-swapping, dynamic `interruptible: "any" ↔ "dtmf"` turn-taking, **ElevenLabs `flash_v2_5`** phone TTS + **Deepgram `nova-3-general`** STT + pre-warmed **Deepgram Aura-2** web TTS LRU cache, **`@twilio/voice-sdk`** WebRTC softphone, timing-safe HMAC-SHA1 `X-Twilio-Signature` validation, and 3-tier streaming LLM failover (**Gemini 2.5 Flash → Groq Qwen → Local Engine**). |
| **Design & Experience** | Zero-fourth-wall 1999 industrial CRT switchboard aesthetic, 3-second onboarding, tactile 12-key DTMF audio synthesis, instant barge-in audio cancellation, non-blocking startup TTS pre-warming for zero cold-start lag, and responsive desktop + mobile (`390×844`) layout. |
| **Potential Impact & Utility** | Demonstrates a reusable blueprint for **multi-agent voice routing on a single Twilio call**—directly transferable to crisis simulation training, multi-specialist concierge transfer without cold holds, interactive audio drama, and autonomous post-call follow-up workflows. |
| **Innovation & Idea** | Turns telephony primitives (`DTMF`, barge-in lockouts, call holds, and **autonomous outbound callbacks after hangup**) into core dramatic mechanics—making the phone itself the game controller. |
| **Presentation** | Instant judge verification via live US phone number **`+1 (229) 321-5933`**, live companion web console (**[`https://midnight-46-250-171-153.sslip.io`](https://midnight-46-250-171-153.sslip.io)**), clean vector architecture diagram ([`docs/architecture.svg`](docs/architecture.svg)), complete submission dossier ([`docs/DEVPOST_SUBMISSION.md`](docs/DEVPOST_SUBMISSION.md)), and sub-3-minute demo script ([`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md)). |

---

## Quick Start (Local One-Command Run)

### 1. Zero-Credential Local Mode (Instant Play)
```bash
npm install
cp .env.example .env
npm run dev
```
Open `http://localhost:5173` (or run `npm run build && npm start` and open `http://localhost:3001`), then click **ANSWER EMERGENCY CALL**. Works immediately out of the box with zero API keys required.

### 2. Full Live Mode (Twilio + Gemini/Groq + Deepgram Aura-2)
Configure your keys in `.env` (see [`.env.example`](.env.example)), or on macOS load them directly from Keychain with zero plaintext secrets on disk:
```bash
npm run build && npm run start:live
```
When `DEEPGRAM_API_KEY` is configured (and `NODE_ENV !== "test"` and `TTS_WARMUP !== "false"`), the server automatically pre-warms all 4 opening greetings asynchronously into its in-memory LRU cache without blocking port binding or `/api/health` (monitored via `ttsWarmupReady` and `ttsWarmupCached`).

### 3. Public Cloud Deployment (Render Blueprint / Docker) & Webhook Sync
- **Render**: Deploy directly from [`render.yaml`](render.yaml) (runs `npm ci && npm run build`, starts `npm start`, monitors `/api/health`, auto-derives `https://` & `wss://` behind reverse proxy via Express `trust proxy`).
- **Docker**:
  ```bash
  docker build -t midnight-switchboard .
  docker run -p 3001:3001 --env-file .env midnight-switchboard
  ```
- **Sync Twilio Webhooks** (TwiML App + PSTN Number):
  ```bash
  PUBLIC_BASE_URL=https://<your-public-host> npm run twilio:sync-webhooks
  ```
  *(Pass `--dry-run` to inspect current Twilio settings without making changes.)*

---

## Environment Variables Reference

See [`.env.example`](.env.example) for all options:
- `PORT`, `PUBLIC_BASE_URL`, `SESSION_STORE_PATH`
- `LLM_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_BASE_URL`, `GROQ_MODEL`, `OPENAI_*`, `ANTHROPIC_*`
- `DEEPGRAM_API_KEY`, `TTS_WARMUP` (`true` by default outside `NODE_ENV=test`)
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_TWIML_APP_SID`, `TWILIO_PHONE_NUMBER`
- `TWILIO_VALIDATE_SIGNATURE`, `TWILIO_TTS_PROVIDER` (`ElevenLabs` default | `Google`), `TWILIO_TRANSCRIPTION_PROVIDER` (`Deepgram`), `TWILIO_SPEECH_MODEL` (`nova-3-general`)
- `OUTBOUND_ALLOWLIST`, `RATE_LIMIT_PER_MIN`

---

## Testing & Verification

```bash
npx tsc --noEmit  # Full TypeScript typecheck
npm test          # 47 unit, security, TTS warmup, failover & ConversationRelay E2E tests
npm run build     # Compile server TypeScript + production Vite bundle
```

## Documentation & Submission Assets

- [`docs/DEVPOST_SUBMISSION.md`](docs/DEVPOST_SUBMISSION.md) — Complete Devpost entry, Judge Testing Guide, Built With tags, and Proof of Work summary
- [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) — Sub-3-minute (`2:57`) English demo video storyboard & timed voiceover script
- [`docs/architecture.svg`](docs/architecture.svg) — High-contrast retro CRT vector system architecture diagram

## Contact & License

Contact: `hi@breakneo.cv` · License: **MIT** — see [`LICENSE`](LICENSE).
