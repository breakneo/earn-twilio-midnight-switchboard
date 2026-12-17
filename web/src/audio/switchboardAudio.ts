import type { LineId } from "@shared/types";

/**
 * 标准 ITU-T 双音多频（DTMF）频率映射表
 */
const DTMF_FREQS: Record<string, [number, number]> = {
  "1": [697, 1209],
  "2": [697, 1336],
  "3": [697, 1477],
  "4": [770, 1209],
  "5": [770, 1336],
  "6": [770, 1477],
  "7": [852, 1209],
  "8": [852, 1336],
  "9": [852, 1477],
  "*": [941, 1209],
  "0": [941, 1336],
  "#": [941, 1477],
};

/**
 * 过滤 macOS/浏览器中刺耳的恶搞/机械变声器声线（含全套 Apple Eloquence 卡通机械音），保证 4 位角色听感自然清晰
 */
export const HARSH_VOICE_DENYLIST =
  /zarvox|trinoids|bells|boing|bubbles|cellos|bad news|good news|organ|whisper|albert|fred|jester|wobble|ralph|junior|kathy|superstar|bahh|deranged|hysterical|princess|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley/i;

export interface VoiceCandidateLike {
  name: string;
  lang: string;
  localService?: boolean;
}

export function isHarshVoice(name: string): boolean {
  return HARSH_VOICE_DENYLIST.test(name);
}

export function filterAndRankEnglishVoices<T extends VoiceCandidateLike>(
  voices: readonly T[]
): T[] {
  const english = voices.filter(
    (v) => v.lang.toLowerCase().startsWith("en") && !isHarshVoice(v.name)
  );

  return [...english].sort((a, b) => {
    const score = (v: VoiceCandidateLike): number => {
      let s = 0;
      if (/premium|enhanced|natural|neural/i.test(v.name)) s += 40;
      if (/google|microsoft|apple/i.test(v.name)) s += 20;
      if (/en-us|en-gb|en-au/i.test(v.lang)) s += 10;
      if (!v.localService) s += 5;
      return s;
    };
    return score(b) - score(a);
  });
}

export function selectVoiceForLine<T extends VoiceCandidateLike>(
  lineId: LineId,
  rawVoices: readonly T[]
): T | null {
  const voices = filterAndRankEnglishVoices(rawVoices);
  if (voices.length === 0) return null;

  const assigned = new Map<LineId, T>();
  const usedNames = new Set<string>();

  for (const id of [1, 2, 3, 4] as LineId[]) {
    const profile = LINE_VOICE_PROFILES[id];
    let chosen: T | undefined;

    for (const pattern of profile.preferredPatterns) {
      chosen = voices.find(
        (v) =>
          !usedNames.has(v.name) &&
          (pattern.test(v.name) || pattern.test(v.lang))
      );
      if (chosen) break;
    }

    if (!chosen) {
      chosen =
        voices.find((v) => !usedNames.has(v.name)) ||
        voices[(id - 1) % voices.length];
    }

    if (chosen) {
      assigned.set(id, chosen);
      usedNames.add(chosen.name);
    }
  }

  return assigned.get(lineId) || voices[0] || null;
}

const LINE_VOICE_PROFILES: Record<
  LineId,
  {
    rate: number;
    pitch: number;
    lang: string;
    preferredPatterns: RegExp[];
  }
> = {
  // Line 1: Dr. Marcus Vance — 焦躁沉稳的资深男性总工
  1: {
    rate: 1.08,
    pitch: 0.86,
    lang: "en-US",
    preferredPatterns: [
      /evan|aaron|alex|arthur|daniel|oliver/i,
      /microsoft (guy|andrew|davis|christopher)/i,
      /google uk english male/i,
      /male|david|mark|tom/i,
    ],
  },
  // Line 2: Elena Rostova — 冷静锐利的企业危机公关总监（女声）
  2: {
    rate: 0.99,
    pitch: 1.04,
    lang: "en-US",
    preferredPatterns: [
      /samantha|ava|zoe|serena|victoria|karen|moira|tessa/i,
      /microsoft (aria|jenny|sonia|libby|zira)/i,
      /google uk english female|google us english/i,
      /female|kate|fiona|allison/i,
    ],
  },
  // Line 3: Kai Mercer — 藏身通风管的急促年轻实习生
  3: {
    rate: 1.14,
    pitch: 1.12,
    lang: "en-US",
    preferredPatterns: [
      /nathan|tom|lee|gordon|rishi|nicky/i,
      /microsoft (ryan|eric|tony|roger)/i,
      /aaron|alex|daniel/i,
    ],
  },
  // Line 4: O-0 Core — 冰冷克制的 1989 复古主机（低沉英音，拒绝刺耳失真音）
  4: {
    rate: 0.9,
    pitch: 0.72,
    lang: "en-GB",
    preferredPatterns: [
      /google uk english male|oliver|malcolm|daniel|arthur/i,
      /microsoft (steffan|george|ryan|guy)/i,
      /en-gb/i,
    ],
  },
};

