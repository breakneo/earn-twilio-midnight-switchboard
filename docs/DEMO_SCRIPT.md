# Midnight Switchboard — Demo Video Storyboard & Voiceover Script

- **Target Duration:** `2:35` (`155s`, strictly `< 3:00`)
- **Timing Budget:** `~121s` English voiceover (`279 words` at `~140 WPM`) + `~34s` live Twilio call audio clips = **`2:35`** (natural, unhurried cadence optimized for `gemini-3.8-flash-lite-tts` voiceover synthesis & `.srt` caption export)
- **Live Phone Number Featured:** `+1 (229) 321-5933`
- **Live Web Companion Console:** `https://midnight-46-250-171-153.sslip.io`
- **Visual Assets Used:** Live phone + retro CRT companion console screen capture + [`docs/architecture.svg`](architecture.svg)

---

## Segment-by-Segment Storyboard & Timed Script

### 0:00 – 0:15 · Cold Open: Straight Into Live Call Chaos (15s)
- **Visual & Audio Direction:**
  - *0:00*: Black screen flashes amber CRT header: `STATION 9 · DEC 31, 1999 · 23:47:00`. Live phone on speaker dials **`+1 (229) 321-5933`** beside the retro switchboard web console.
  - *0:02–0:08 (6s live clip)*: **Dr. Vance (ElevenLabs `flash_v2_5`)**: *"Operator! Thank God—Vance on Line One. Core pressure is climbing fast. Throw the emergency vent switch NOW—"*
  - *0:06*: Operator interrupts mid-sentence live: *"Wait—is anyone trapped in Bay Two?"* ConversationRelay barge-in stops Vance instantly.
- **Voiceover (0:08–0:15 · 17 words · ~7s):**
  > That's a live phone call—not a chatbot. Welcome to **Midnight Switchboard**, powered by Twilio ConversationRelay.

---

### 0:15 – 0:50 · Core Gameplay Part 1: Millisecond DTMF Hot-Patching Across 4 Voices (35s)
- **Visual & Audio Direction:**
  - *0:15–0:50*: Keep the **exact same call live** (highlight the active call timer on-screen to prove zero disconnect).
  - *0:21*: Press **DTMF `2`** → Line 2 lights up. **Live Clip (3.5s, Elena Rostova `en-AU`)**: *"Elena Rostova on Line Two. Key in zero-zero-zero-pound."*
  - *0:31*: Press **DTMF `3`** → Line 3 lights up. **Live Clip (3.5s, Kai Mercer `en-IN`)**: *"Keep your voice down—it's Kai in the vents! Vance is lying!"*
  - *0:36*: Press **DTMF `4`** → Line 4 lights up. **Live Clip (3.5s, O-0 Core `en-GB`)**: *"Station Nine Core O-Zero online. Thirteen minutes to epoch rollover."*
- **Voiceover (~56 words · ~24s across gaps):**
  > Thirteen minutes before Y2K, subsea Station Nine seals under lockdown. You're the sole switchboard operator on duty.
  >
  > Press DTMF one through four—or say *"switch to line three"*—to hot-patch between four autonomous callers on one unbroken call.
  >
  > Each keypress fires a ConversationRelay language frame, swapping neural voices, accents, and private trunk memories in milliseconds.

---

### 0:50 – 1:35 · Core Gameplay Part 2: Dynamic Voice-Lock (`#`), Multi-Ending (`742#`) & Real Outbound Callback (45s)
- **Visual & Audio Direction:**
  - *0:50*: Press **DTMF `1`**, provoke Dr. Vance (*"Elena says you're unstable, shut up!"*). Panic surges past `80%`; console flashes **`VOICE OVERRIDE LOCKED · PRESS #`**.
  - *0:56–1:04 (8s live clip)*: Operator tries speaking over Vance—Vance shouts right through (`interruptible: "dtmf"`): *"No, wait—stop talking over me! Hit the pound key!"* Operator presses **`#`** → calm chime plays → Vance drops below `65%` and confesses two techs are sealed in Bay 2.
  - *1:09*: Press **`3`**, reassure Kai (*"I trust you, give me the valve code"*) → clues panel unlocks **`742#`**.
  - *1:15*: Dial **`742#`** → O-0 executes **`ENDING A — BAY 2 RESCUED`** (brief on-screen callout of alternate `999#` & `000#` endings).
  - *1:22*: **Hang up the phone.** Five seconds later, the phone **rings back with a real incoming Twilio call**!
  - *1:29–1:34 (5s live clip)*: **Kai Mercer Outbound Callback**: *"Operator! You actually pulled it off! Bay Two's bulkheads just opened—thank you for trusting me!"*
- **Voiceover (~76 words · ~32s across clips):**
  > Telephony primitives aren't just transport—they're the game mechanics.
  >
  > Push Dr. Vance past eighty percent panic, and ConversationRelay flips to DTMF-only lock. He shouts over your voice until you hit the pound key calm chime to force his Bay Two confession.
  >
  > Betray Kai to Elena, and Line Three flashes urgent. Earn his trust instead, unlock seven-four-two-pound, and dial it into O-Zero for one of four endings.
  >
  > Hang up—and five seconds later, Twilio's Calls API rings you back.

---

