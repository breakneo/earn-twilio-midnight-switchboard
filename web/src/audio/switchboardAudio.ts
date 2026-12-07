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

const LINE_VOICE_TUNING: Record<
  LineId,
  { rate: number; pitch: number; preferredGender: "male" | "female" | "neutral" }
> = {
  1: { rate: 1.1, pitch: 0.78, preferredGender: "male" },
  2: { rate: 1.0, pitch: 1.08, preferredGender: "female" },
  3: { rate: 1.16, pitch: 1.18, preferredGender: "male" },
  4: { rate: 0.9, pitch: 0.62, preferredGender: "neutral" },
};

/**
 * 纯 Web Audio API 复古总机音效合成器 + 4 角色语音播报器（零外部音频素材）
 */
class SwitchboardAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private ringInterval: number | null = null;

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
   * 浏览器本地 SpeechSynthesis 按 4 位 NPC 不同音调/语速朗读
   */
  speakAsLine(lineId: LineId, text: string, onEnd?: () => void): void {
    if (this.muted || typeof window === "undefined" || !("speechSynthesis" in window)) {
      onEnd?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const tuning = LINE_VOICE_TUNING[lineId];
      utter.lang = "en-US";
      utter.rate = tuning.rate;
      utter.pitch = tuning.pitch;

      const voices = window.speechSynthesis.getVoices().filter((v) =>
        v.lang.toLowerCase().startsWith("en")
      );
      if (voices.length > 0) {
        if (tuning.preferredGender === "female") {
          const female = voices.find((v) =>
            /samantha|victoria|karen|moira|zira|google us english/i.test(v.name)
          );
          if (female) utter.voice = female;
        } else if (tuning.preferredGender === "male") {
          const male = voices.find((v) =>
            /daniel|alex|fred|aaron|david|arthur/i.test(v.name)
          );
          if (male) utter.voice = male;
        } else {
          const robotic = voices.find((v) =>
            /daniel|albert|zarvox|trinoids|google uk/i.test(v.name)
          );
          if (robotic) utter.voice = robotic;
        }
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
