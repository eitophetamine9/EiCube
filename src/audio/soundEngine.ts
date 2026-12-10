/**
 * Synthesized Web Audio API speedcubing turn sound engine.
 * Provides 3 tactile speedcube acoustic profiles with zero network asset latency.
 */

export type TurnSoundProfile =
  | 'magnetic'
  | 'clickyMagnet'
  | 'clack'
  | 'lubed'
  | 'hollow'
  | 'bearing';

export interface TurnSoundMeta {
  id: TurnSoundProfile;
  name: string;
  description: string;
}

export const TURN_SOUND_PROFILES: Record<TurnSoundProfile, TurnSoundMeta> = {
  magnetic: {
    id: 'magnetic',
    name: 'Magnetic Snap',
    description: 'Crisp MagLev click with subtle magnetic detent',
  },
  clickyMagnet: {
    id: 'clickyMagnet',
    name: 'Clicky Magnet',
    description: 'Sharp neodymium magnet snap with tactile double-click',
  },
  clack: {
    id: 'clack',
    name: 'Crisp Clack',
    description: 'Bright dry competition plastic snap',
  },
  lubed: {
    id: 'lubed',
    name: 'Soft Lubed',
    description: 'Damped cushioned silicone thock',
  },
  hollow: {
    id: 'hollow',
    name: 'Hollow Core',
    description: 'Airy ABS corner-cutting cavity resonance',
  },
  bearing: {
    id: 'bearing',
    name: 'Ball-Bearing',
    description: 'Crisp metallic detent tick suited for Pyraminx & 2x2',
  },
};

const PROFILE_KEY = 'eicube_sfx_profile_v1';
const VOLUME_KEY = 'eicube_sfx_volume_v1';
const CHIME_KEY = 'eicube_sfx_chime_v1';
const DEFAULT_VOLUME = 0.75;
const MASTER_MAKEUP_GAIN = 2.45;