/**
 * 纯 Web Audio API 复古总机音效合成器 + 4 角色自然英文语音播报器（零外部音频素材）
 */
class SwitchboardAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private ringInterval: number | null = null;
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private voicesListenerAttached = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private getNaturalEnglishVoices(): SpeechSynthesisVoice[] {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return [];
    }
    if (!this.voicesListenerAttached) {
      this.voicesListenerAttached = true;
      window.speechSynthesis.addEventListener?.("voiceschanged", () => {
        this.cachedVoices = window.speechSynthesis.getVoices();
      });
    }
    const raw = window.speechSynthesis.getVoices();
    if (raw.length > 0) {
      this.cachedVoices = raw;
    }

    return filterAndRankEnglishVoices(this.cachedVoices);
  }

  private pickVoiceForLine(lineId: LineId): SpeechSynthesisVoice | null {
    return selectVoiceForLine(lineId, this.getNaturalEnglishVoices());
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopRing();
      this.stopSpeech();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  /**
   * 播放标准双音多频 DTMF 按键音
   */
  playDtmf(digit: string): void {
    const freqs = DTMF_FREQS[digit];
    const ctx = this.ensureContext();
    if (!freqs || !ctx) return;

    const now = ctx.currentTime;
    const duration = digit === "#" ? 0.22 : 0.12;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    gain.connect(ctx.destination);

    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }
  }

  /**
   * 播放物理插孔接线机械咔哒声 + 线路微弱继电器吸合声
   */
  playPatchClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bufferSize = Math.floor(ctx.sampleRate * 0.04);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.2));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1400, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  /**
   * 播放总机镇定提示音（按 # 压制 Dr. Vance 暴怒）
   */
  playCalmChime(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(523.25, now);
    osc.frequency.setValueAtTime(659.25, now + 0.12);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  /**
   * 播放复古机械双铃振铃（440Hz + 480Hz 受 20Hz 颤音调制）
   */
  startRing(): void {
    this.stopRing();
    if (this.muted) return;

    const burst = () => {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const master = ctx.createGain();

      osc1.type = "sine";
      osc2.type = "sine";
      osc1.frequency.setValueAtTime(440, now);
      osc2.frequency.setValueAtTime(480, now);

      lfo.frequency.setValueAtTime(20, now);
      lfoGain.gain.setValueAtTime(0.06, now);

      master.gain.setValueAtTime(0.09, now);
      master.gain.setValueAtTime(0.09, now + 0.75);
      master.gain.exponentialRampToValueAtTime(0.001, now + 0.85);

      lfo.connect(lfoGain);
      lfoGain.connect(master.gain);
      osc1.connect(master);
      osc2.connect(master);
      master.connect(ctx.destination);

      osc1.start(now);
      osc2.start(now);
      lfo.start(now);
      osc1.stop(now + 0.9);
      osc2.stop(now + 0.9);
      lfo.stop(now + 0.9);
    };

    burst();
    this.ringInterval = window.setInterval(burst, 2100);
  }

  stopRing(): void {
    if (this.ringInterval !== null) {
      window.clearInterval(this.ringInterval);
      this.ringInterval = null;
    }
  }

  /**
   * 浏览器本地 SpeechSynthesis 按 4 位 NPC 不同高质量自然英文声线朗读
   */
  speakAsLine(lineId: LineId, text: string, onEnd?: () => void): void {
    if (
      this.muted ||
      typeof window === "undefined" ||
      !("speechSynthesis" in window)
    ) {
      onEnd?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const profile = LINE_VOICE_PROFILES[lineId];
      const chosenVoice = this.pickVoiceForLine(lineId);

      utter.lang = chosenVoice?.lang || profile.lang;
      utter.rate = profile.rate;
      utter.pitch = profile.pitch;
      if (chosenVoice) {
        utter.voice = chosenVoice;
      }

      utter.onend = () => onEnd?.();
      utter.onerror = () => onEnd?.();
      window.speechSynthesis.speak(utter);
    } catch {
      onEnd?.();
    }
  }

  stopSpeech(): void {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }
}

export const switchboardAudio = new SwitchboardAudioEngine();
