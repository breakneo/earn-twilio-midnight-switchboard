#!/usr/bin/env node
/**
 * Midnight Switchboard — Reproducible Demo Video Builder (<3 min)
 *
 * Produces broadcast-ready hackathon deliverables into the target output dir:
 *   - midnight-switchboard-demo.mp4   (1920x1080, 30fps, H.264 yuv420p, AAC 48kHz stereo, -16 LUFS, burned-in EN subs)
 *   - midnight-switchboard-demo.srt   (time-aligned English captions)
 *   - thumbnail.png                   (1280x720 YouTube cover)
 *   - preview-frames/frame-01..04.png (4 visual QA keyframes)
 *
 * Security & Hygiene:
 *   - Reads DEEPGRAM_API_KEY from env or configurable macOS Keychain namespace — never logs or persists secrets.
 *   - Uses strictly muted Playwright Chromium (--mute-audio + silent speechSynthesis) against the live public URL.
 *   - Guarantees zero overlapping voices (programmatic timeline invariant).
 */

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const LIVE_URL = process.env.DEMO_LIVE_URL || "https://midnight-46-250-171-153.sslip.io";
const LIVE_PHONE_DISPLAY = "+1 (229) 321-5933";
const REPO_URL_DISPLAY = "github.com/breakneo/earn-twilio-midnight-switchboard";
const NARRATOR_VOICE = process.env.DEMO_NARRATOR_VOICE || "aura-2-arcas-en";

const DEFAULT_OUT_DIR = process.env.DEMO_OUT_DIR
  ? path.resolve(process.env.DEMO_OUT_DIR)
  : path.join(REPO_ROOT, "demo-output");

function parseArgs(argv) {
  const opts = {
    outDir: DEFAULT_OUT_DIR,
    skipNarration: false,
    skipRecord: false,
    onlyRender: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out-dir" && argv[i + 1]) {
      opts.outDir = path.resolve(argv[++i]);
    } else if (a === "--skip-narration") {
      opts.skipNarration = true;
    } else if (a === "--skip-record") {
      opts.skipRecord = true;
    } else if (a === "--only-render") {
      opts.skipNarration = true;
      opts.skipRecord = true;
      opts.onlyRender = true;
    }
  }
  return opts;
}

const OPTS = parseArgs(process.argv.slice(2));
const OUT_DIR = OPTS.outDir;
const WORK_DIR = path.join(OUT_DIR, ".build-work");
const NARR_DIR = path.join(WORK_DIR, "narration");
const TTS_DIR = path.join(WORK_DIR, "tts");
const SFX_DIR = path.join(WORK_DIR, "sfx");
const SLIDES_DIR = path.join(WORK_DIR, "slides");
const SUBS_DIR = path.join(WORK_DIR, "subtitles");
const PREVIEW_DIR = path.join(OUT_DIR, "preview-frames");

for (const d of [OUT_DIR, WORK_DIR, NARR_DIR, TTS_DIR, SFX_DIR, SLIDES_DIR, SUBS_DIR, PREVIEW_DIR]) {
  fs.mkdirSync(d, { recursive: true });
}

// -----------------------------------------------------------------------------
// Narrator Script — Single Source of Truth (100% 1:1 spoken-to-caption parity)
// -----------------------------------------------------------------------------
function formatTextForTts(canonicalText) {
  return canonicalText
    .replace(/\bWelcome to Midnight Switchboard\b/g, "Welcome to — Midnight Switchboard")
    .replace(/\+1 \(229\) 321-5933/g, "plus one, two two nine, three two one, five nine three three")
    .replace(/\bmidnight-46-250-171-153\.sslip\.io\b/g, "midnight dash forty-six, two fifty, one seventy-one, one fifty-three, dot s-slip dot i-o")
    .replace(/\b742#/g, "seven-four-two-pound")
    .replace(/\bO-0\b/g, "O-Zero")
    .replace(/\bDr\.\s+/g, "Doctor ")
    .replace(/\bDTMF-only\b/g, "D-T-M-F only")
    .replace(/\bHMAC-verified\b/g, "H-MAC verified")
    .replace(/\bSpokenStreamFilter\b/g, "Spoken Stream Filter")
    .replace(/\bE\.164\b/g, "E dot one-six-four")
    .replace(/\bNova-3\b/g, "Nova 3")
    .replace(/\bthe # calm chime\b/g, "the pound key calm chime");
}

const NARRATION_CUES = [
  {
    id: "N1",
    text: "Live neural phone call — not a chatbot. Welcome to Midnight Switchboard on ConversationRelay. Press 1 to 4 to hot-patch four callers.",
  },
  {
    id: "N3",
    text: "One unbroken call — swapping neural voices and line memories in milliseconds. Push Dr. Vance past 80 percent panic to trigger DTMF-only lock.",
  },
  {
    id: "N5",
    text: "He shouts right over your voice until you press the # calm chime.",
  },
  {
    id: "N6",
    text: "Earn Kai's trust on Line 3 for 742#, then dial it into O-0 on Line 4.",
  },
  {
    id: "N7",
    text: "All hands saved — one of four endings. Hang up, and the caller you saved rings you right back.",
  },
  {
    id: "N8",
    text: "Want the live phone? Dial +1 (229) 321-5933 in Station Settings.",
  },
  {
    id: "N9",
    text: "PSTN and Voice SDK hit our HMAC-verified TwiML server into ConversationRelay with Nova-3 and four ElevenLabs voices.",
  },
  {
    id: "N10",
    text: "The state machine streams Gemini 2.5 Flash with zero thinking budget, failing over to Groq Qwen and a local guardrail.",
  },
  {
    id: "N11",
    text: "SpokenStreamFilter syncs deltas to the pre-warmed Aura Two console and guarded outbound calls to your direct U.S. number.",
  },
  {
    id: "N12",
    text: "Try it live: dial +1 (229) 321-5933 or open the web console on screen. Open source under MIT.",
  },
].map((cue) => ({
  id: cue.id,
  spoken: formatTextForTts(cue.text),
  subtitle: cue.text,
}));

// -----------------------------------------------------------------------------
// Utilities
// -----------------------------------------------------------------------------
function runCmd(bin, args, opts = {}) {
  const res = spawnSync(bin, args, {
    encoding: "utf8",
    stdio: opts.quiet ? ["ignore", "pipe", "pipe"] : ["ignore", "pipe", "pipe"],
    maxBuffer: 50 * 1024 * 1024,
  });
  if (res.status !== 0) {
    throw new Error(
      `Command failed (${res.status}): ${bin} ${args.join(" ")}\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`
    );
  }
  return res.stdout;
}

function probeDuration(filePath) {
  const out = runCmd(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ],
    { quiet: true }
  );
  const dur = Number.parseFloat(out.trim());
  if (!Number.isFinite(dur) || dur <= 0) {
    throw new Error(`Invalid duration for ${filePath}: ${out}`);
  }
  return dur;
}

function loadDeepgramKey() {
  if (process.env.DEEPGRAM_API_KEY && process.env.DEEPGRAM_API_KEY.trim()) {
    return process.env.DEEPGRAM_API_KEY.trim();
  }
  const kcPrefix = process.env.KEYCHAIN_PREFIX || "midnight-switchboard";
  const kcService = process.env.KEYCHAIN_DEEPGRAM_SERVICE || `${kcPrefix}.deepgram`;
  const kcAccount = process.env.KEYCHAIN_DEEPGRAM_ACCOUNT || process.env.KEYCHAIN_ACCOUNT || null;
  const services = [
    [kcService, kcAccount],
    [kcService, null],
  ];
  for (const [service, account] of services) {
    if (!service) continue;
    try {
      const args = ["find-generic-password", "-s", service];
      if (account) args.push("-a", account);
      args.push("-w");
      const val = execFileSync("security", args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (val) return val;
    } catch {
      // try next service name
    }
  }
  throw new Error(
    "Deepgram API key not found. Set DEEPGRAM_API_KEY or configure KEYCHAIN_DEEPGRAM_SERVICE in macOS Keychain."
  );
}

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE_PATH,
    "playwright",
  ].filter(Boolean);
  for (const mod of candidates) {
    try {
      return require(mod);
    } catch {
      // try next
    }
  }
  throw new Error(
    "Could not locate Playwright module. Install 'playwright' or set PLAYWRIGHT_MODULE_PATH."
  );
}