### 1:35 – 2:15 · Hardcore Architecture Breakdown (40s)
- **Visual & Audio Direction:**
  - *1:35*: Cut to full-screen crisp vector diagram [`docs/architecture.svg`](architecture.svg). Highlight regions smoothly as narrated:
    - *1:35–1:48*: Highlight `01 Caller → 02 TwiML Gate → 03 ConversationRelay` (Deepgram `nova-3-general` STT + 4 `<Language>` ElevenLabs `flash_v2_5` voices).
    - *1:48–2:03*: Highlight `04 Autonomous State Machine ↔ 05 3-Tier LLM Failover` (`Gemini 2.5 Flash` zero thinking budget → `Groq Qwen` auto-failover → local guardrail + `SpokenStreamFilter`).
    - *2:03–2:15*: Highlight `06 Web Companion` (pre-warmed Deepgram Aura-2 64-entry LRU cache) & `07 Autonomous Outbound Callbacks` (rate-limited, E.164-guarded Twilio Calls REST API).
- **Voiceover (~94 words · ~40s):**
  > Here's how it works under the hood.
  >
  > PSTN calls and Twilio Voice SDK browser handsets hit our signature-verified Express TwiML router and open a ConversationRelay WebSocket—pairing Deepgram Nova-3 transcription with four ElevenLabs Flash v2.5 voices.
  >
  > Every turn routes through our multi-persona state machine into a three-tier streaming pipeline: Gemini 2.5 Flash with zero thinking budget for sub-two-second latency, automatic failover to Groq Qwen on rate limits or timeouts, and a deterministic fallback.
  >
  > A live stream filter strips Markdown while applying state deltas—synced to a pre-warmed Deepgram Aura-2 console and guarded Twilio Outbound Callbacks.

---

### 2:15 – 2:35 · Judge Direct-Dial Call to Action & Outro (20s)
- **Visual & Audio Direction:**
  - *2:15*: Station 9 dark-emerald/amber end card:
    - Glowing amber hotline: **`+1 (229) 321-5933`** (*"Call live right now"*)
    - Web Companion Console: **`https://midnight-46-250-171-153.sslip.io`**
    - Open-Source MIT Repo: **`github.com/breakneo/earn-twilio-midnight-switchboard`**
    - Footer: `Twilio Voice AI Hackathon · Track 2: The Voice-First NPC · hi@breakneo.cv`
  - *2:33*: CRT switchboard chime fade-out.
- **Voiceover (~43 words · ~18s):**
  > Try it yourself right now. Dial **`+1 (229) 321-5933`** from any phone, or launch the retro switchboard companion console in your browser.
  >
  > Midnight Switchboard is open source under the MIT license. Station Nine has thirteen minutes left. Who will you trust?

---

## Clean Voiceover-Only Master Transcript (For TTS / `.srt` Synthesis)

> Ready to feed directly into `gemini-3.8-flash-lite-tts` (`279 words` at `~140 WPM` ≈ `2:00` voiceover + `~34s` live call clips = **`2:34`** total).

```text
[0:00–0:08 LIVE CALL CLIP (6–8s): Dr. Vance greeting + live barge-in]

That's a live phone call—not a chatbot. Welcome to Midnight Switchboard, powered by Twilio ConversationRelay.

Thirteen minutes before Y2K, subsea Station Nine seals under lockdown. You're the sole switchboard operator on duty.

[0:21–0:25 LIVE CALL CLIP (3.5s): DTMF 2 -> Elena Rostova]

Press DTMF one through four—or say "switch to line three"—to hot-patch between four autonomous callers on one unbroken call.

[0:31–0:39 LIVE CALL CLIP (7s): DTMF 3 -> Kai Mercer; DTMF 4 -> O-0 Core]

Each keypress fires a ConversationRelay language frame, swapping neural voices, accents, and private trunk memories in milliseconds.

Telephony primitives aren't just transport—they're the game mechanics. Push Dr. Vance past eighty percent panic, and ConversationRelay flips to DTMF-only lock. He shouts over your voice until you hit the pound key calm chime to force his Bay Two confession.

[0:56–1:04 LIVE CALL CLIP (8s): Vance voice-lock shout -> # calm chime confession]

Betray Kai to Elena, and Line Three flashes urgent. Earn his trust instead, unlock seven-four-two-pound, and dial it into O-Zero for one of four endings.

Hang up—and five seconds later, Twilio's Calls API rings you back.

[1:29–1:34 LIVE CALL CLIP (5s): Incoming Twilio outbound callback from Kai]

Here's how it works under the hood. PSTN calls and Twilio Voice SDK browser handsets hit our signature-verified Express TwiML router and open a ConversationRelay WebSocket—pairing Deepgram Nova-3 transcription with four ElevenLabs Flash v2.5 voices.

Every turn routes through our multi-persona state machine into a three-tier streaming pipeline: Gemini 2.5 Flash with zero thinking budget for sub-two-second latency, automatic failover to Groq Qwen on rate limits or timeouts, and a deterministic fallback.

A live stream filter strips Markdown while applying state deltas—synced to a pre-warmed Deepgram Aura-2 console and guarded Twilio Outbound Callbacks.

Try it yourself right now. Dial plus-one, two-two-nine, three-two-one, five-nine-three-three from any phone, or launch the retro switchboard companion console in your browser.

Midnight Switchboard is open source under the MIT license. Station Nine has thirteen minutes left. Who will you trust?
```