export function clampVolume(value: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return DEFAULT_VOLUME;
  return Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private profile: TurnSoundProfile;
  private volume: number;
  private chimeEnabled: boolean;
  private lastPlayTimeMs: number = 0;

  constructor() {
    this.profile = this.loadProfile();
    this.volume = this.loadVolume();
    this.chimeEnabled = this.loadChimeEnabled();
  }

  private loadProfile(): TurnSoundProfile {
    try {
      const saved = localStorage.getItem(PROFILE_KEY) as TurnSoundProfile | null;
      if (saved && saved in TURN_SOUND_PROFILES) return saved;
    } catch {
      // Ignore storage read errors (e.g. SSR/tests)
    }
    return 'magnetic';
  }

  private loadVolume(): number {
    try {
      const saved = localStorage.getItem(VOLUME_KEY);
      if (saved !== null) {
        return clampVolume(parseFloat(saved));
      }
    } catch {
      // Ignore storage read errors
    }
    return DEFAULT_VOLUME;
  }

  private loadChimeEnabled(): boolean {
    try {
      const saved = localStorage.getItem(CHIME_KEY);
      if (saved !== null) return saved !== 'false';
    } catch {
      // Ignore storage read errors
    }
    return true;
  }

  public isChimeEnabled(): boolean {
    return this.chimeEnabled;
  }

  public setChimeEnabled(enabled: boolean): void {
    this.chimeEnabled = Boolean(enabled);
    try {
      localStorage.setItem(CHIME_KEY, String(this.chimeEnabled));
    } catch {
      // Ignore storage write errors
    }
  }

  public getProfile(): TurnSoundProfile {
    return this.profile;
  }

  public setProfile(profile: TurnSoundProfile): void {
    if (!(profile in TURN_SOUND_PROFILES)) return;
    this.profile = profile;
    try {
      localStorage.setItem(PROFILE_KEY, profile);
    } catch {
      // Ignore storage write errors
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(vol: number): void {
    this.volume = clampVolume(vol);
    try {
      localStorage.setItem(VOLUME_KEY, String(this.volume));
    } catch {
      // Ignore storage write errors
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.masterGain || !this.compressor) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = MASTER_MAKEUP_GAIN;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.002;
      this.compressor.release.value = 0.08;

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
    }

    if (!this.noiseBuffer) {
      const len = Math.floor(this.ctx.sampleRate * 0.06);
      const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
      }
      this.noiseBuffer = buffer;
    }

    return this.ctx;
  }

  public playTurn(isScramble: boolean = false): void {
    if (this.volume <= 0.005) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (isScramble && nowMs - this.lastPlayTimeMs < 32) return;
    this.lastPlayTimeMs = nowMs;

    const gainScale = isScramble ? this.volume * 0.42 : this.volume;
    this.triggerSynth(this.profile, gainScale);
  }

  public preview(profile?: TurnSoundProfile): void {
    const targetProfile = profile ?? this.profile;
    const gainScale = this.volume > 0.02 ? this.volume : 0.65;
    this.triggerSynth(targetProfile, gainScale);
  }

  public playSolvedChime(): void {
    if (!this.chimeEnabled || this.volume <= 0.005) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const outputNode = this.masterGain ?? ctx.destination;
    const notes = [523.25, 783.99]; // C5 -> G5
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + idx * 0.09;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.22 * this.volume, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(outputNode);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  private triggerSynth(profile: TurnSoundProfile, gainScale: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // 1. Filtered noise transient (plastic/tile contact)
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    const noiseGain = ctx.createGain();

    if (profile === 'magnetic') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1850, now);
      filter.frequency.exponentialRampToValueAtTime(920, now + 0.028);
      filter.Q.value = 1.8;

      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.45 * gainScale, now + 0.003);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    } else if (profile === 'clickyMagnet') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2800, now);
      filter.frequency.exponentialRampToValueAtTime(1250, now + 0.022);
      filter.Q.value = 2.6;

      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.68 * gainScale, now + 0.0018);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
    } else if (profile === 'clack') {
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(1650, now);
      filter.Q.value = 1.2;

      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.55 * gainScale, now + 0.002);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    } else if (profile === 'hollow') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1120, now);
      filter.frequency.exponentialRampToValueAtTime(640, now + 0.036);
      filter.Q.value = 2.4;

      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.52 * gainScale, now + 0.003);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
    } else if (profile === 'bearing') {
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(2400, now);
      filter.Q.value = 2.0;

      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.58 * gainScale, now + 0.0015);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
    } else {
      // Soft lubed
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(780, now);
      filter.Q.value = 0.8;

      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.36 * gainScale, now + 0.004);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    }

    const outputNode = this.masterGain ?? ctx.destination;
    noiseSrc.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(outputNode);
    noiseSrc.start(now);
    noiseSrc.stop(now + 0.055);

    // 2. Subtle pitched body / magnetic detent
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();

    if (profile === 'magnetic') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(115, now + 0.022);
      oscGain.gain.setValueAtTime(0.24 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    } else if (profile === 'clickyMagnet') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(185, now + 0.014);
      oscGain.gain.setValueAtTime(0.36 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.017);

      // Secondary high-frequency magnetic detent pop
      const snapOsc = ctx.createOscillator();
      const snapGain = ctx.createGain();
      snapOsc.type = 'sine';
      snapOsc.frequency.setValueAtTime(1650, now + 0.004);
      snapOsc.frequency.exponentialRampToValueAtTime(920, now + 0.018);
      snapGain.gain.setValueAtTime(0.22 * gainScale, now + 0.004);
      snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.02);
      snapOsc.connect(snapGain);
      snapGain.connect(outputNode);
      snapOsc.start(now + 0.004);
      snapOsc.stop(now + 0.024);
    } else if (profile === 'clack') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.016);
      oscGain.gain.setValueAtTime(0.16 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
    } else if (profile === 'hollow') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(310, now);
      osc.frequency.exponentialRampToValueAtTime(145, now + 0.034);
      oscGain.gain.setValueAtTime(0.32 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
    } else if (profile === 'bearing') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1250, now);
      osc.frequency.exponentialRampToValueAtTime(540, now + 0.012);
      oscGain.gain.setValueAtTime(0.28 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.015);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(195, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.032);
      oscGain.gain.setValueAtTime(0.28 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.034);
    }

    osc.connect(oscGain);
    oscGain.connect(this.masterGain ?? ctx.destination);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  /**
   * Subtle WCA inspection timing cues: single tone at 8s, crisp double tone at 12s.
   */
  public playInspectionCue(stage: '8s' | '12s'): void {
    if (this.muted || this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const output = this.masterGain ?? ctx.destination;
    const pulses = stage === '8s' ? [0] : [0, 0.13];
    const freq = stage === '8s' ? 660 : 880;

    pulses.forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.22 * this.volume, now + offset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.1);
      osc.connect(gain);
      gain.connect(output);
      osc.start(now + offset);
      osc.stop(now + offset + 0.11);
    });
  }
}

export const soundEngine = new SoundEngine();