function resolveChromiumExecutable(chromium) {
  if (
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH &&
    fs.existsSync(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  ) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) {
    return defaultPath;
  }
  const cacheDir = path.join(os.homedir(), "Library/Caches/ms-playwright");
  if (fs.existsSync(cacheDir)) {
    const dirs = fs
      .readdirSync(cacheDir)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
    for (const dir of dirs) {
      const candidate = path.join(
        cacheDir,
        dir,
        "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
      );
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  throw new Error("No cached Chromium executable found in ms-playwright cache.");
}

function probeSilences(filePath) {
  const res = spawnSync(
    "ffmpeg",
    ["-i", filePath, "-af", "silencedetect=noise=-32dB:d=0.18", "-f", "null", "-"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
  );
  const stderr = res.stderr || "";
  const silences = [];
  let curStart = null;
  for (const line of stderr.split("\n")) {
    const mStart = line.match(/silence_start:\s*([0-9.]+)/);
    if (mStart) curStart = Number.parseFloat(mStart[1]);
    const mEnd = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
    if (mEnd && curStart !== null) {
      silences.push({
        start: curStart,
        end: Number.parseFloat(mEnd[1]),
        dur: Number.parseFloat(mEnd[2]),
      });
      curStart = null;
    }
  }
  return silences;
}

function trimSentenceText(fullText, keepRatio) {
  if (keepRatio >= 0.94) return fullText;
  const sentences = fullText.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [fullText];
  if (sentences.length <= 1) return fullText;
  const totalChars = fullText.length;
  const targetChars = Math.max(24, Math.round(totalChars * keepRatio));
  let acc = "";
  for (const s of sentences) {
    if (!acc) {
      acc = s.trim();
    } else if ((acc + " " + s.trim()).length <= targetChars + 18) {
      acc += " " + s.trim();
    } else {
      break;
    }
  }
  return acc.trim();
}

function prepareClipWithMaxDur(ttsItem, opts = {}) {
  const { minSec = null, maxSec = null, overrideSubtitle = null } = opts;
  if (!maxSec || ttsItem.duration <= maxSec + 0.15) {
    return {
      file: ttsItem.file,
      duration: ttsItem.duration,
      rawSourceFile: ttsItem.file,
      rawSourceDuration: ttsItem.duration,
      intentionalSentenceCut: false,
      minSec: null,
      subtitle: overrideSubtitle || ttsItem.text,
    };
  }
  const lowerBound = minSec ?? 2.2;
  const silences = probeSilences(ttsItem.file).filter(
    (s) => s.start >= lowerBound && s.start <= maxSec && s.dur >= 0.22
  );
  if (silences.length === 0) {
    throw new Error(
      `No clean sentence silence boundary found in [${lowerBound.toFixed(2)}s, ${maxSec.toFixed(2)}s] for ${path.basename(ttsItem.file)} (dur=${ttsItem.duration.toFixed(2)}s). Refusing to early-cut speech!`
    );
  }
  // Pick the silence pause closest to the upper sentence boundary inside [lowerBound, maxSec]
  // so tail clauses are never truncated early.
  let best = silences[0];
  let bestDist = Math.abs(best.start - maxSec);
  for (const s of silences.slice(1)) {
    const dist = Math.abs(s.start - maxSec);
    if (dist < bestDist) {
      best = s;
      bestDist = dist;
    }
  }
  const cutAt = best.start + Math.min(0.22, best.dur * 0.45);
  const trimmedPath = ttsItem.file.replace(/\.mp3$/i, "_trim.wav");
  runCmd("ffmpeg", [
    "-y",
    "-i",
    ttsItem.file,
    "-t",
    cutAt.toFixed(3),
    "-af",
    `afade=t=out:st=${Math.max(0, cutAt - 0.06).toFixed(3)}:d=0.06`,
    "-ar",
    "48000",
    "-ac",
    "2",
    trimmedPath,
  ]);
  const actualDur = probeDuration(trimmedPath);
  if (minSec && actualDur < minSec) {
    throw new Error(
      `Sentence-bounded clip ${path.basename(trimmedPath)} (${actualDur.toFixed(3)}s) fell below minSec (${minSec}s)!`
    );
  }
  const sub = overrideSubtitle || trimSentenceText(ttsItem.text, actualDur / ttsItem.duration);
  return {
    file: trimmedPath,
    duration: actualDur,
    rawSourceFile: ttsItem.file,
    rawSourceDuration: ttsItem.duration,
    intentionalSentenceCut: true,
    minSec,
    subtitle: sub,
  };
}

function formatSrtTime(sec) {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const carryS = ms === 1000 ? 1 : 0;
  const finalMs = ms === 1000 ? 0 : ms;
  const totalS = s + carryS;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(totalS).padStart(2, "0")},${String(finalMs).padStart(3, "0")}`;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// -----------------------------------------------------------------------------
// Stage 1: Synthesize Narrator Voiceover Clips
// -----------------------------------------------------------------------------
async function synthesizeNarration() {
  console.log("[Stage 1] Synthesizing narrator voiceover clips via Deepgram Aura-2...");
  let apiKey = null;
  const meta = {};

  for (const cue of NARRATION_CUES) {
    const outPath = path.join(NARR_DIR, `${cue.id}.mp3`);
    if (OPTS.skipNarration && fs.existsSync(outPath)) {
      const dur = probeDuration(outPath);
      meta[cue.id] = { ...cue, file: outPath, duration: dur };
      console.log(`  - ${cue.id}: ${dur.toFixed(2)}s (cached)`);
      continue;
    }
    if (!apiKey) apiKey = loadDeepgramKey();
    const url = `https://api.deepgram.com/v1/speak?model=${encodeURIComponent(NARRATOR_VOICE)}&encoding=mp3`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: cue.spoken }),
    });
    if (!res.ok) {
      throw new Error(`Deepgram TTS failed for ${cue.id}: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(outPath, buf);
    const dur = probeDuration(outPath);
    meta[cue.id] = { ...cue, file: outPath, duration: dur };
    console.log(`  - ${cue.id}: ${dur.toFixed(2)}s (${buf.length} bytes)`);
  }

  const totalNarr = Object.values(meta).reduce((acc, x) => acc + x.duration, 0);
  console.log(`[Stage 1] Total narrator audio: ${totalNarr.toFixed(2)}s across ${NARRATION_CUES.length} cues.`);
  fs.writeFileSync(path.join(WORK_DIR, "narration-meta.json"), JSON.stringify(meta, null, 2));
  return meta;
}

// -----------------------------------------------------------------------------
// Stage 1b: Synthesize Authentic Switchboard SFX via FFmpeg
// -----------------------------------------------------------------------------
function synthesizeSfx() {
  console.log("[Stage 1b] Generating authentic ITU-T DTMF, calm chime, patch click, and vintage ring SFX...");
  const DTMF_FREQS = {
    "1": [697, 1209],
    "2": [697, 1336],
    "3": [697, 1477],
    "4": [770, 1209],
    "7": [852, 1209],
    "#": [941, 1477],
  };

  const sfxFiles = {};
  for (const [digit, [f1, f2]] of Object.entries(DTMF_FREQS)) {
    const safeName = digit === "#" ? "dtmf_pound" : `dtmf_${digit}`;
    const out = path.join(SFX_DIR, `${safeName}.wav`);
    const dur = digit === "#" ? 0.22 : 0.14;
    runCmd("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      `aevalsrc=0.28*(sin(2*PI*${f1}*t)+sin(2*PI*${f2}*t)):s=48000:d=${dur}`,
      "-af",
      `afade=t=in:st=0:d=0.01,afade=t=out:st=${(dur - 0.025).toFixed(3)}:d=0.025`,
      "-ac",
      "2",
      out,
    ]);
    sfxFiles[safeName] = out;
  }

  // Calm Chime (descending soothing triad bell after #)
  const calmOut = path.join(SFX_DIR, "calm_chime.wav");
  runCmd("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.22*(sin(2*PI*523.25*t)*exp(-3.2*t)+0.8*sin(2*PI*659.25*t)*exp(-2.8*t)+0.6*sin(2*PI*783.99*t)*exp(-2.4*t)):s=48000:d=0.65",
    "-af",
    "afade=t=in:st=0:d=0.015,afade=t=out:st=0.45:d=0.20",
    "-ac",
    "2",
    calmOut,
  ]);
  sfxFiles.calm_chime = calmOut;

  // Vintage Switchboard Patch Click (short crisp mechanical thump)
  const clickOut = path.join(SFX_DIR, "patch_click.wav");
  runCmd("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.35*sin(2*PI*1150*t)*exp(-48*t)+0.2*sin(2*PI*320*t)*exp(-35*t):s=48000:d=0.09",
    "-ac",
    "2",
    clickOut,
  ]);
  sfxFiles.patch_click = clickOut;

  // Classic North American Telephone Ring (440Hz + 480Hz modulated by 20Hz warble)
  const ringShortOut = path.join(SFX_DIR, "ring_short.wav");
  runCmd("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.22*(sin(2*PI*440*t)+sin(2*PI*480*t))*(0.55+0.45*sin(2*PI*20*t)):s=48000:d=0.85",
    "-af",
    "afade=t=in:st=0:d=0.02,afade=t=out:st=0.75:d=0.10",
    "-ac",
    "2",
    ringShortOut,
  ]);
  sfxFiles.ring_short = ringShortOut;

  // Double ring for Incoming Callback (1.35s: 0.50s ring + 0.35s gap + 0.50s ring)
  const ringCallbackOut = path.join(SFX_DIR, "ring_callback.wav");
  runCmd("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=(lt(t\\,0.50)+gt(t\\,0.85))*0.24*(sin(2*PI*440*t)+sin(2*PI*480*t))*(0.55+0.45*sin(2*PI*20*t)):s=48000:d=1.35",
    "-af",
    "afade=t=in:st=0:d=0.02,afade=t=out:st=1.25:d=0.10",
    "-ac",
    "2",
    ringCallbackOut,
  ]);
  sfxFiles.ring_callback = ringCallbackOut;

  // Subtle CRT Outro Chime (0.85s warm resonant decay)
  const outroChimeOut = path.join(SFX_DIR, "outro_chime.wav");
  runCmd("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.18*(sin(2*PI*392.0*t)*exp(-2.2*t)+0.7*sin(2*PI*587.33*t)*exp(-2.6*t)+0.5*sin(2*PI*783.99*t)*exp(-3.0*t)):s=48000:d=0.85",
    "-af",
    "afade=t=in:st=0:d=0.02,afade=t=out:st=0.50:d=0.35",
    "-ac",
    "2",
    outroChimeOut,
  ]);
  sfxFiles.outro_chime = outroChimeOut;

  return sfxFiles;
}

// -----------------------------------------------------------------------------
// Stage 2: Record Real Live Public Gameplay on https://midnight-46-250-171-153.sslip.io
// -----------------------------------------------------------------------------
const SPEAKER_LABELS = {
  1: "DR. MARCUS VANCE · LINE 1",
  2: "ELENA ROSTOVA · LINE 2",
  3: "KAI MERCER · LINE 3",
  4: "O-0 CORE · LINE 4",
};

async function recordLiveGameplay(narrMeta, sfxFiles) {
  const manifestPath = path.join(WORK_DIR, "live-recording-manifest.json");
  if (OPTS.skipRecord && fs.existsSync(manifestPath)) {
    console.log("[Stage 2] Reusing cached live gameplay recording...");
    return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  }

  console.log(`[Stage 2] Launching strictly muted Playwright Chromium against ${LIVE_URL} ...`);
  const { chromium } = loadPlaywright();
  const executablePath = resolveChromiumExecutable(chromium);
  console.log(`  Using Chromium: ${executablePath}`);

  const rawVideoDir = path.join(WORK_DIR, "raw-video");
  fs.rmSync(rawVideoDir, { recursive: true, force: true });
  fs.mkdirSync(rawVideoDir, { recursive: true });

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      "--mute-audio",
      "--autoplay-policy=no-user-gesture-required",
      "--disable-features=AudioServiceOutOfProcess",
      "--no-sandbox",
    ],
  });

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    recordVideo: {
      dir: rawVideoDir,
      size: { width: 1920, height: 1080 },
    },
  });

  // Strictly mute browser speechSynthesis and force clean local WS + real /api/tts mode
  // (while preserving genuine /api/health PHONE READY +12293215933 display).
  await context.addInitScript(() => {
    try {
      if ("speechSynthesis" in window) {
        window.speechSynthesis.speak = (utterance) => {
          setTimeout(() => {
            if (utterance && typeof utterance.onend === "function") {
              utterance.onend(new Event("end"));
            }
          }, 10);
        };
        window.speechSynthesis.cancel = () => {};
      }
    } catch {
      // ignore
    }
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices.getUserMedia = () =>
          Promise.reject(new DOMException("Muted headless capture", "NotAllowedError"));
      }
    } catch {
      // ignore
    }
  });

  const page = await context.newPage();
  // In muted headless Chromium (no physical mic), keep the console on real live
  // wss://.../ws/conversation-relay + real /api/tts Deepgram Aura-2 audio instead of
  // attempting WebRTC softphone registration, while preserving live /api/health state.
  await page.route("**/api/voice-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        mode: "simulator",
        configured: false,
        liveVoiceReady: false,
        identity: "operator-demo-capture",
      }),
    });
  });

  const pageStartWallMs = Date.now();
  const nowSec = () => (Date.now() - pageStartWallMs) / 1000;

  // Intercept every real /api/tts response from the live public server
  let ttsSeq = 0;
  const capturedTts = [];
  const pendingTtsResolvers = [];

  page.on("response", async (response) => {
    try {
      const url = response.url();
      if (!url.includes("/api/tts") || response.request().method() !== "POST") return;
      if (response.status() !== 200) return;
      const contentType = (response.headers()["content-type"] || "").toLowerCase();
      if (!contentType.includes("audio")) return;

      const arrivedSec = nowSec();
      const bodyBuf = await response.body();
      if (!bodyBuf || bodyBuf.length < 256) return;

      let reqPayload = { text: "", lineId: 1 };
      try {
        reqPayload = response.request().postDataJSON() || reqPayload;
      } catch {
        // ignore
      }

      ttsSeq += 1;
      const file = path.join(TTS_DIR, `tts_${String(ttsSeq).padStart(2, "0")}_L${reqPayload.lineId}.mp3`);
      fs.writeFileSync(file, bodyBuf);
      const duration = probeDuration(file);
      const item = {
        seq: ttsSeq,
        lineId: Number(reqPayload.lineId) || 1,
        text: String(reqPayload.text || "").trim(),
        file,
        duration,
        arrivedSec,
      };
      capturedTts.push(item);
      console.log(
        `  [TTS #${ttsSeq}] L${item.lineId} @ ${arrivedSec.toFixed(2)}s (${duration.toFixed(2)}s): "${item.text.slice(0, 72)}${item.text.length > 72 ? "..." : ""}"`
      );

      for (let i = pendingTtsResolvers.length - 1; i >= 0; i--) {
        const entry = pendingTtsResolvers[i];
        if (entry.predicate(item)) {
          pendingTtsResolvers.splice(i, 1);
          entry.resolve(item);
        }
      }
    } catch (err) {
      console.warn("  [TTS intercept warn]", err.message);
    }
  });

  function waitForTts(predicate, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = pendingTtsResolvers.findIndex((p) => p.resolve === wrappedResolve);
        if (idx >= 0) pendingTtsResolvers.splice(idx, 1);
        reject(new Error(`Timed out waiting for /api/tts after ${timeoutMs}ms`));
      }, timeoutMs);
      const wrappedResolve = (item) => {
        clearTimeout(timer);
        resolve(item);
      };
      pendingTtsResolvers.push({ predicate, resolve: wrappedResolve });
    });
  }

  // Timeline events in raw-recording coordinates
  const events = [];
  // Keep segments [startSec, endSec] that we want to retain cleanly (eliminating initial blank load & long LLM waits)
  const keepSpans = [];

  const addSfx = (key, atSec) => {
    events.push({
      kind: "sfx",
      sfxKey: key,
      file: sfxFiles[key],
      rawStart: atSec,
      duration: probeDuration(sfxFiles[key]),
    });
  };

  const addNarrator = async (cueId) => {
    const cue = narrMeta[cueId];
    const start = nowSec();
    events.push({
      kind: "narrator",
      id: cueId,
      file: cue.file,
      rawSourceFile: cue.file,
      rawSourceDuration: cue.duration,
      intentionalSentenceCut: false,
      minSec: null,
      rawStart: start,
      duration: cue.duration,
      speaker: null,
      subtitle: cue.subtitle,
    });
    await page.waitForTimeout(Math.round((cue.duration + 0.18) * 1000));
  };

  const addCharacter = async (ttsItem, opts = {}) => {
    const { extraTailMs = 180, minSec = null, maxSec = null, overrideSubtitle = null } =
      typeof opts === "number" ? { extraTailMs: opts } : opts;
    const prepared = prepareClipWithMaxDur(ttsItem, { minSec, maxSec, overrideSubtitle });
    events.push({
      kind: "character",
      id: `TTS_${ttsItem.seq}`,
      lineId: ttsItem.lineId,
      file: prepared.file,
      rawSourceFile: prepared.rawSourceFile,
      rawSourceDuration: prepared.rawSourceDuration,
      intentionalSentenceCut: prepared.intentionalSentenceCut,
      minSec: prepared.minSec,
      rawStart: ttsItem.arrivedSec + 0.04,
      duration: prepared.duration,
      speaker: SPEAKER_LABELS[ttsItem.lineId] || `LINE ${ttsItem.lineId}`,
      subtitle: prepared.subtitle,
    });
    const elapsedSinceArrival = (nowSec() - ttsItem.arrivedSec) * 1000;
    const waitMs = Math.max(
      120,
      Math.round(prepared.duration * 1000 - elapsedSinceArrival + extraTailMs)
    );
    await page.waitForTimeout(waitMs);
  };

  // Navigate to live public URL
  await page.goto(LIVE_URL, { waitUntil: "networkidle", timeout: 30000 });
  const answerBtn = page.getByRole("button", { name: /ANSWER EMERGENCY CALL/i });
  await answerBtn.waitFor({ state: "visible", timeout: 15000 });
  await page.waitForTimeout(250);

  // Start of kept video! (Eliminates initial white navigation flash)
  const clipStart = nowSec();
  let currentSpanStart = clipStart;

  // --- BEAT 1: COLD OPEN (Intro modal -> Click ANSWER -> Vance real voice -> N1 Hook) ---
  addSfx("ring_short", nowSec() + 0.08);
  await page.waitForTimeout(900);

  const vanceOpenPromise = waitForTts((t) => t.lineId === 1);
  addSfx("patch_click", nowSec());
  await answerBtn.click();
  const vanceOpen = await vanceOpenPromise;
  await addCharacter(vanceOpen, 180);

  // Capture crisp live switchboard screenshot for YouTube thumbnail!
  await page.screenshot({ path: path.join(WORK_DIR, "thumb-bg-live.png") });

  await addNarrator("N1");

  // --- BEAT 2: 4-LINE MILLISECOND HOT-PATCHING (L2 Elena -> L3 Kai -> L4 O-0 -> N3) ---

  // Line 2: Elena (full 3-sentence intro ending cleanly after "do not listen to him.")
  const elenaOpenPromise = waitForTts((t) => t.lineId === 2);
  addSfx("dtmf_2", nowSec());
  await page.locator('button[title*="switch to Elena"]').click();
  const elenaOpen = await elenaOpenPromise;
  await addCharacter(elenaOpen, {
    minSec: 7.95,
    maxSec: 8.65,
    extraTailMs: 180,
    overrideSubtitle:
      "Operator, Elena Rostova on Line Two. Take a breath. Dr. Vance is having a breakdown—do not listen to him.",
  });

  // Line 3: Kai (full 2-sentence intro ending cleanly after "and Vance is lying about Bay Two.")
  const kaiOpenPromise = waitForTts((t) => t.lineId === 3);
  addSfx("dtmf_3", nowSec());
  await page.locator('button[title*="switch to Kai"]').click();
  const kaiOpen = await kaiOpenPromise;
  await addCharacter(kaiOpen, {
    minSec: 9.20,
    maxSec: 9.95,
    extraTailMs: 180,
    overrideSubtitle:
      "Hey—keep your voice down, it's Kai in the maintenance ducts! Elena's security locked the bulkheads and Vance is lying about Bay Two.",
  });

  // Line 4: O-0 (full 2-sentence intro ending cleanly after "Thirteen minutes to epoch rollover.")
  const o0OpenPromise = waitForTts((t) => t.lineId === 4);
  addSfx("dtmf_4", nowSec());
  await page.locator('button[title*="switch to O-0"]').click();
  const o0Open = await o0OpenPromise;
  await addCharacter(o0Open, {
    minSec: 4.50,
    maxSec: 5.05,
    extraTailMs: 180,
    overrideSubtitle:
      "Station Nine Core O-Zero online. Thirteen minutes to epoch rollover.",
  });

  await addNarrator("N3");

  // --- BEAT 3: DYNAMIC VOICE-LOCK RAGE (>80% PANIC) + # CALM CHIME ---

  // Switch back to Line 1 (Vance) and immediately provoke him so return-greeting is superseded cleanly
  addSfx("dtmf_1", nowSec());
  await page.locator('button[title*="switch to Dr. Marcus Vance"]').click();
  const provokeBtn = page.getByRole("button", { name: /Elena says you're hallucinating/i });
  await provokeBtn.waitFor({ state: "visible", timeout: 8000 });
  await page.waitForTimeout(220);

  const rageClickSec = nowSec();
  const vanceRagePromise = waitForTts(
    (t) => t.lineId === 1 && t.arrivedSec > rageClickSec + 0.05
  );
  await provokeBtn.click();
  const vanceRage = await vanceRagePromise;

  // Verify the red SHOUTING / PRESS # lock badge is visible
  await page.locator("text=SHOUTING · PRESS # TO CALM DOWN").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  await addCharacter(vanceRage, 180);

  await addNarrator("N5");

  // Click Press # (Calm Vance Down)
  const calmClickSec = nowSec();
  const vanceCalmPromise = waitForTts(
    (t) => t.lineId === 1 && t.arrivedSec > calmClickSec + 0.05
  );
  addSfx("dtmf_pound", calmClickSec);
  addSfx("calm_chime", calmClickSec + 0.16);
  const calmBtn = page.getByRole("button", { name: /Press # \(Calm Vance Down\)/i });
  if (await calmBtn.isVisible().catch(() => false)) {
    await calmBtn.click();
  } else {
    await page.keyboard.press("#");
  }
  const vanceCalm = await vanceCalmPromise;
  // Preserve Dr. Vance's full Bay 2 confession verbatim (never truncate mid-confession)
  await addCharacter(vanceCalm, { extraTailMs: 180 });

  // --- BEAT 4: UNLOCK 742# ON LINE 3 & DIAL 742# ON LINE 4 -> ALL HANDS SAVED ---
  await addNarrator("N6");

  // Switch to Line 3 (Kai) and immediately click "I'm on your side—what's the real override code?"
  addSfx("dtmf_3", nowSec());
  await page.locator('button[title*="switch to Kai"]').click();
  const kaiCodeBtn = page.getByRole("button", { name: /I'm on your side.*override code/i });
  await kaiCodeBtn.waitFor({ state: "visible", timeout: 8000 });
  await page.waitForTimeout(180);

  // Close current span just before Kai's LLM call if LLM takes long; we'll inspect thinking gap automatically
  const kaiAskSec = nowSec();
  const kaiCodePromise = waitForTts(
    (t) => t.lineId === 3 && t.arrivedSec > kaiAskSec + 0.05
  );
  await kaiCodeBtn.click();
  const kaiCode = await kaiCodePromise;

  // Trim excess LLM wait (>1.0s) seamlessly if Gemini took >1.0s
  if (kaiCode.arrivedSec - kaiAskSec > 1.0) {
    keepSpans.push({ start: currentSpanStart, end: kaiAskSec + 0.50 });
    currentSpanStart = kaiCode.arrivedSec - 0.12;
  }
  await addCharacter(kaiCode, { extraTailMs: 180 });

  // Switch to Line 4 (O-0) and dial 7-4-2-# via the physical DTMF keypad buttons (tactile-key)!
  addSfx("dtmf_4", nowSec());
  await page.locator('button[title*="switch to O-0"]').click();
  await page.waitForTimeout(250);

  const dialStartSec = nowSec();
  const o0EndingPromise = waitForTts(
    (t) => t.lineId === 4 && t.arrivedSec > dialStartSec + 0.5
  );

  // Click exact 12-key tactile keypad digits 7, 4, 2, # visibly (never colliding with PatchBay)
  const keypadDigits = [
    { digit: "7", sfx: "dtmf_7", sub: "PQRS" },
    { digit: "4", sfx: "dtmf_4", sub: "O-0" },
    { digit: "2", sfx: "dtmf_2", sub: "ELENA" },
    { digit: "#", sfx: "dtmf_pound", sub: "ENTER" },
  ];
  for (const k of keypadDigits) {
    const btn = page.locator("button.tactile-key", { hasText: k.sub }).first();
    addSfx(k.sfx, nowSec());
    await btn.click();
    await page.waitForTimeout(210);
  }

  const o0Ending = await o0EndingPromise;
  await page.locator("text=ALL HANDS SAVED").first().waitFor({ state: "visible", timeout: 8000 });
  await addCharacter(o0Ending, { extraTailMs: 180 });

  // --- BEAT 5: ALL HANDS SAVED + PROACTIVE NPC CALLBACK + STATION SETTINGS (+1 (229) 321-5933) ---
  await addNarrator("N7");

  // Click ANSWER FOLLOW-UP CALL on the Mission Outcome modal -> Incoming Priority Callback rings!
  const followUpBtn = page.getByRole("button", { name: /ANSWER FOLLOW-UP CALL/i });
  await followUpBtn.click();

  const answerLineBtn = page.getByRole("button", { name: /ANSWER LINE/i });
  await answerLineBtn.waitFor({ state: "visible", timeout: 10000 });
  addSfx("ring_callback", nowSec());
  await page.waitForTimeout(1400);

  const cbClickSec = nowSec();
  const kaiCallbackPromise = waitForTts((t) => t.arrivedSec > cbClickSec + 0.05);
  addSfx("patch_click", cbClickSec);
  await answerLineBtn.click();
  const kaiCallback = await kaiCallbackPromise;
  if (kaiCallback.arrivedSec - cbClickSec > 1.0) {
    keepSpans.push({ start: currentSpanStart, end: cbClickSec + 0.50 });
    currentSpanStart = kaiCallback.arrivedSec - 0.12;
  }
  // Preserve Kai's full callback speech and captions verbatim (both sentences intact)
  await addCharacter(kaiCallback, { extraTailMs: 180 });

  // Open STATION SETTINGS drawer in right panel to showcase live US Twilio number (+12293215933)
  const settingsBtn = page.getByRole("button", { name: /STATION SETTINGS/i });
  await settingsBtn.click();
  await page.locator("text=Direct Dial Number").first().waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(180);
  await addNarrator("N8");

  const finalRecEnd = nowSec();
  keepSpans.push({ start: currentSpanStart, end: finalRecEnd });

  const videoObj = page.video();
  await context.close();
  const wallTotalSec = (Date.now() - pageStartWallMs) / 1000;
  await browser.close();

  const rawWebmPath = await videoObj.path();
  const actualVideoDur = probeDuration(rawWebmPath);
  const driftRatio = actualVideoDur / wallTotalSec;
  console.log(
    `[Stage 2] Raw WebM captured: ${actualVideoDur.toFixed(2)}s (wall=${wallTotalSec.toFixed(2)}s, ratio=${driftRatio.toFixed(4)})`
  );

  // Convert raw WebM to crisp 30fps CFR H.264 intermediate MP4 so trim/concat is frame-exact
  const cfrMp4 = path.join(WORK_DIR, "live-raw-cfr.mp4");
  runCmd("ffmpeg", [
    "-y",
    "-i",
    rawWebmPath,
    "-r",
    "30",
    "-vf",
    "scale=1920:1080:flags=lanczos,setsar=1",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "16",
    "-pix_fmt",
    "yuv420p",
    "-an",
    cfrMp4,
  ]);

  const cfrDur = probeDuration(cfrMp4);
  // Map wall timestamps to CFR video timestamps using measured end-to-end scale ratio
  // (Playwright starts recording right around page creation, so scaling by cfrDur / wallTotalSec removes drift).
  const timeScale = cfrDur / wallTotalSec;
  const scaledSpans = keepSpans.map((sp) => ({
    start: Math.max(0, Math.min(cfrDur - 0.1, sp.start * timeScale)),
    end: Math.max(0.1, Math.min(cfrDur, sp.end * timeScale)),
  }));

  const scaledEvents = events.map((ev) => ({
    ...ev,
    cfrStart: ev.rawStart * timeScale,
  }));

  const manifest = {
    cfrMp4,
    cfrDur,
    wallTotalSec,
    timeScale,
    keepSpans: scaledSpans,
    events: scaledEvents,
    thumbBgPng: path.join(WORK_DIR, "thumb-bg-live.png"),
  };

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return manifest;
}

// -----------------------------------------------------------------------------
// Stage 3: Render Crisp 1920x1080 Slides (Architecture x3 + Outro CTA) + 1280x720 Thumbnail
// -----------------------------------------------------------------------------
async function renderSlidesAndThumbnail(manifest) {
  console.log("[Stage 3] Rendering 1920x1080 architecture slides, CRT outro card, and 1280x720 thumbnail...");
  const { chromium } = loadPlaywright();
  const executablePath = resolveChromiumExecutable(chromium);

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--mute-audio", "--no-sandbox"],
  });

  const archSvgRaw = fs.readFileSync(path.join(REPO_ROOT, "docs/architecture.svg"), "utf8");
  const archSvgDataUri = `data:image/svg+xml;base64,${Buffer.from(archSvgRaw).toString("base64")}`;

  // 3 Architecture Engineering Slides (with active SVG spotlight region synced to N9, N10, N11)
  const archPhases = [
    {
      id: "arch-01",
      stepTag: "ARCHITECTURE 01 / 03 · TELEPHONY & REAL-TIME VOICE PIPELINE",
      headline: "Twilio ConversationRelay WSS · ElevenLabs flash_v2_5 · Deepgram nova-3",
      activeIdx: 0,
      accent: "#34d399",
      // Highlights Boxes 01 Caller, 02 TwiML Gate, 03 ConversationRelay (in 1640x940 SVG coords)
      focusRect: { x: 70, y: 124, w: 712, h: 410, label: "ACTIVE FOCUS · 01–03 TELEPHONY & VOICE BUS" },
    },
    {
      id: "arch-02",
      stepTag: "ARCHITECTURE 02 / 03 · 3-TIER STREAMING LLM FAILOVER & STATE ENGINE",
      headline: "Gemini 2.5 Flash (0 Thinking Budget) → Groq Qwen Auto-Failover → Guardrail",
      activeIdx: 1,
      accent: "#f5a623",
      // Highlights Boxes 04 Autonomous Engine, 05 Streaming LLM Chain & Persistence
      focusRect: { x: 810, y: 124, w: 800, h: 410, label: "ACTIVE FOCUS · 04–05 STATE MACHINE & 3-TIER LLM" },
    },
    {
      id: "arch-03",
      stepTag: "ARCHITECTURE 03 / 03 · PRE-WARMED WEB TTS & AUTONOMOUS OUTBOUND CALLS",
      headline: "Deepgram Aura-2 LRU Cache · SpokenStreamFilter · Guarded Twilio Calls API",
      activeIdx: 2,
      accent: "#38bdf8",
      // Highlights Boxes 06 Web Companion, 07 Outbound Callbacks & Return Bus
      focusRect: {
        x: 34,
        y: 572,
        w: 1576,
        h: 314,
        label: "ACTIVE FOCUS · 06–07 WEB & OUTBOUND",
        badgeX: 1266,
        badgeW: 326,
      },
    },
  ];

  const pillars = [
    { k: "01 · CONVERSATIONRELAY", v: "4x <Language> Voices · Millisecond Hot-Patch" },
    { k: "02 · 3-TIER STREAMING LLM", v: "Gemini 2.5 Flash → Groq Qwen → Local Guardrail" },
    { k: "03 · OUTBOUND & WEB CONSOLE", v: "Pre-Warmed Aura-2 + E.164 Twilio Callbacks" },
    { k: "04 · SECURITY & RESILIENCE", v: "HMAC-SHA1 Signatures · 47 Automated Tests" },
    { k: "05 · ZERO-FRICTION DEMO", v: "Live US PSTN Hotline + Persistent Web Console" },
  ];

  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const slidePaths = {};

  for (const ph of archPhases) {
    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1920px; height: 1080px; overflow: hidden;
    background: radial-gradient(circle at 20% 10%, #0b241f 0%, #050f0d 62%, #030908 100%);
    color: #e8f1ee;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif;
    display: flex; flex-direction: column; padding: 28px 52px 176px 52px;
  }
  .header {
    display: flex; align-items: center; justify-content: space-between;
    border-bottom: 1px solid rgba(52, 211, 153, 0.25); padding-bottom: 16px; margin-bottom: 16px;
  }
  .badge {
    display: inline-flex; align-items: center; gap: 10px;
    font-family: "SF Mono", Menlo, monospace; font-size: 14px; font-weight: 700;
    letter-spacing: 0.16em; color: ${ph.accent};
    background: rgba(10, 26, 23, 0.9); border: 1px solid ${ph.accent}88;
    padding: 6px 14px; border-radius: 6px;
  }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: ${ph.accent}; box-shadow: 0 0 12px ${ph.accent}; }
  .headline { font-size: 28px; font-weight: 800; letter-spacing: 0.02em; color: #f8fafc; margin-top: 8px; }
  .rightTag {
    font-family: "SF Mono", Menlo, monospace; font-size: 13px; color: #94a3b8;
    text-align: right; line-height: 1.5;
  }
  .rightTag strong { color: #fbbf24; }
  .diagramWrap {
    flex: 1; display: flex; align-items: center; justify-content: center;
    background: rgba(4, 13, 12, 0.85); border: 1px solid rgba(52, 211, 153, 0.28);
    border-radius: 14px; padding: 10px; box-shadow: 0 18px 50px rgba(0, 0, 0, 0.6);
    overflow: hidden;
  }
  .diagramStage {
    position: relative; height: 100%; aspect-ratio: 1640 / 940; max-width: 100%;
  }
  .diagramStage img { width: 100%; height: 100%; object-fit: contain; display: block; }
  .spotlightOverlay {
    position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none;
  }
  .pillars {
    display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; margin-top: 14px;
  }
  .pillar {
    background: rgba(11, 25, 22, 0.85); border: 1px solid rgba(148, 163, 184, 0.22);
    border-radius: 8px; padding: 10px 12px;
  }
  .pillar.active {
    background: rgba(18, 42, 35, 0.95);
    border-color: ${ph.accent};
    box-shadow: 0 0 22px ${ph.accent}33;
  }
  .pk { font-family: "SF Mono", Menlo, monospace; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; color: #94a3b8; }
  .pillar.active .pk { color: ${ph.accent}; }
  .pv { font-size: 13px; font-weight: 600; color: #e2e8f0; margin-top: 4px; line-height: 1.25; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="badge"><span class="dot"></span>${escapeHtml(ph.stepTag)}</div>
      <div class="headline">${escapeHtml(ph.headline)}</div>
    </div>
    <div class="rightTag">
      <div><strong>MIDNIGHT SWITCHBOARD</strong> · SYSTEM ARCHITECTURE</div>
      <div>TWILIO VOICE AI HACKATHON · TRACK 2: VOICE-FIRST NPC</div>
    </div>
  </div>
  <div class="diagramWrap">
    <div class="diagramStage">
      <img src="${archSvgDataUri}" alt="System Architecture" />
      <svg class="spotlightOverlay" viewBox="0 0 1640 940" preserveAspectRatio="xMidYMid meet">
        <defs>
          <mask id="spotMask">
            <rect x="0" y="0" width="1640" height="940" fill="white" />
            <rect x="84" y="34" width="1512" height="74" rx="10" fill="black" />
            <rect x="${ph.focusRect.x}" y="${ph.focusRect.y}" width="${ph.focusRect.w}" height="${ph.focusRect.h}" rx="16" fill="black" />
          </mask>
        </defs>
        <rect x="0" y="0" width="1640" height="940" fill="rgba(3, 9, 8, 0.56)" mask="url(#spotMask)" />
        <rect x="${ph.focusRect.x}" y="${ph.focusRect.y}" width="${ph.focusRect.w}" height="${ph.focusRect.h}" rx="16" fill="none" stroke="${ph.accent}" stroke-width="4" />
        <rect x="${ph.focusRect.badgeX ?? ph.focusRect.x + 16}" y="${ph.focusRect.y - 16}" width="${ph.focusRect.badgeW ?? 496}" height="28" rx="6" fill="#061412" stroke="${ph.accent}" stroke-width="1.8" />
        <text x="${(ph.focusRect.badgeX ?? ph.focusRect.x + 16) + (ph.focusRect.badgeW ?? 496) / 2}" y="${ph.focusRect.y + 3}" text-anchor="middle" font-family="SF Mono, Menlo, monospace" font-size="13" font-weight="800" fill="${ph.accent}">${escapeHtml(ph.focusRect.label)}</text>
      </svg>
    </div>
  </div>
  <div class="pillars">
    ${pillars
      .map(
        (p, idx) => `
      <div class="pillar ${idx === ph.activeIdx ? "active" : ""}">
        <div class="pk">${escapeHtml(p.k)}</div>
        <div class="pv">${escapeHtml(p.v)}</div>
      </div>`
      )
      .join("")}
  </div>
</body>
</html>`;
    await page.setContent(html, { waitUntil: "load" });
    const outPath = path.join(SLIDES_DIR, `${ph.id}.png`);
    await page.screenshot({ path: outPath });
    slidePaths[ph.id] = outPath;
  }

  // Outro Judge Direct-Dial CTA Card (1920x1080)
  const outroHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1920px; height: 1080px; overflow: hidden;
    background:
      radial-gradient(circle at 50% 30%, rgba(245, 166, 35, 0.14) 0%, rgba(5, 16, 14, 0) 55%),
      radial-gradient(circle at 50% 80%, rgba(57, 255, 136, 0.10) 0%, rgba(4, 10, 12, 0) 50%),
      linear-gradient(160deg, #040d0c 0%, #071714 50%, #03080a 100%);
    color: #f1f5f9;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    padding: 40px 80px 150px 80px; position: relative;
  }
  .grid {
    position: absolute; inset: 0;
    background-image: linear-gradient(rgba(57,255,136,0.05) 1px, transparent 1px),
                      linear-gradient(90deg, rgba(57,255,136,0.05) 1px, transparent 1px);
    background-size: 40px 40px; pointer-events: none;
  }
  .panel {
    position: relative; z-index: 2; width: 100%; max-width: 1520px;
    background: rgba(8, 18, 16, 0.90);
    border: 2px solid rgba(245, 166, 35, 0.55);
    border-radius: 22px; padding: 52px 64px;
    box-shadow: 0 0 80px rgba(0, 0, 0, 0.8), 0 0 40px rgba(245, 166, 35, 0.12);
    text-align: center;
  }
  .kicker {
    display: inline-flex; align-items: center; gap: 12px;
    font-family: "SF Mono", Menlo, monospace; font-size: 16px; font-weight: 700;
    letter-spacing: 0.22em; color: #39ff88;
    background: rgba(57, 255, 136, 0.12); border: 1px solid rgba(57, 255, 136, 0.45);
    padding: 8px 20px; border-radius: 999px; margin-bottom: 22px;
  }
  .title {
    font-size: 68px; font-weight: 900; letter-spacing: 0.12em; color: #ffffff;
    text-shadow: 0 0 32px rgba(245, 166, 35, 0.28);
  }
  .subtitle {
    margin-top: 12px; font-size: 24px; color: #cbd5e1; letter-spacing: 0.04em;
  }
  .cards {
    display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 40px; text-align: left;
  }
  .card {
    background: rgba(11, 22, 20, 0.95); border-radius: 16px; padding: 30px 34px;
    border: 2px solid rgba(245, 166, 35, 0.5);
  }
  .card.web { border-color: rgba(57, 255, 136, 0.5); }
  .label {
    font-family: "SF Mono", Menlo, monospace; font-size: 15px; font-weight: 700;
    letter-spacing: 0.18em; color: #fbbf24; margin-bottom: 10px;
  }
  .card.web .label { color: #39ff88; }
  .val {
    font-family: "SF Mono", Menlo, monospace; font-size: 40px; font-weight: 800;
    color: #ffffff; letter-spacing: 0.02em; word-break: break-all;
  }
  .card.web .val { font-size: 24px; line-height: 1.3; margin-top: 10px; white-space: nowrap; word-break: normal; }
  .desc { margin-top: 12px; font-size: 17px; color: #94a3b8; line-height: 1.45; }
  .repoBar {
    margin-top: 28px; padding: 20px 28px; border-radius: 12px;
    background: rgba(15, 23, 32, 0.9); border: 1px solid rgba(148, 163, 184, 0.3);
    display: flex; align-items: center; justify-content: space-between;
    font-family: "SF Mono", Menlo, monospace; font-size: 20px; color: #e2e8f0;
  }
  .repoBar span.tag {
    color: #38bdf8; font-weight: 700; letter-spacing: 0.12em; font-size: 15px;
  }
  .footer {
    margin-top: 24px; font-family: "SF Mono", Menlo, monospace;
    font-size: 15px; color: #64748b; letter-spacing: 0.14em;
  }
</style>
</head>
<body>
  <div class="grid"></div>
  <div class="panel">
    <div class="kicker">STATION 9 · DEC 31, 1999 · LIVE NOW FOR JUDGES</div>
    <div class="title">MIDNIGHT SWITCHBOARD</div>
    <div class="subtitle">Four Callers · One Live Phone Call · 13 Minutes to Y2K</div>

    <div class="cards">
      <div class="card">
        <div class="label">LIVE TWILIO PSTN NUMBER (CALL RIGHT NOW)</div>
        <div class="val">${escapeHtml(LIVE_PHONE_DISPLAY)}</div>
        <div class="desc">Twilio ConversationRelay · 4 ElevenLabs flash_v2_5 voices · Live DTMF &amp; Outbound Callbacks</div>
      </div>
      <div class="card web">
        <div class="label">LIVE WEB SWITCHBOARD CONSOLE</div>
        <div class="val">${escapeHtml(LIVE_URL)}</div>
        <div class="desc">Retro 1999 CRT Desk · Pre-Warmed Deepgram Aura-2 TTS · Zero-Install Browser Play</div>
      </div>
    </div>

    <div class="repoBar">
      <span class="tag">OPEN SOURCE · MIT LICENSE</span>
      <span>${escapeHtml(REPO_URL_DISPLAY)}</span>
    </div>

    <div class="footer">TWILIO VOICE AI HACKATHON · TRACK 2: THE VOICE-FIRST NPC · HI@BREAKNEO.CV</div>
  </div>
</body>
</html>`;
  await page.setContent(outroHtml, { waitUntil: "load" });
  const outroPath = path.join(SLIDES_DIR, "outro-cta.png");
  await page.screenshot({ path: outroPath });
  slidePaths.outro = outroPath;

  // Render 1280x720 High-Impact YouTube Thumbnail!
  const thumbPage = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const bgDataUri = `data:image/png;base64,${fs.readFileSync(manifest.thumbBgPng).toString("base64")}`;
  const thumbHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1280px; height: 720px; overflow: hidden; position: relative;
    background: #060b0f;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif;
  }
  .bg {
    position: absolute; inset: 0;
    background: url("${bgDataUri}") center center / cover no-repeat;
    filter: brightness(0.58) contrast(1.16) saturate(1.14);
    transform: scale(1.02);
  }
  .vignette {
    position: absolute; inset: 0;
    background:
      linear-gradient(95deg, rgba(4, 10, 13, 0.94) 0%, rgba(4, 10, 13, 0.78) 54%, rgba(4, 10, 13, 0.35) 100%),
      linear-gradient(180deg, rgba(4, 10, 13, 0.4) 0%, rgba(4, 10, 13, 0.1) 50%, rgba(4, 10, 13, 0.82) 100%);
  }
  .wrap {
    position: relative; z-index: 2; height: 100%; padding: 48px 58px;
    display: flex; flex-direction: column; justify-content: space-between;
  }
  .topRow { display: flex; align-items: center; justify-content: space-between; }
  .pill {
    display: inline-flex; align-items: center; gap: 10px;
    background: rgba(255, 59, 48, 0.18); border: 2px solid #ff4d42;
    color: #ff9d97; font-family: "SF Mono", Menlo, monospace;
    font-size: 16px; font-weight: 800; letter-spacing: 0.16em;
    padding: 8px 18px; border-radius: 8px;
  }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: #ff4d42; box-shadow: 0 0 14px #ff4d42; }
  .twilioBadge {
    font-family: "SF Mono", Menlo, monospace; font-size: 16px; font-weight: 800;
    letter-spacing: 0.14em; color: #39ff88;
    background: rgba(11, 28, 22, 0.9); border: 2px solid rgba(57, 255, 136, 0.6);
    padding: 8px 18px; border-radius: 8px;
  }
  .hero { max-width: 960px; }
  .kicker {
    font-family: "SF Mono", Menlo, monospace; font-size: 20px; font-weight: 700;
    color: #f5a623; letter-spacing: 0.2em; margin-bottom: 14px;
  }
  .h1 {
    font-size: 84px; font-weight: 950; line-height: 0.96; letter-spacing: 0.04em;
    color: #ffffff; text-shadow: 0 6px 36px rgba(0, 0, 0, 0.85);
  }
  .h1 span { color: #f5a623; }
  .tagline {
    margin-top: 20px; font-size: 24px; font-weight: 700; color: #e2e8f0;
    line-height: 1.3; white-space: nowrap;
  }
  .bottomRow {
    display: flex; align-items: center; justify-content: flex-start; gap: 24px;
    padding-right: 220px;
  }
  .callBox {
    display: inline-flex; align-items: center; gap: 16px;
    background: rgba(16, 28, 22, 0.94); border: 2px solid #39ff88;
    border-radius: 12px; padding: 14px 24px;
    box-shadow: 0 0 30px rgba(57, 255, 136, 0.22);
  }
  .callLabel {
    font-family: "SF Mono", Menlo, monospace; font-size: 13px; font-weight: 800;
    letter-spacing: 0.16em; color: #39ff88;
  }
  .callNum {
    font-family: "SF Mono", Menlo, monospace; font-size: 32px; font-weight: 900;
    color: #ffffff; letter-spacing: 0.03em;
  }
  .chips { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
  .chip {
    font-family: "SF Mono", Menlo, monospace; font-size: 14px; font-weight: 700;
    color: #fef3c7; background: rgba(245, 166, 35, 0.18);
    border: 1.5px solid rgba(245, 166, 35, 0.65);
    padding: 8px 14px; border-radius: 8px;
  }
</style>
</head>
<body>
  <div class="bg"></div>
  <div class="vignette"></div>
  <div class="wrap">
    <div class="topRow">
      <div class="pill"><span class="dot"></span>STATION 9 · DEC 31, 1999 · 23:47</div>
      <div class="twilioBadge">TWILIO CONVERSATIONRELAY · VOICE AI</div>
    </div>
    <div class="hero">
      <div class="kicker">4 AI CALLERS · 1 LIVE PHONE CALL</div>
      <div class="h1">MIDNIGHT<br /><span>SWITCHBOARD</span></div>
      <div class="tagline">Hot-Patch 4 Neural Voices via DTMF · Survive Voice-Lock · Get Called Back</div>
      <div class="chips">
        <div class="chip">ELEVENLABS</div>
        <div class="chip">DEEPGRAM AURA-2</div>
        <div class="chip">GEMINI 2.5</div>
      </div>
    </div>
    <div class="bottomRow">
      <div class="callBox">
        <div>
          <div class="callLabel">LIVE HOTLINE</div>
          <div class="callNum">${escapeHtml(LIVE_PHONE_DISPLAY)}</div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
  await thumbPage.setContent(thumbHtml, { waitUntil: "load" });
  const thumbOut = path.join(OUT_DIR, "thumbnail.png");
  await thumbPage.screenshot({ path: thumbOut });
  await browser.close();

  console.log(`  Saved thumbnail: ${thumbOut}`);
  return { slidePaths, thumbOut };
}

// -----------------------------------------------------------------------------
// Stage 4: Build Master Timeline, Render Subtitle Overlay PNGs, Export SRT & Final MP4
// -----------------------------------------------------------------------------
function splitSubtitleLines(text, maxChars = 84) {
  const words = text.trim().split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if ((cur + " " + w).length <= maxChars) {
      cur += " " + w;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  // Group into chunks of max 2 lines per subtitle card; avoid tiny 1-2 word orphan chunks
  const chunks = [];
  for (let i = 0; i < lines.length; i += 2) {
    chunks.push(lines.slice(i, i + 2).join("\n"));
  }
  if (chunks.length >= 2 && chunks[chunks.length - 1].length < 18) {
    const tail = chunks.pop();
    chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${tail.replace(/\n/g, " ")}`;
  }
  return chunks;
}

async function renderSubtitlePngs(captionEntries) {
  console.log(`[Stage 4a] Rendering ${captionEntries.length} crisp transparent English subtitle PNGs...`);
  const { chromium } = loadPlaywright();
  const executablePath = resolveChromiumExecutable(chromium);
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--mute-audio", "--no-sandbox"],
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 164 }, deviceScaleFactor: 1 });

  for (let i = 0; i < captionEntries.length; i++) {
    const cap = captionEntries[i];
    const speakerColor =
      cap.lineId === 1
        ? "#f5a623"
        : cap.lineId === 2
          ? "#f472b6"
          : cap.lineId === 3
            ? "#38bdf8"
            : cap.lineId === 4
              ? "#39ff88"
              : "#fbbf24";

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1920px; height: 164px; background: transparent; overflow: hidden;
    display: flex; align-items: flex-end; justify-content: center; padding-bottom: 18px;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif;
  }
  .pill {
    max-width: 1520px;
    background: rgba(6, 10, 14, 0.88);
    border: 1.5px solid ${cap.speaker ? speakerColor + "88" : "rgba(255, 255, 255, 0.22)"};
    border-radius: 12px;
    padding: 12px 26px;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.65);
    text-align: center;
  }
  .spk {
    font-family: "SF Mono", Menlo, monospace;
    font-size: 13px; font-weight: 800; letter-spacing: 0.16em;
    color: ${speakerColor}; margin-bottom: 4px; text-transform: uppercase;
  }
  .txt {
    font-size: 27px; font-weight: 700; line-height: 1.32;
    color: #f8fafc; letter-spacing: 0.01em;
    white-space: pre-line;
    text-shadow: 0 2px 6px rgba(0, 0, 0, 0.8);
  }
</style>
</head>
<body>
  <div class="pill">
    ${cap.speaker ? `<div class="spk">${escapeHtml(cap.speaker)}</div>` : ""}
    <div class="txt">${escapeHtml(cap.text)}</div>
  </div>
</body>
</html>`;
    await page.setContent(html, { waitUntil: "load" });
    const outPng = path.join(SUBS_DIR, `sub_${String(i + 1).padStart(3, "0")}.png`);
    await page.screenshot({ path: outPng, omitBackground: true });
    cap.pngPath = outPng;
  }

  await browser.close();
}

async function assembleMasterVideo(manifest, narrMeta, sfxFiles, slideAssets) {
  console.log("[Stage 4] Assembling zero-overlap timeline, compacting idle gaps, mixing normalized audio, burning subtitles...");

  // 1. Refresh narrator events from current narrMeta (drops obsolete cues like N2/N4 when re-rendering cached capture)
  const activeLiveEvents = [];
  for (const ev of manifest.events) {
    if (ev.kind === "narrator") {
      const fresh = narrMeta[ev.id];
      if (!fresh) continue;
      activeLiveEvents.push({
        ...ev,
        file: fresh.file,
        duration: fresh.duration,
        subtitle: fresh.subtitle,
      });
    } else {
      activeLiveEvents.push({ ...ev });
    }
  }

  // 2. Build compacted CFR keep spans by trimming silent gaps (> 0.55s) cleanly
  //    while keeping every active speech & SFX interval 100% intact.
  const busyIntervals = activeLiveEvents
    .map((ev) => ({
      start: Math.max(0, ev.cfrStart - 0.08),
      end: Math.min(manifest.cfrDur, ev.cfrStart + ev.duration + 0.12),
    }))
    .sort((a, b) => a.start - b.start);

  const mergedBusy = [];
  for (const iv of busyIntervals) {
    if (mergedBusy.length === 0) {
      mergedBusy.push({ ...iv });
    } else {
      const last = mergedBusy[mergedBusy.length - 1];
      if (iv.start <= last.end + 0.35) {
        last.end = Math.max(last.end, iv.end);
      } else {
        mergedBusy.push({ ...iv });
      }
    }
  }

  // Intersect mergedBusy with manifest.keepSpans to also respect explicit LLM wait trims
  const compactedSpans = [];
  for (const b of mergedBusy) {
    for (const ks of manifest.keepSpans) {
      const s = Math.max(b.start, ks.start);
      const e = Math.min(b.end, ks.end);
      if (e - s >= 0.25) {
        compactedSpans.push({ start: s, end: e });
      }
    }
  }
  // Ensure clean opening hold and clean closing tail
  if (compactedSpans.length > 0 && manifest.keepSpans.length > 0) {
    compactedSpans[0].start = Math.max(manifest.keepSpans[0].start, compactedSpans[0].start - 0.15);
    const lastSpan = compactedSpans[compactedSpans.length - 1];
    const origLastEnd = manifest.keepSpans[manifest.keepSpans.length - 1].end;
    lastSpan.end = Math.min(origLastEnd, lastSpan.end + 0.18);
  }

  const liveParts = [];
  const spanOffsets = [];
  let cursor = 0;

  for (let i = 0; i < compactedSpans.length; i++) {
    const sp = compactedSpans[i];
    const partPath = path.join(WORK_DIR, `live_span_${i}.mp4`);
    const dur = Math.max(0.1, sp.end - sp.start);
    runCmd("ffmpeg", [
      "-y",
      "-ss",
      sp.start.toFixed(3),
      "-i",
      manifest.cfrMp4,
      "-t",
      dur.toFixed(3),
      "-r",
      "30",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "16",
      "-pix_fmt",
      "yuv420p",
      "-an",
      partPath,
    ]);
    const actualDur = probeDuration(partPath);
    spanOffsets.push({ origStart: sp.start, origEnd: sp.end, outStart: cursor, outDur: actualDur });
    cursor += actualDur;
    liveParts.push(partPath);
  }

  const liveTotalDur = cursor;
  console.log(`  Live gameplay total duration: ${liveTotalDur.toFixed(2)}s (${liveParts.length} compacted span(s))`);

  // Map CFR timestamp to edited live timeline timestamp
  function mapCfrToOut(t) {
    for (const s of spanOffsets) {
      if (t >= s.origStart - 0.05 && t <= s.origEnd + 0.05) {
        return s.outStart + Math.max(0, t - s.origStart);
      }
    }
    let best = spanOffsets[0];
    let bestDist = Infinity;
    for (const s of spanOffsets) {
      const d = Math.min(Math.abs(t - s.origStart), Math.abs(t - s.origEnd));
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best.outStart + Math.max(0, Math.min(best.outDur, t - best.origStart));
  }

  // 3. Build Architecture & Outro video segments synchronized to N9, N10, N11, N12
  const slidePlan = [
    { id: "arch-01", png: slideAssets.slidePaths["arch-01"], narrId: "N9", padBefore: 0.16, padAfter: 0.18 },
    { id: "arch-02", png: slideAssets.slidePaths["arch-02"], narrId: "N10", padBefore: 0.16, padAfter: 0.18 },
    { id: "arch-03", png: slideAssets.slidePaths["arch-03"], narrId: "N11", padBefore: 0.16, padAfter: 0.18 },
    { id: "outro", png: slideAssets.slidePaths.outro, narrId: "N12", padBefore: 0.18, padAfter: 0.90 },
  ];

  const allVideoParts = [...liveParts];
  const masterAudioEvents = [];

  // Add all active live events mapped into out coordinates
  for (const ev of activeLiveEvents) {
    const mappedStart = mapCfrToOut(ev.cfrStart);
    masterAudioEvents.push({
      ...ev,
      start: mappedStart,
      end: mappedStart + ev.duration,
    });
  }

  // Append slide segments and their narration + outro chime
  let slideCursor = liveTotalDur;
  for (const sp of slidePlan) {
    const cue = narrMeta[sp.narrId];
    const segDur = sp.padBefore + cue.duration + sp.padAfter;
    const segMp4 = path.join(WORK_DIR, `slide_${sp.id}.mp4`);
    runCmd("ffmpeg", [
      "-y",
      "-loop",
      "1",
      "-i",
      sp.png,
      "-t",
      segDur.toFixed(3),
      "-r",
      "30",
      "-vf",
      "scale=1920:1080,setsar=1,fade=t=in:st=0:d=0.30,fade=t=out:st=" +
        Math.max(0, segDur - 0.35).toFixed(3) +
        ":d=0.35",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "16",
      "-pix_fmt",
      "yuv420p",
      "-an",
      segMp4,
    ]);
    const actualSegDur = probeDuration(segMp4);
    allVideoParts.push(segMp4);

    masterAudioEvents.push({
      kind: "narrator",
      id: sp.narrId,
      file: cue.file,
      rawSourceFile: cue.file,
      rawSourceDuration: cue.duration,
      intentionalSentenceCut: false,
      minSec: null,
      start: slideCursor + sp.padBefore,
      duration: cue.duration,
      end: slideCursor + sp.padBefore + cue.duration,
      speaker: null,
      subtitle: cue.subtitle,
    });

    if (sp.id === "outro") {
      masterAudioEvents.push({
        kind: "sfx",
        sfxKey: "outro_chime",
        file: sfxFiles.outro_chime,
        start: slideCursor + sp.padBefore + cue.duration + 0.02,
        duration: probeDuration(sfxFiles.outro_chime),
        end: slideCursor + sp.padBefore + cue.duration + 0.02 + probeDuration(sfxFiles.outro_chime),
      });
    }

    slideCursor += actualSegDur;
  }

  const totalVideoDur = slideCursor;
  console.log(`  Total planned video duration: ${totalVideoDur.toFixed(2)}s (${(totalVideoDur / 60).toFixed(2)} min)`);

  // 3. STRICT ZERO-OVERLAP ENFORCEMENT on all speech events (narrator + character)
  const speechEvents = masterAudioEvents
    .filter((e) => e.kind === "narrator" || e.kind === "character")
    .sort((a, b) => a.start - b.start);

  for (let i = 1; i < speechEvents.length; i++) {
    const prev = speechEvents[i - 1];
    const curr = speechEvents[i];
    const minAllowedStart = prev.end + 0.12;
    if (curr.start < minAllowedStart) {
      const shift = minAllowedStart - curr.start;
      console.log(
        `  [Overlap Guard] Shifted ${curr.id} (+${shift.toFixed(2)}s) to prevent colliding with ${prev.id}`
      );
      curr.start = minAllowedStart;
      curr.end = curr.start + curr.duration;
    }
  }

  // Final assertion: zero speech overlap
  for (let i = 1; i < speechEvents.length; i++) {
    if (speechEvents[i].start < speechEvents[i - 1].end) {
      throw new Error(
        `AUDIO OVERLAP VIOLATION between ${speechEvents[i - 1].id} and ${speechEvents[i].id}`
      );
    }
  }
  console.log(`  [Overlap Guard] Verified 0ms overlap across ${speechEvents.length} speech tracks!`);

  // 4. Concat base video track
  const concatListPath = path.join(WORK_DIR, "concat-video.txt");
  fs.writeFileSync(
    concatListPath,
    allVideoParts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n")
  );
  const baseVideoMp4 = path.join(WORK_DIR, "base-video.mp4");
  runCmd("ffmpeg", [
    "-y",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    concatListPath,
    "-c",
    "copy",
    baseVideoMp4,
  ]);

  const actualBaseDur = probeDuration(baseVideoMp4);

  // Programmatic Anti-Truncation & Anti-Overlap Gate across ALL speech tracks
  let minGapMs = Infinity;
  let maxTruncationMs = 0;
  for (let i = 0; i < speechEvents.length; i++) {
    const ev = speechEvents[i];
    const sourceDur = probeDuration(ev.file);
    const renderedClipDur = Math.min(ev.end, actualBaseDur) - ev.start;
    const truncationMs = Math.max(0, (sourceDur - renderedClipDur) * 1000);
    if (truncationMs > maxTruncationMs) maxTruncationMs = truncationMs;

    if (renderedClipDur + 0.001 < sourceDur) {
      throw new Error(
        `SPEECH TRUNCATION VIOLATION on ${ev.id}: rendered=${renderedClipDur.toFixed(3)}s < source=${sourceDur.toFixed(3)}s`
      );
    }
    if (ev.start + sourceDur > actualBaseDur - 0.05) {
      throw new Error(
        `VIDEO END TRUNCATION VIOLATION on ${ev.id}: clipEnd=${(ev.start + sourceDur).toFixed(3)}s > baseDur=${actualBaseDur.toFixed(3)}s`
      );
    }
    if (!ev.intentionalSentenceCut && ev.rawSourceDuration && sourceDur + 0.001 < ev.rawSourceDuration) {
      throw new Error(
        `UNEXPECTED CLIP TRIMMING on ${ev.id}: actual=${sourceDur.toFixed(3)}s < rawSource=${ev.rawSourceDuration.toFixed(3)}s`
      );
    }
    if (ev.minSec && sourceDur < ev.minSec) {
      throw new Error(
        `EARLY-CUT VIOLATION on ${ev.id}: actual=${sourceDur.toFixed(3)}s < minSec=${ev.minSec.toFixed(3)}s`
      );
    }
    if (i > 0) {
      const gapMs = (ev.start - speechEvents[i - 1].end) * 1000;
      if (gapMs < minGapMs) minGapMs = gapMs;
      if (gapMs < 0) {
        throw new Error(
          `AUDIO OVERLAP VIOLATION between ${speechEvents[i - 1].id} and ${ev.id}: gap=${gapMs.toFixed(1)}ms`
        );
      }
    }
  }
  console.log(
    `  [Integrity Gate] Verified ${speechEvents.length} speech tracks: 0 truncation (max=${maxTruncationMs.toFixed(1)}ms), minGap=${minGapMs.toFixed(0)}ms (>=0ms)!`
  );

  // 5. Build SRT captions + subtitle PNG overlay list from speechEvents
  const captionEntries = [];
  for (const ev of speechEvents) {
    const chunks = splitSubtitleLines(ev.subtitle, 84);
    const totalChars = chunks.reduce((acc, c) => acc + c.length, 0) || 1;
    let cStart = ev.start;
    for (let idx = 0; idx < chunks.length; idx++) {
      const frac = chunks[idx].length / totalChars;
      const cDur = Math.max(0.8, ev.duration * frac);
      const cEnd = idx === chunks.length - 1 ? Math.min(actualBaseDur - 0.1, ev.end) : Math.min(actualBaseDur - 0.1, cStart + cDur);
      captionEntries.push({
        start: cStart,
        end: Math.max(cStart + 0.4, cEnd),
        speaker: ev.speaker || null,
        lineId: ev.lineId || null,
        text: chunks[idx],
      });
      cStart = cEnd;
    }
  }

  // Prevent subtitle entry overlap
  for (let i = 1; i < captionEntries.length; i++) {
    if (captionEntries[i].start < captionEntries[i - 1].end) {
      captionEntries[i - 1].end = Math.max(captionEntries[i - 1].start + 0.3, captionEntries[i].start - 0.02);
    }
  }

  // Write standalone .srt
  const srtPath = path.join(OUT_DIR, "midnight-switchboard-demo.srt");
  const srtLines = captionEntries.map((c, idx) => {
    const prefix = c.speaker ? `[${c.speaker}] ` : "";
    return `${idx + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${prefix}${c.text}\n`;
  });
  fs.writeFileSync(srtPath, srtLines.join("\n"), "utf8");
  console.log(`  Wrote SRT captions (${captionEntries.length} entries): ${srtPath}`);

  // Render crisp transparent PNG overlays for every subtitle entry
  await renderSubtitlePngs(captionEntries);

  // 6. Mix Master Audio Track (48kHz stereo) + Loudness Normalization (-16 LUFS)
  console.log(`  Mixing ${masterAudioEvents.length} audio tracks (narrator + live /api/tts + SFX)...`);
  const audioInputs = ["-f", "lavfi", "-t", actualBaseDur.toFixed(3), "-i", "anullsrc=r=48000:cl=stereo"];
  const audioFilters = [];
  const mixLabels = ["[0:a]"];

  for (let i = 0; i < masterAudioEvents.length; i++) {
    const ev = masterAudioEvents[i];
    const inIdx = i + 1;
    audioInputs.push("-i", ev.file);
    const delayMs = Math.max(0, Math.round(ev.start * 1000));
    const gain = ev.kind === "sfx" ? 0.65 : ev.kind === "character" ? 1.15 : 1.05;
    audioFilters.push(
      `[${inIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${gain},adelay=${delayMs}|${delayMs}[a${inIdx}]`
    );
    mixLabels.push(`[a${inIdx}]`);
  }

  audioFilters.push(
    `${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=0:normalize=0,` +
      `loudnorm=I=-16:TP=-1.5:LRA=11,` +
      `alimiter=limit=0.87:level=false:attack=5:release=50[aout]`
  );

  const audioFilterScript = path.join(WORK_DIR, "audio-filter.txt");
  fs.writeFileSync(audioFilterScript, audioFilters.join(";\n"), "utf8");
  const mixedAudioWav = path.join(WORK_DIR, "master-audio-norm.wav");

  runCmd("ffmpeg", [
    "-y",
    ...audioInputs,
    "-filter_complex_script",
    audioFilterScript,
    "-map",
    "[aout]",
    "-ar",
    "48000",
    "-ac",
    "2",
    mixedAudioWav,
  ]);

  // 7. Burn-in Subtitle PNG Overlays + Mux Final Broadcast MP4 (1920x1080 30fps H.264 + AAC 48kHz stereo)
  console.log("  Burning crisp English subtitles and encoding final H.264 + AAC MP4...");
  const videoInputs = ["-i", baseVideoMp4, "-i", mixedAudioWav];
  const videoFilters = [];
  let prevLabel = "[0:v]";

  for (let i = 0; i < captionEntries.length; i++) {
    const cap = captionEntries[i];
    const imgIdx = i + 2;
    videoInputs.push("-i", cap.pngPath);
    const nextLabel = i === captionEntries.length - 1 ? "[vout]" : `[v${i}]`;
    // Bottom-anchored safe subtitle band (y=916 so bottom 164px pill sits at y=916..1080, never covering central keypad/prompts)
    videoFilters.push(
      `${prevLabel}[${imgIdx}:v]overlay=0:916:enable='between(t,${cap.start.toFixed(3)},${cap.end.toFixed(3)})'${nextLabel}`
    );
    prevLabel = nextLabel;
  }

  const videoFilterScript = path.join(WORK_DIR, "video-filter.txt");
  fs.writeFileSync(videoFilterScript, videoFilters.join(";\n"), "utf8");
  const finalMp4 = path.join(OUT_DIR, "midnight-switchboard-demo.mp4");

  runCmd("ffmpeg", [
    "-y",
    ...videoInputs,
    "-filter_complex_script",
    videoFilterScript,
    "-map",
    "[vout]",
    "-map",
    "1:a",
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "19",
    "-r",
    "30",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-ar",
    "48000",
    "-ac",
    "2",
    "-movflags",
    "+faststart",
    "-shortest",
    finalMp4,
  ]);

  // 8. Programmatic Duration (<180s) & Broadcast Loudness / Zero-Clipping Gate
  const finalDur = probeDuration(finalMp4);
  if (finalDur >= 180.0) {
    throw new Error(
      `DURATION LIMIT VIOLATION: final MP4 is ${finalDur.toFixed(2)}s (must be strictly < 180.0s)!`
    );
  }
  const loudRes = spawnSync(
    "ffmpeg",
    ["-i", finalMp4, "-af", "volumedetect,ebur128=peak=true", "-f", "null", "-"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
  );
  const loudStderr = loudRes.stderr || "";
  const maxVolMatch = loudStderr.match(/max_volume:\s*(-?[0-9.]+)\s*dB/);
  const lufsMatch = loudStderr.match(/Integrated loudness:\s*[\r\n]+\s*I:\s*(-?[0-9.]+)\s*LUFS/);
  const tpMatch = loudStderr.match(/True peak:\s*[\r\n]+\s*Peak:\s*(-?[0-9.]+)\s*dBFS/);
  const maxVolumeDb = maxVolMatch ? Number.parseFloat(maxVolMatch[1]) : null;
  const integratedLufs = lufsMatch ? Number.parseFloat(lufsMatch[1]) : null;
  const truePeakDbfs = tpMatch ? Number.parseFloat(tpMatch[1]) : null;
  if (maxVolumeDb === null || truePeakDbfs === null) {
    throw new Error("Could not measure final MP4 loudness/true-peak metrics.");
  }
  if (maxVolumeDb > -1.0 || truePeakDbfs > -1.0) {
    throw new Error(
      `CLIPPING GATE VIOLATION: max_volume=${maxVolumeDb} dB, True Peak=${truePeakDbfs} dBFS (must both be <= -1.0 dB/dBFS)!`
    );
  }
  console.log(
    `  [Loudness Gate] Passed: I=${integratedLufs} LUFS, True Peak=${truePeakDbfs} dBFS, max_volume=${maxVolumeDb} dB (<=-1.0), duration=${finalDur.toFixed(2)}s (<180s)`
  );

  // 9. Export Visual QA Keyframe PNGs (gameplay + Station Settings + all 3 architecture spotlights + outro)
  console.log("  Exporting visual QA preview frames...");
  const n7Ev = speechEvents.find((e) => e.id === "N7");
  const n8Ev = speechEvents.find((e) => e.id === "N8");
  const n9Ev = speechEvents.find((e) => e.id === "N9");
  const n10Ev = speechEvents.find((e) => e.id === "N10");
  const n11Ev = speechEvents.find((e) => e.id === "N11");
  const allHandsTime = n7Ev ? n7Ev.start + 1.2 : Math.min(liveTotalDur * 0.72, finalDur * 0.55);
  const settingsTime = n8Ev ? n8Ev.start + 2.0 : Math.max(1, liveTotalDur - 2.0);
  const frameTimestamps = [
    { name: "frame-01-cold-open-vance.png", t: Math.min(4.2, finalDur * 0.04) },
    { name: "frame-02-all-hands-saved.png", t: allHandsTime },
    { name: "frame-02b-station-settings.png", t: settingsTime },
    { name: "frame-03-architecture-diagram.png", t: n9Ev ? n9Ev.start + 2.0 : Math.min(liveTotalDur + 2.5, finalDur - 20) },
    { name: "frame-03b-architecture-llm.png", t: n10Ev ? n10Ev.start + 2.0 : Math.min(liveTotalDur + 12.0, finalDur - 14) },
    { name: "frame-03c-architecture-outbound.png", t: n11Ev ? n11Ev.start + 2.0 : Math.min(liveTotalDur + 21.0, finalDur - 8) },
    { name: "frame-04-outro-cta-card.png", t: Math.max(1, finalDur - 3.5) },
  ];
  // Clear any old preview frames before exporting fresh set
  for (const old of fs.readdirSync(PREVIEW_DIR)) {
    if (old.endsWith(".png")) fs.unlinkSync(path.join(PREVIEW_DIR, old));
  }

  for (const fr of frameTimestamps) {
    const outPng = path.join(PREVIEW_DIR, fr.name);
    runCmd("ffmpeg", [
      "-y",
      "-ss",
      fr.t.toFixed(2),
      "-i",
      finalMp4,
      "-frames:v",
      "1",
      "-update",
      "1",
      outPng,
    ]);
    console.log(`  - ${fr.name} @ ${fr.t.toFixed(2)}s`);
  }

  // Save timeline summary for inspection
  fs.writeFileSync(
    path.join(WORK_DIR, "final-timeline-summary.json"),
    JSON.stringify(
      {
        finalMp4,
        srtPath,
        finalDurationSec: finalDur,
        liveGameplaySec: liveTotalDur,
        speechEventCount: speechEvents.length,
        captionCount: captionEntries.length,
        integrityGate: {
          passed: true,
          minGapMs: Number(minGapMs.toFixed(1)),
          maxTruncationMs: Number(maxTruncationMs.toFixed(2)),
          integratedLufs,
          truePeakDbfs,
          maxVolumeDb,
        },
        speechEvents: speechEvents.map((e) => ({
          id: e.id,
          kind: e.kind,
          start: Number(e.start.toFixed(2)),
          end: Number(e.end.toFixed(2)),
          duration: Number(e.duration.toFixed(2)),
          sourceDuration: Number(probeDuration(e.file).toFixed(2)),
          speaker: e.speaker,
        })),
      },
      null,
      2
    )
  );

  return { finalMp4, srtPath, finalDur };
}

// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------
async function main() {
  console.log("=================================================================");
  console.log("  Midnight Switchboard — Demo Video Production Pipeline");
  console.log(`  Live URL : ${LIVE_URL}`);
  console.log(`  Out Dir  : ${OUT_DIR}`);
  console.log("=================================================================");

  const narrMeta = await synthesizeNarration();
  const sfxFiles = synthesizeSfx();
  const manifest = await recordLiveGameplay(narrMeta, sfxFiles);
  const slideAssets = await renderSlidesAndThumbnail(manifest);
  const { finalMp4, srtPath, finalDur } = await assembleMasterVideo(
    manifest,
    narrMeta,
    sfxFiles,
    slideAssets
  );

  const stat = fs.statSync(finalMp4);
  console.log("\n✅ DEMO VIDEO BUILD COMPLETE!");
  console.log(`   MP4       : ${finalMp4} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
  console.log(`   Duration  : ${finalDur.toFixed(2)}s (${Math.floor(finalDur / 60)}:${String(Math.round(finalDur % 60)).padStart(2, "0")})`);
  console.log(`   SRT       : ${srtPath}`);
  console.log(`   Thumbnail : ${slideAssets.thumbOut}`);
  console.log(`   Frames    : ${PREVIEW_DIR}`);
  if (finalDur >= 178) {
    console.warn(`⚠️ WARNING: Final duration ${finalDur.toFixed(2)}s is close to 180s ceiling!`);
  }
}

main().catch((err) => {
  console.error("\n❌ Build failed:", err);
  process.exit(1);
});
