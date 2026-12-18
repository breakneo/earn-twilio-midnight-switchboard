# Midnight Switchboard — Demo Video Storyboard & Voiceover Script

- **Final Rendered Duration:** `2:57` (`176.73s`, strictly `< 3:00`)
- **Video / Audio Spec:** `1920×1080`, `30 fps`, H.264 (`yuv420p`) + AAC `48kHz` stereo, `0ms` overlap & `0ms` truncation verified programmatically across all 19 speech tracks (`minGap = 120ms`)
- **Audio Mastering:** Broadcast loudness normalization `loudnorm=I=-16:TP=-1.5:LRA=11` + `alimiter=limit=0.87:level=false` (measured `-16.8 LUFS`, `LRA 8.6 LU`, **`True Peak -1.4 dBFS`**, `max_volume -1.4 dB`, zero clipping)
- **Voiceover & Character TTS:** Narrator synthesized via Deepgram `aura-2-arcas-en` (`scripts/build-demo-video.mjs`, single-source-of-truth spoken & caption cues), paired with live `/api/tts` Deepgram Aura-2 character audio (`orpheus`, `thalia`, `apollo`, `hyperion`) and authentic ITU-T DTMF / calm chime / telephone ring SFX
- **Live Phone Number Featured:** `+1 (229) 321-5933`
- **Live Web Companion Console:** `https://midnight-46-250-171-153.sslip.io`
- **Visual Assets Used:** Live switchboard capture (`1920×1080` 30fps) + spotlighted [`docs/architecture.svg`](architecture.svg) (3 focus phases) + YouTube-safe `1280×720` thumbnail

---

## Segment-by-Segment Storyboard & Single-Source Voiceover Script

### Beat 1 (0:00 – 0:24) · Cold Open: Straight Into Live Call Chaos
- **Visual & Audio Direction:**
  - Intro briefing modal rings (`STATION 9 · DEC 31, 1999 · 23:47:00`). Click `ANSWER EMERGENCY CALL`.
  - **Live Clip (Dr. Vance, Line 1 — `aura-2-orpheus-en`)**: *"Operator! Thank God—Vance on Line One. Core pressure is climbing fast. Throw the emergency vent switch NOW before midnight blows this whole rig apart!"*
- **Narrator `N1`:**
  > Live neural phone call — not a chatbot. Welcome to Midnight Switchboard on ConversationRelay. Press 1 to 4 to hot-patch four callers.

---

### Beat 2 (0:24 – 0:59) · Millisecond DTMF Hot-Patching Across 4 Voices
- **Visual & Audio Direction:**
  - Keep the **exact same call live** while hot-patching across all four switchboard lines with DTMF tones:
  - Press **DTMF `2`** → **Elena Rostova (`aura-2-thalia-en`)**: *"Operator, Elena Rostova on Line Two. Take a breath. Dr. Vance is having a breakdown—do not listen to him."*
  - Press **DTMF `3`** → **Kai Mercer (`aura-2-apollo-en`)**: *"Hey—keep your voice down, it's Kai in the maintenance ducts! Elena's security locked the bulkheads and Vance is lying about Bay Two."*
  - Press **DTMF `4`** → **O-0 Core (`aura-2-hyperion-en`)**: *"Station Nine Core O-Zero online. Thirteen minutes to epoch rollover."*
- **Narrator `N3`:**
  > One unbroken call — swapping neural voices and line memories in milliseconds. Push Dr. Vance past 80 percent panic to trigger DTMF-only lock.

---

### Beat 3 (0:59 – 1:24) · Dynamic Voice-Lock (`#`) & Full Bay 2 Confession
- **Visual & Audio Direction:**
  - Switch back to **Line 1** and confront Dr. Vance. Panic spikes past `80%`; console flashes **`SHOUTING · PRESS # TO CALM DOWN`**.
  - **Live Clip (Dr. Vance, voice-locked)**: *"I CAN'T HEAR YOUR EXCUSES OVER THE ALARMS! Don't argue with me—press pound to signal the desk tone or get me proof from another line!"*
- **Narrator `N5`:**
  > He shouts right over your voice until you press the # calm chime.
- **Visual & Audio Direction:**
  - Transmit **`#`** → ITU-T pound tone + descending calm chime → Vance drops below threshold and **delivers his full, unclipped Bay 2 confession** (*"Alright—alright! Cut that switchboard chime! I hear you, Operator. You want the truth? There are two techs trapped inside Bay Two. If I vent blind, they die."*).

