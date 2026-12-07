# Midnight Switchboard

> **Station 9 · Arctic Subsea Relay · December 31, 1999 · 23:47:00**
>
> A voice-first crisis thriller built for the **Twilio Voice AI Hackathon (Track 2: The Voice-First NPC)**.

Thirteen minutes before the Y2K rollover, subsea relay **Station 9** goes dark under total bulkhead lockdown. You are the sole switchboard operator on duty. Using **live voice and DTMF keypad tones (`1`–`4`, `*`, `#`) on a single unbroken phone call**, you hot-patch between four distinct callers—interrogating contradictions, suppressing panic, uncovering secrets, and keying a final three-digit directive before midnight.

---

## Highlights & Twilio Voice Capabilities

- **Zero-Drop Multi-NPC Line Patching (`WS /ws/conversation-relay`)**: Press DTMF `1`–`4` or speak `"switch to line 3"` mid-call to hot-swap NPC personas, memory contexts, and Twilio ConversationRelay voice/language profiles without dropping the phone call.
- **Dynamic Interruption Control (`interruptible: "any"` ↔ `"dtmf"`)**: When Chief Engineer **Dr. Marcus Vance** (Line 1) spikes above `80%` panic, he locks out voice interruptions and shouts over you—forcing you to transmit the switchboard calm tone (`#`) via DTMF or gather counter-evidence on another line.
- **Cross-Line Emergent Memory**: Leak intern **Kai Mercer's** hiding spot to **Elena Rostova** (Line 2), and Line 3 immediately flashes **URGENT** as security seals his vent—switching back triggers an immediate confrontation.
- **Cross-Call Persistence & Autonomous Outbound Callbacks (`POST /api/outbound-call`)**: Hang up and Station 9 remembers everything. The caller you betrayed or provoked initiates an outbound callback via Twilio Calls REST API (or rings your retro desk console locally) and confronts you on the first sentence.
- **4 Branching Endings**:
  - `742#` — **Manual Valve Reset** (Rescue Bay 2 & stabilize the core)
  - `999#` — **Epoch Broadcast** (Awaken O-0's hidden black-box truth archive)
  - `000#` — **Corporate Cover-Up** (Purge telemetry logs for Elena)
  - `00:00:00` — **Midnight Meltdown** (Thermal ceiling breached)
- **Zero-Friction Companion Console**: Play immediately in any browser with real Web Audio ITU-T DTMF tones, mechanical patch clicks, retro phone ringing, browser voice input/output, and live CRT transcript—then drop in Twilio credentials to switch seamlessly to real PSTN phones and Twilio Voice JS SDK.

---

## Architecture

```mermaid
flowchart LR
    Caller["PSTN Phone / Browser Handset"] -->|Inbound / Voice SDK| TwiML["POST /twiml/voice\nPOST /twiml/outbound"]
    TwiML -->|"<Connect><ConversationRelay/>"| Relay["WS /ws/conversation-relay"]
    Relay --> Engine["Station 9 Game Engine\n(4 NPCs · Panic/Trust · DTMF Router · 4 Endings)"]
    Engine --> LLM["Pluggable Streaming LLM\n(Gemini 2.5 Flash / OpenAI / Anthropic / Local Engine)"]
    Engine --> Store["Atomic JSON Session Store\n(Cross-Call Memory & Callback Queue)"]
    Relay -->|Real-Time Events| Telemetry["WS /ws/telemetry"]
    Telemetry --> UI["Retro Switchboard Web Console\n(CRT Tape · 4-Line Patch Bay · 12-Key DTMF)"]
    Engine -->|Hangup Callback Trigger| Outbound["POST /api/outbound-call\n(E.164 + Allowlist + Rate Limit)"]
    Outbound -->|Twilio REST API| Caller
```

---

## Twilio ConversationRelay Technical Checklist

| Capability | Implementation |
| --- | --- |
| Inbound TwiML | `POST /twiml/voice` returns XML-escaped `<Response><Connect><ConversationRelay dtmfDetection="true" interruptible="any" ... /></Connect></Response>` |
| Outbound Callback TwiML | `POST /twiml/outbound` routes straight into the confronting NPC's voice & opening line with `<Parameter name="callback" value="true" />` |
| ConversationRelay Protocol | `WS /ws/conversation-relay` handles `setup`, `prompt`, `dtmf`, `interrupt`, and `error`; streams `{ type: "text", token, last, interruptible }` and `{ type: "language", ... }` |
| Voice JS SDK Auth | `POST /api/voice-token` issues HS256 Twilio Access Token JWTs when configured, with automatic fallback for local play |
| Anti-Fraud Outbound Guard | `POST /api/outbound-call` enforces strict E.164 validation, sliding-window per-IP/global rate limits (`RATE_LIMIT_PER_MIN`), and optional `OUTBOUND_ALLOWLIST` |

---

## Quick Start (3 Steps)

### 1. Install & Configure
```bash
npm install
cp .env.example .env
```
> **No credentials required to play locally.** Leave `.env` blank to launch immediately in Station 9 local desk mode, or add `GEMINI_API_KEY` for live Gemini 2.5 Flash streaming dialogue.

### 2. Run Locally
```bash
npm run dev
```
Open `http://localhost:5173` (or run `npm run build && npm start` and open `http://localhost:3001`). Click **PICK UP** to connect Line 1.

### 3. Connect Live Twilio Phone Number & Voice SDK
1. Expose your local server with `ngrok http 3001` (or deploy to any HTTPS host).
2. Populate `.env`:
   - `PUBLIC_BASE_URL=https://<your-public-host>`
   - `GEMINI_API_KEY=<your-gemini-key>`
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`
   - Optional Voice JS SDK: `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_TWIML_APP_SID`
   - Recommended safety: `OUTBOUND_ALLOWLIST=+14155550199`
3. In the Twilio Console, set your Twilio phone number's **Voice Webhook (`A CALL COMES IN`)** to `POST https://<your-public-host>/twiml/voice`.

---

## Environment Variables

See [`.env.example`](.env.example) for the complete reference:

- `PORT` / `PUBLIC_BASE_URL` — Server port (`3001`) and public HTTPS origin for TwiML WebSocket URLs.
- `LLM_PROVIDER` (`gemini` | `openai` | `anthropic` | `scripted`) & `GEMINI_API_KEY` / `GEMINI_MODEL` (`gemini-2.5-flash`).
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_TWIML_APP_SID`, `TWILIO_PHONE_NUMBER`.
- `TWILIO_TTS_PROVIDER`, `TWILIO_TRANSCRIPTION_PROVIDER`, `TWILIO_SPEECH_MODEL`.
- `OUTBOUND_ALLOWLIST`, `RATE_LIMIT_PER_MIN` — Outbound callback anti-fraud controls.

---

## Testing & Verification

```bash
npm test     # Unit & end-to-end ConversationRelay WebSocket tests
npm run build # Compile server TypeScript + production Vite bundle
```

## License

MIT — see [`LICENSE`](LICENSE).
