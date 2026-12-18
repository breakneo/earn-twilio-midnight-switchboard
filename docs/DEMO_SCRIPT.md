# Midnight Switchboard — Demo Video Storyboard & Voiceover Script

- **Target Duration:** `2:40 – 2:52` (`< 175s`, strictly `< 3:00`)
- **Voiceover & Character TTS:** Narrator synthesized via Deepgram `aura-2-arcas-en` (`scripts/build-demo-video.mjs`, single-source-of-truth spoken & caption cues), paired with live `/api/tts` Deepgram Aura-2 character audio (`orpheus`, `thalia`, `apollo`, `hyperion`) and authentic ITU-T DTMF / calm chime / telephone ring SFX
- **Audio Mastering:** Broadcast loudness normalization `loudnorm=I=-16:TP=-1.5:LRA=11` + `alimiter=limit=0.87:level=false` (`True Peak <= -1.2 dBTP`, zero clipping, zero voice overlap)
- **Live Phone Number Featured:** `+1 (229) 321-5933`
- **Live Web Companion Console:** `https://midnight-46-250-171-153.sslip.io`
- **Visual Assets Used:** Live switchboard capture (`1920×1080` 30fps) + spotlighted [`docs/architecture.svg`](architecture.svg) (3 focus phases) + YouTube-safe `1280×720` thumbnail

---

## Segment-by-Segment Storyboard & Single-Source Voiceover Script

### Beat 1 (0:00 – 0:22) · Cold Open: Straight Into Live Call Chaos
- **Visual & Audio Direction:**
  - Intro briefing modal rings (`STATION 9 · DEC 31, 1999 · 23:47:00`). Click `ANSWER EMERGENCY CALL`.
  - **Live Clip (Dr. Vance, Line 1 — `aura-2-orpheus-en`)**: *"Operator! Thank God—Vance on Line One. Core pressure is climbing fast. Throw the emergency vent switch NOW before midnight blows this whole rig apart!"*
- **Narrator `N1`:**
  > That's a live neural phone call — not a chatbot. Welcome to Midnight Switchboard, powered by Twilio ConversationRelay. Press 1 to 4 to hot-patch four callers.

---

### Beat 2 (0:22 – 0:54) · Millisecond DTMF Hot-Patching Across 4 Voices
- **Visual & Audio Direction:**
  - Keep the **exact same call live** while hot-patching across all four switchboard lines with DTMF tones:
  - Press **DTMF `2`** → **Elena Rostova (`aura-2-thalia-en`)**: *"Operator, Elena Rostova on Line Two. Take a breath. Dr. Vance is having a breakdown—do not listen to him."*
  - Press **DTMF `3`** → **Kai Mercer (`aura-2-apollo-en`)**: *"Hey—keep your voice down, it's Kai in the maintenance ducts! Elena's security locked the bulkheads and Vance is lying about Bay Two."*
  - Press **DTMF `4`** → **O-0 Core (`aura-2-hyperion-en`)**: *"Station Nine Core O-Zero online. Thirteen minutes to epoch rollover."*
- **Narrator `N3`:**
  > One unbroken call. ConversationRelay swaps neural voices and isolated line memories in milliseconds. Push Dr. Vance past 80 percent panic to trigger DTMF-only lock.

---

### Beat 3 (0:54 – 1:24) · Dynamic Voice-Lock (`#`) & Full Bay 2 Confession
- **Visual & Audio Direction:**
  - Switch back to **Line 1** and confront Dr. Vance. Panic spikes past `80%`; console flashes **`SHOUTING · PRESS # TO CALM DOWN`**.
  - **Live Clip (Dr. Vance, voice-locked)**: *"No, wait—stop talking over me! Hit the pound key..."*
- **Narrator `N5`:**
  > He shouts right over your voice until you press the # calm chime.
- **Visual & Audio Direction:**
  - Transmit **`#`** → ITU-T pound tone + descending calm chime → Vance drops below threshold and **delivers his full, unclipped Bay 2 confession** (*"You want the truth? There are two techs trapped inside Bay Two. If I vent blind, they die."*).

---

### Beat 4 (1:24 – 1:52) · Unlock `742#`, Dial O-0 & Trigger `ALL HANDS SAVED`
- **Narrator `N6`:**
  > Earn Kai's trust on Line 3 to unlock 742#, then dial it into O-0 on Line 4.
