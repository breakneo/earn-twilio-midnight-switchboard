# Midnight Switchboard

> **Station 9 · Arctic Subsea Relay · December 31, 1999 · 23:47:00**
>
> A voice-first crisis thriller built for the **Twilio Voice AI Hackathon (Track 2: The Voice-First NPC)**.

Thirteen minutes before the Y2K rollover, subsea relay **Station 9** goes dark under total bulkhead lockdown. You are the sole switchboard operator on duty. Using **live voice and DTMF keypad tones (`1`–`4`, `*`, `#`) on a single unbroken phone call**, you hot-patch between four distinct callers—interrogating contradictions, suppressing panic, uncovering secrets, and keying a final three-digit directive before midnight.

---

## Highlights & Twilio Voice Capabilities

- **Zero-Drop Multi-NPC Line Patching (`WS /ws/conversation-relay`)**: Press DTMF `1`–`4` or speak `"switch to line 3"` mid-call to hot-swap NPC personas, memory contexts, and Twilio ConversationRelay `<Language>` voice profiles (`en-US`, `en-AU`, `en-IN`, `en-GB`, defaulting to **ElevenLabs `flash_v2_5`** neural voices with `Google` also supported) without dropping the call.
- **Studio-Grade Web Neural Voice (`POST /api/tts`)**: Powered by **Deepgram Aura-2** (`aura-2-orpheus-en`, `aura-2-thalia-en`, `aura-2-apollo-en`, `aura-2-hyperion-en`) with automatic Aura-1 fallback, 64-entry in-memory LRU caching for instant opening-line playback, immediate barge-in cancellation on line switch/interrupt/mute, and natural browser speech fallback when no `DEEPGRAM_API_KEY` is configured.
- **Official `@twilio/voice-sdk` Browser Softphone + Dual-Mode Console**: Automatically upgrades to a live Twilio WebRTC `Device` (`device.connect`, `call.sendDigits`, `device.on("incoming")` callback pickup) when Twilio credentials and a public HTTPS `PUBLIC_BASE_URL` are active, while preserving an instant zero-credential local desk console on `http://localhost`.
- **Dynamic Interruption Control (`interruptible: "any"` ↔ `"dtmf"`)**: When Chief Engineer **Dr. Marcus Vance** (Line 1) spikes above `80%` panic, he locks out voice interruptions and shouts over you—forcing you to transmit the switchboard calm tone (`#`) via DTMF or gather counter-evidence on another line.
- **Multi-Tier Streaming LLM Failover**: Primary **Google Gemini (`gemini-2.5-flash`, zero thinking budget)** → automatic **Groq** fast OpenAI-compatible failover (`qwen/qwen3.8-27b`, triggers seamlessly on HTTP 429 / >4.5s first-token timeout, with automatic recovery if a retired model ID is configured) → deterministic local dramatic engine. Spoken output is streamed live with zero Markdown/stage-direction artifacts while safely parsing structured state deltas (`trustDelta`, `panicDelta`, `revealClue`, `switchLine`, `calmAccepted`).
- **Cross-Line Emergent Memory & Autonomous Outbound Callbacks (`POST /api/outbound-call`)**: Leak intern **Kai Mercer's** hiding spot to **Elena Rostova** (Line 2) and Line 3 immediately flashes **URGENT**. Hang up and the caller you betrayed or provoked initiates a live outbound callback via Twilio Calls REST API—supporting both **zero-roaming browser softphone callbacks (`client:operator-<sessionId>`)** and guarded E.164 PSTN callbacks.
- **4 Branching Endings**:
  - `742#` — **Manual Valve Reset** (Rescue Bay 2 & stabilize the core)
  - `999#` — **Epoch Broadcast** (Awaken O-0's hidden black-box truth archive)
  - `000#` — **Corporate Cover-Up** (Purge telemetry logs for Elena)
  - `00:00:00` — **Midnight Meltdown** (Thermal ceiling breached)

---

## Architecture

```mermaid
flowchart LR
    Caller["PSTN Phone / @twilio/voice-sdk Handset"] -->|Inbound / WebRTC| TwiML["POST /twiml/voice\nPOST /twiml/outbound\n(Optional X-Twilio-Signature)"]
    TwiML -->|"<Connect><ConversationRelay><Language/>"| Relay["WS /ws/conversation-relay"]
    Relay --> Engine["Station 9 Game Engine\n(4 NPCs · Panic/Trust · DTMF Router · 4 Endings)"]
    Engine --> LLM["Multi-Tier Streaming LLM\n(Gemini 2.5 Flash -> Groq Fast Failover -> Local Engine)"]
    Engine --> Store["Atomic JSON Session Store\n(Cross-Call Memory & Callback Queue)"]
    Relay -->|Real-Time Events| Telemetry["WS /ws/telemetry"]
    Telemetry --> UI["Retro Switchboard Web Console\n(CRT Tape · 4-Line Patch Bay · 12-Key DTMF)"]
    Engine -->|Hangup Callback Trigger| Outbound["POST /api/outbound-call\n(client: Softphone + E.164 Allowlist + Rate Limit)"]
    Outbound -->|Twilio REST API| Caller
```

---

## Twilio ConversationRelay Technical Checklist

| Capability | Implementation |
| --- | --- |
| Inbound TwiML | `POST /twiml/voice` returns XML-escaped `<Response><Connect><ConversationRelay dtmfDetection="true" interruptible="any" ...>` with 4 `<Language>` character voice profiles |
| Outbound Callback TwiML | `POST /twiml/outbound` routes straight into the confronting NPC's voice & opening line with `<Parameter name="callback" value="true" />` |
| ConversationRelay Protocol | `WS /ws/conversation-relay` handles `setup`, `prompt`, `dtmf`, `interrupt`, and `error`; streams `{ type: "text", token, lang, last, interruptible }` and `{ type: "language", ttsLanguage, transcriptionLanguage }` |
| Webhook Security | `server/twilio/signature.ts` validates `X-Twilio-Signature` (HMAC-SHA1 + `timingSafeEqual`) when `TWILIO_VALIDATE_SIGNATURE=true` |
| Voice JS SDK Softphone | `POST /api/voice-token` issues HS256 Twilio Access Token JWTs (`VoiceGrant` with `incoming.allow: true` + `outgoing.application_sid`), consumed by `@twilio/voice-sdk` `Device` in the browser |
| Anti-Fraud Outbound Guard | `POST /api/outbound-call` supports `client:operator-<sessionId>` browser callbacks and E.164 PSTN numbers with strict format validation, sliding-window rate limits (`RATE_LIMIT_PER_MIN`), and optional `OUTBOUND_ALLOWLIST` |

---

## Quick Start

### 1. Install & Run Locally (Zero Credentials Required)
```bash
npm install
cp .env.example .env
npm run dev
```
Open `http://localhost:5173` (or run `npm run build && npm start` and open `http://localhost:3001`). Click **ANSWER EMERGENCY CALL** to connect Line 1 immediately.

### 2. Run with macOS Keychain Live Credentials (Zero Plaintext Secrets)
On macOS, credentials stored in Keychain (`trinity.twilio-hackathon.*`, `trinity.google-ai-studio.free-tier`, `trinity.groq.free-tier`, `trinity.deepgram*`) load directly into the server process without ever writing secrets to disk (`.env` and explicit shell variables take precedence):

```bash
npm run dev:live      # Dev mode with Keychain credentials
npm run build && npm run start:live   # Production mode with Keychain credentials
```

### 3. Deploy to Render (One-Click Blueprint) or Docker
This repository ships with [`render.yaml`](render.yaml) (Render Free Web Service blueprint) and a multi-stage [`Dockerfile`](Dockerfile):

1. **Render Blueprint**: Create a new Blueprint / Web Service from this repo on Render. Render automatically runs `npm ci && npm run build`, starts `npm start`, and monitors `/api/health`.
2. **Environment Secrets**: Add `GEMINI_API_KEY`, `GROQ_API_KEY`, `DEEPGRAM_API_KEY`, and your Twilio keys in Render's Environment tab. Express runs with `trust proxy` enabled, so `/twiml/voice`, `/twiml/outbound`, and `/api/voice-token` automatically derive `https://` and `wss://` public callback URLs from Render's reverse-proxy headers (or honor explicit `PUBLIC_BASE_URL` if set).
3. **Docker**:
   ```bash
   docker build -t midnight-switchboard .
   docker run -p 3001:3001 --env-file .env midnight-switchboard
   ```

### 4. Connect Public HTTPS Tunnel & Live Twilio Voice
1. Start an HTTPS tunnel to port `3001` (e.g. `ngrok http 3001` or `cloudflared tunnel --url http://localhost:3001`).
2. Sync your Twilio TwiML App (and PSTN number, if configured) in one command:
   ```bash
   PUBLIC_BASE_URL=https://<your-public-host> npm run twilio:sync-webhooks
   ```
   *(Add `--dry-run` to inspect current Twilio settings without making changes.)*
3. Launch the server with your public origin (and optionally enable webhook signature checks):
   ```bash
   PUBLIC_BASE_URL=https://<your-public-host> TWILIO_VALIDATE_SIGNATURE=true npm run start:live
   ```
4. Open `https://<your-public-host>` — the browser automatically registers `@twilio/voice-sdk` as `operator-<sessionId>` for live WebRTC voice calls, real DTMF dialing, and live incoming callbacks.

---

## Environment Variables

See [`.env.example`](.env.example) for the complete reference:

- `PORT` / `PUBLIC_BASE_URL` — Server port (`3001`) and public HTTPS origin for TwiML WebSocket URLs.
- `LLM_PROVIDER` (`gemini` | `groq` | `openai` | `anthropic` | `scripted`).
- `GEMINI_API_KEY` / `GEMINI_MODEL` (`gemini-2.5-flash`) — Primary streaming LLM.
- `GROQ_API_KEY` / `GROQ_BASE_URL` / `GROQ_MODEL` (`qwen/qwen3.8-27b`) — Fast automatic failover LLM.
- `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL`, `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` — Optional alternative providers.
- `DEEPGRAM_API_KEY` — Optional Deepgram Aura-2 / Aura neural voice API key for `/api/tts` in the web console (falls back gracefully when unset).
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_TWIML_APP_SID`, `TWILIO_PHONE_NUMBER`.
- `TWILIO_VALIDATE_SIGNATURE` (`false` in local dev, set `true` on public webhooks).
- `TWILIO_TTS_PROVIDER` (`ElevenLabs` default | `Google`), `TWILIO_TRANSCRIPTION_PROVIDER`, `TWILIO_SPEECH_MODEL`.
- `OUTBOUND_ALLOWLIST`, `RATE_LIMIT_PER_MIN` — Outbound callback anti-fraud controls.

---

## Testing & Verification

```bash
npx tsc --noEmit  # Full TypeScript typecheck
npm test          # Unit, security, failover & ConversationRelay E2E tests
npm run build     # Compile server TypeScript + production Vite bundle
```

## Contact & License

Contact: `hi@breakneo.cv` · License: MIT — see [`LICENSE`](LICENSE).