---

### Beat 4 (1:24 – 1:54) · Unlock `742#`, Dial O-0 & Trigger `ALL HANDS SAVED`
- **Narrator `N6`:**
  > Earn Kai's trust on Line 3 for 742#, then dial it into O-0 on Line 4.
- **Visual & Audio Direction:**
  - Switch to **Line 3**, reassure Kai → Clue Dossier unlocks **`742#`**.
  - Switch to **Line 4**, dial **`7` `4` `2` `#`** on the tactile DTMF keypad → O-0 executes **`ALL HANDS SAVED`** (`MissionOutcomeModal`).

---

### Beat 5 (1:54 – 2:22) · Autonomous Outbound Callback & Direct Hotline
- **Narrator `N7`:**
  > All hands saved — one of four endings. Hang up, and the caller you saved rings you right back.
- **Visual & Audio Direction:**
  - Click `ANSWER FOLLOW-UP CALL` → incoming priority call rings → answer **Line 3**.
  - **Live Clip (Kai Callback, full unclipped audio & captions)**: *"Operator! You actually pulled it off! Bay Two's bulkheads just opened—both techs are breathing and the core is cooling down. Thank you for trusting me!"*
  - Open **Station Settings** drawer showcasing formatted **`+1 (229) 321-5933`**.
- **Narrator `N8`:**
  > Want the live phone? Dial +1 (229) 321-5933 in Station Settings.

---

### Beat 6 (2:22 – 2:45) · Spotlighted 3-Phase Architecture Breakdown
- **Visual & Audio Direction:**
  - Full-screen crisp vector diagram [`docs/architecture.svg`](architecture.svg) (`1640×940` planar layout) with active spotlight framing per narration beat:
  - **Slide `arch-01` (Boxes 01–03 spotlighted in emerald)** — **Narrator `N9`:**
    > PSTN and Voice SDK hit our HMAC-verified TwiML server into ConversationRelay with Nova-3 and four ElevenLabs voices.
  - **Slide `arch-02` (Boxes 04–05 & Persistence spotlighted in amber)** — **Narrator `N10`:**
    > The state machine streams Gemini 2.5 Flash with zero thinking budget, failing over to Groq Qwen and a local guardrail.
  - **Slide `arch-03` (Boxes 06–07 & Outbound Return Bus spotlighted in cyan)** — **Narrator `N11`:**
    > SpokenStreamFilter syncs deltas to the pre-warmed Aura Two console and guarded outbound calls to your direct U.S. number.

---

### Beat 7 (2:45 – 2:57) · Judge Direct-Dial CTA & Outro
- **Visual & Audio Direction:**
  - Station 9 dark-emerald/amber end card displaying `+1 (229) 321-5933`, `https://midnight-46-250-171-153.sslip.io`, and `github.com/breakneo/earn-twilio-midnight-switchboard` (MIT License), fading out with CRT chime.
- **Narrator `N12`:**
  > Try it live: dial +1 (229) 321-5933 or open the web console on screen. Open source under MIT.

---

## Single-Source-of-Truth Voiceover Master List (`scripts/build-demo-video.mjs`)

```text
[N1]  Live neural phone call — not a chatbot. Welcome to Midnight Switchboard on ConversationRelay. Press 1 to 4 to hot-patch four callers.
[N3]  One unbroken call — swapping neural voices and line memories in milliseconds. Push Dr. Vance past 80 percent panic to trigger DTMF-only lock.
[N5]  He shouts right over your voice until you press the # calm chime.
[N6]  Earn Kai's trust on Line 3 for 742#, then dial it into O-0 on Line 4.
[N7]  All hands saved — one of four endings. Hang up, and the caller you saved rings you right back.
[N8]  Want the live phone? Dial +1 (229) 321-5933 in Station Settings.
[N9]  PSTN and Voice SDK hit our HMAC-verified TwiML server into ConversationRelay with Nova-3 and four ElevenLabs voices.
[N10] The state machine streams Gemini 2.5 Flash with zero thinking budget, failing over to Groq Qwen and a local guardrail.
[N11] SpokenStreamFilter syncs deltas to the pre-warmed Aura Two console and guarded outbound calls to your direct U.S. number.
[N12] Try it live: dial +1 (229) 321-5933 or open the web console on screen. Open source under MIT.
```