- **Visual & Audio Direction:**
  - Switch to **Line 3**, reassure Kai → Clue Dossier unlocks **`742#`**.
  - Switch to **Line 4**, dial **`7` `4` `2` `#`** on the tactile DTMF keypad → O-0 executes **`ALL HANDS SAVED`** (`MissionOutcomeModal`).

---

### Beat 5 (1:52 – 2:12) · Autonomous Outbound Callback & Direct Hotline
- **Narrator `N7`:**
  > All hands saved — one of four endings. Hang up, and the caller you saved rings you right back.
- **Visual & Audio Direction:**
  - Click `ANSWER FOLLOW-UP CALL` → incoming priority call rings → answer **Line 3**.
  - **Live Clip (Kai Callback, full unclipped audio & captions)**: *"Operator! You actually pulled it off! Bay Two's bulkheads just opened..."*
  - Open **Station Settings** drawer showcasing formatted **`+1 (229) 321-5933`**.
- **Narrator `N8`:**
  > Want the live phone experience? Open Station Settings and dial +1 (229) 321-5933 directly for ElevenLabs ConversationRelay.

---

### Beat 6 (2:12 – 2:40) · Spotlighted 3-Phase Architecture Breakdown
- **Visual & Audio Direction:**
  - Full-screen crisp vector diagram [`docs/architecture.svg`](architecture.svg) (`1640×940` planar layout) with active spotlight framing per narration beat:
  - **Slide `arch-01` (Boxes 01–03 spotlighted in emerald)** — **Narrator `N9`:**
    > Under the hood: PSTN and Twilio Voice SDK calls hit our HMAC-verified Express TwiML server, opening ConversationRelay with Deepgram Nova-3 and four ElevenLabs Flash 2.5 voices.
  - **Slide `arch-02` (Boxes 04–05 & Persistence spotlighted in amber)** — **Narrator `N10`:**
    > The multi-persona state machine streams via Gemini 2.5 Flash with zero thinking budget, auto-failing over to Groq Qwen and a local guardrail.
  - **Slide `arch-03` (Boxes 06–07 & Outbound Return Bus spotlighted in cyan)** — **Narrator `N11`:**
    > SpokenStreamFilter syncs live state deltas to the pre-warmed Deepgram Aura Two web console and E.164-guarded Twilio Outbound Calls.

---

### Beat 7 (2:40 – 2:50) · Judge Direct-Dial CTA & Outro
- **Visual & Audio Direction:**
  - Station 9 dark-emerald/amber end card displaying `+1 (229) 321-5933`, `https://midnight-46-250-171-153.sslip.io`, and `github.com/breakneo/earn-twilio-midnight-switchboard` (MIT License), fading out with CRT chime.
- **Narrator `N12`:**
  > Try it live now. Dial +1 (229) 321-5933, or open midnight-46-250-171-153.sslip.io. Open source under MIT.

---

## Single-Source-of-Truth Voiceover Master List (`scripts/build-demo-video.mjs`)

```text
[N1]  That's a live neural phone call — not a chatbot. Welcome to Midnight Switchboard, powered by Twilio ConversationRelay. Press 1 to 4 to hot-patch four callers.
[N3]  One unbroken call. ConversationRelay swaps neural voices and isolated line memories in milliseconds. Push Dr. Vance past 80 percent panic to trigger DTMF-only lock.
[N5]  He shouts right over your voice until you press the # calm chime.
[N6]  Earn Kai's trust on Line 3 to unlock 742#, then dial it into O-0 on Line 4.
[N7]  All hands saved — one of four endings. Hang up, and the caller you saved rings you right back.
[N8]  Want the live phone experience? Open Station Settings and dial +1 (229) 321-5933 directly for ElevenLabs ConversationRelay.
[N9]  Under the hood: PSTN and Twilio Voice SDK calls hit our HMAC-verified Express TwiML server, opening ConversationRelay with Deepgram Nova-3 and four ElevenLabs Flash 2.5 voices.
[N10] The multi-persona state machine streams via Gemini 2.5 Flash with zero thinking budget, auto-failing over to Groq Qwen and a local guardrail.
[N11] SpokenStreamFilter syncs live state deltas to the pre-warmed Deepgram Aura Two web console and E.164-guarded Twilio Outbound Calls.
[N12] Try it live now. Dial +1 (229) 321-5933, or open midnight-46-250-171-153.sslip.io. Open source under MIT.
```
