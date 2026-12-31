import type { Projectile, WeaponId } from './types';

export const AUDIO_PREFS_KEY = 'vector_audio_settings_v1';
export const DEFAULT_AUDIO_VOLUME = 0.8;
const SPATIAL_REF_WIDTH = 540;
const SPATIAL_DEFAULT_MAX_DIST = 1480;
const MAX_FLYBY_VOICES = 8;
const HIT_COMBO_RESET_SEC = 0.85;
const HIT_COMBO_MAX_STACKS = 8;

export interface AudioPrefs {
  volume: number;
  muted: boolean;
}

export interface SpatialParams {
  pan: number;
  gain: number;
  lowpassFreq: number;
  dopplerRate: number;
  distance: number;
}

export interface SpatialSoundOptions {
  /** Optional world X/Y override; when omitted sound plays centered (non-spatial). */
  x?: number;
  y?: number;
  /** Maximum audible world distance for attenuation. */
  maxDist?: number;
  /** Gain multiplier before distance attenuation. */
  volume?: number;
  /** When false, routes centered without air-absorption roll-off (UI / match chimes). */
  spatial?: boolean;
  /** Optional relative wet reverb send override (0..1). */
  reverbSend?: number;
  /** Optional velocity for Doppler pitch shift. */
  vx?: number;
  vy?: number;
}

/** Clamps a volume scalar cleanly to [0, 1]. */
export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_AUDIO_VOLUME;
  return Math.max(0, Math.min(1, value));
}

/** Computes slow-motion master low-pass cutoff Hz from engine timeScale (1.0 -> 20kHz, 0.25 -> ~600Hz). */
export function computeSlowMoCutoff(timeScale: number): number {
  const t = Math.max(0, Math.min(1, (timeScale - 0.22) / (1 - 0.22)));
  // Exponential perceptual curve so the filter closes decisively as time freezes
  return Math.round(600 * Math.pow(20000 / 600, t));
}

/** Computes subtle slow-motion pitch multiplier (1.0 -> 1.0, slow-mo -> 0.72). */
export function computeSlowMoPitch(timeScale: number): number {
  const t = Math.max(0, Math.min(1, (timeScale - 0.22) / (1 - 0.22)));
  return 0.72 + t * 0.28;
}

/** Rising pitch factor for consecutive hit-marker ticks (+6% per stack, capped). */
export function computeHitComboPitch(combo: number): number {
  const clamped = Math.max(0, Math.min(HIT_COMBO_MAX_STACKS, Math.floor(combo)));
  return 1 + clamped * 0.06;
}

/**
 * Pure spatialization math for headphone stereo panning, distance attenuation,
 * air-absorption low-pass filtering, and radial Doppler shift.
 */
export function computeSpatialParams(
  listenerX: number,
  listenerY: number,
  soundX: number,
  soundY: number,
  maxDist = SPATIAL_DEFAULT_MAX_DIST,
  sourceVx = 0,
  sourceVy = 0,
  listenerVx = 0,
  listenerVy = 0
): SpatialParams {
  const dx = soundX - listenerX;
  const dy = soundY - listenerY;
  const distance = Math.hypot(dx, dy);

  // Smooth stereo pan curve [-1, 1] scaled for headphone readability
  const rawPan = dx / SPATIAL_REF_WIDTH;
  const pan = Math.max(-1, Math.min(1, Math.tanh(rawPan * 1.15)));

  // Smooth distance attenuation (audible down to subtle tail at maxDist)
  const safeMax = Math.max(120, maxDist);
  const norm = Math.min(1, distance / safeMax);
  const gain = Math.max(0.05, Math.pow(1 - norm * 0.92, 1.55));

  // Air-absorption low-pass roll-off: crystal bright up close, gently softened far away
  const lowpassFreq = Math.round(20000 * Math.pow(1400 / 20000, Math.pow(norm, 1.15)));

  // Radial Doppler ratio: positive closing speed -> pitch up, receding -> pitch down
  let dopplerRate = 1;
  if (distance > 12 && (sourceVx !== 0 || sourceVy !== 0 || listenerVx !== 0 || listenerVy !== 0)) {
    const nx = dx / distance;
    const ny = dy / distance;
    // Relative velocity along line from listener to source (< 0 means approaching)
    const relVx = sourceVx - listenerVx;
    const relVy = sourceVy - listenerVy;
    const radialSpeed = relVx * nx + relVy * ny;
    const c = 1800; // perceptual sound speed in world px/s
    const rawRate = c / Math.max(400, c + radialSpeed * 0.85);
    dopplerRate = Math.max(0.78, Math.min(1.24, rawRate));
  }

  return { pan, gain, lowpassFreq, dopplerRate, distance };
}

export function loadAudioPrefs(): AudioPrefs {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { volume: DEFAULT_AUDIO_VOLUME, muted: false };
    }
    const raw = window.localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return { volume: DEFAULT_AUDIO_VOLUME, muted: false };
    const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
    return {
      volume: clampVolume(typeof parsed.volume === 'number' ? parsed.volume : DEFAULT_AUDIO_VOLUME),
      muted: Boolean(parsed.muted),
    };
  } catch {
    return { volume: DEFAULT_AUDIO_VOLUME, muted: false };
  }
}

export function saveAudioPrefs(prefs: AudioPrefs): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      AUDIO_PREFS_KEY,
      JSON.stringify({ volume: clampVolume(prefs.volume), muted: Boolean(prefs.muted) })
    );
  } catch {
    // Ignore storage quota or private mode failures
  }
}

interface FlybyVoice {
  kind: 'sawblade' | 'boomerang' | 'vortex';
  primaryOsc: OscillatorNode;
  subOsc: OscillatorNode | null;
  noiseSrc: AudioBufferSourceNode | null;
  filter: BiquadFilterNode;
  panner: StereoPannerNode | null;
  gain: GainNode;
  baseFreq: number;
}

/**
 * Studio-grade Headphone Spatial Audio Engine built entirely with Web Audio API.
 * Features:
 * - Dry/wet procedural dark-arena ConvolverNode reverb bus
 * - Master DynamicsCompressorNode limiter preventing clipping in chaotic fights
 * - Smooth slow-motion BiquadFilterNode low-pass sweep + slight pitch drop
 * - StereoPannerNode + distance attenuation + air absorption + Doppler flyby loops
 * - Automatic node disconnection on voice end to keep memory flat at 60fps
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private slowMoFilter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private muted = false;
  private volume = DEFAULT_AUDIO_VOLUME;
  private listenerX = 800;
  private listenerY = 475;
  private listenerVx = 0;
  private listenerVy = 0;
  private timeScale = 1;
  private pitchScale = 1;

  private lastCasingClinkAt = 0;
  private lastUiHoverAt = 0;
  private lastWallSparkAt = 0;
  private hitComboCount = 0;
  private lastHitAt = 0;
  private flybyVoices = new Map<number, FlybyVoice>();

  constructor() {
    const prefs = loadAudioPrefs();
    this.volume = prefs.volume;
    this.muted = prefs.muted;
  }

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;
      this.noiseBuffer = this.createNoiseBuffer(ctx);

      // Master signal chain:
      // dryBus + wetBus->ConvolverNode -> slowMoFilter -> masterGain -> compressor -> destination
      const dryBus = ctx.createGain();
      dryBus.gain.value = 0.9;

      const wetBus = ctx.createGain();
      wetBus.gain.value = 0.22;

      const reverb = ctx.createConvolver();
      reverb.buffer = this.createArenaImpulseResponse(ctx, 0.56);

      const slowMoFilter = ctx.createBiquadFilter();
      slowMoFilter.type = 'lowpass';
      slowMoFilter.frequency.value = computeSlowMoCutoff(this.timeScale);
      slowMoFilter.Q.value = 0.85;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : this.volume;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 18;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.14;

      dryBus.connect(slowMoFilter);
      wetBus.connect(reverb);
      reverb.connect(slowMoFilter);
      slowMoFilter.connect(masterGain);
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      this.dryBus = dryBus;
      this.wetBus = wetBus;
      this.reverbNode = reverb;
      this.slowMoFilter = slowMoFilter;
      this.masterGain = masterGain;
      this.compressor = compressor;
    } catch {
      this.ctx = null;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(value: number): number {
    this.volume = clampVolume(value);
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    this.applyMasterGain();
    saveAudioPrefs({ volume: this.volume, muted: this.muted });
    return this.volume;
  }

  public setMuted(muted: boolean): boolean {
    this.muted = muted;
    this.applyMasterGain();
    if (this.muted) this.clearFlybyVoices();
    saveAudioPrefs({ volume: this.volume, muted: this.muted });
    return this.muted;
  }

  public toggleMute(): boolean {
    return this.setMuted(!this.muted);
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.muted ? 0 : this.volume;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.015);
  }

  public setListener(x: number, y: number, vx = 0, vy = 0): void {
    this.listenerX = x;
    this.listenerY = y;
    this.listenerVx = vx;
    this.listenerVy = vy;
  }

  /**
   * Drives the dynamic cinematic slow-motion low-pass sweep (20kHz -> ~600Hz)
   * and gentle pitch drop whenever round-end slow motion engages.
   */
  public setSlowMotion(timeScale: number): void {
    const clamped = Math.max(0.2, Math.min(1, timeScale));
    if (Math.abs(clamped - this.timeScale) < 0.005) return;
    this.timeScale = clamped;
    this.pitchScale = computeSlowMoPitch(clamped);

    if (this.ctx && this.slowMoFilter) {
      const now = this.ctx.currentTime;
      const targetFreq = computeSlowMoCutoff(clamped);
      const tau = clamped < 0.99 ? 0.09 : 0.055; // smooth dip in, crisp snap back
      this.slowMoFilter.frequency.cancelScheduledValues(now);
      this.slowMoFilter.frequency.setTargetAtTime(targetFreq, now, tau);
    }
  }

  /**
   * Creates a subtle short dark-arena Impulse Response for natural spatial depth.
   */
  private createArenaImpulseResponse(ctx: AudioContext, duration = 0.56): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lpState = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, 3.2);
        // Gentle early-reflection clusters for cavernous metal-hall read without mud
        const early =
          i === Math.floor(0.011 * ctx.sampleRate) ||
          i === Math.floor((0.023 + ch * 0.004) * ctx.sampleRate) ||
          i === Math.floor((0.041 + ch * 0.007) * ctx.sampleRate)
            ? 0.45
            : 0;
        const white = Math.random() * 2 - 1;
        // One-pole low-pass inside IR keeps reverb tail silky dark
        lpState = lpState * 0.72 + white * 0.28;
        data[i] = (lpState * env * 0.75 + early) * (ch === 0 ? 1 : 0.97);
      }
    }
    return buffer;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.8);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private jitter(amount = 0.04): number {
    return 1 + (Math.random() * 2 - 1) * amount;
  }

  private canPlay(): boolean {
    return Boolean(!this.muted && this.volume > 0.001 && this.ctx && this.dryBus && this.wetBus);
  }

  private safeDisconnect(...nodes: Array<AudioNode | null | undefined>): void {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n) continue;
      try {
        n.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
    }
  }

  private createVoiceBus(opts: SpatialSoundOptions): {
    input: AudioNode;
    nodes: AudioNode[];
    gainScale: number;
    dopplerRate: number;
  } {
    const ctx = this.ctx!;
    const dryBus = this.dryBus!;
    const wetBus = this.wetBus!;

    const isSpatial = opts.spatial !== false && opts.x !== undefined && opts.y !== undefined;
    const spatial = isSpatial
      ? computeSpatialParams(
          this.listenerX,
          this.listenerY,
          opts.x!,
          opts.y!,
          opts.maxDist ?? SPATIAL_DEFAULT_MAX_DIST,
          opts.vx ?? 0,
          opts.vy ?? 0,
          this.listenerVx,
          this.listenerVy
        )
      : { pan: 0, gain: 1, lowpassFreq: 20000, dopplerRate: 1, distance: 0 };

    const outGain = ctx.createGain();
    outGain.gain.value = (opts.volume ?? 1) * spatial.gain;

    const nodes: AudioNode[] = [outGain];
    let head: AudioNode = outGain;

    // Headphone stereo panning
    if (typeof ctx.createStereoPanner === 'function' && isSpatial) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = spatial.pan;
      panner.connect(outGain);
      head = panner;
      nodes.push(panner);
    }

    // Air-absorption low-pass filter for distant sounds
    if (isSpatial && spatial.lowpassFreq < 17500) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = spatial.lowpassFreq;
      lp.Q.value = 0.5;
      lp.connect(head);
      head = lp;
      nodes.push(lp);
    }

    outGain.connect(dryBus);

    // Subtle distance-aware reverb send (slightly wetter far away for arena depth)
    const baseReverb = opts.reverbSend ?? (isSpatial ? 0.14 + (1 - spatial.gain) * 0.24 : 0.12);
    if (baseReverb > 0.01) {
      const send = ctx.createGain();
      send.gain.value = baseReverb;
      outGain.connect(send);
      send.connect(wetBus);
      nodes.push(send);
    }

    return {
      input: head,
      nodes,
      gainScale: (opts.volume ?? 1) * spatial.gain,
      dopplerRate: spatial.dopplerRate,
    };
  }

  /**
   * Public reusable spatial audio helper. Routes any layered oscillator/noise voice
   * through headphone StereoPannerNode, distance attenuation, air absorption, and arena reverb.
   */
  public playSpatialSound(
    x: number | undefined,
    y: number | undefined,
    options: Omit<SpatialSoundOptions, 'x' | 'y'> & {
      build: (ctx: AudioContext, target: AudioNode, now: number, pitchMult: number, cleanup: (src: AudioScheduledSourceNode, extra?: AudioNode[]) => void) => void;
    }
  ): void {
    if (!this.canPlay() || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const bus = this.createVoiceBus({ ...options, x, y });
    const pitchMult = this.pitchScale * bus.dopplerRate;
    let remaining = 0;
    const extraAll: AudioNode[] = [];

    const cleanup = (src: AudioScheduledSourceNode, extra: AudioNode[] = []) => {
      remaining += 1;
      for (let i = 0; i < extra.length; i++) extraAll.push(extra[i]);
      src.onended = () => {
        this.safeDisconnect(src);
        remaining -= 1;
        if (remaining <= 0) {
          this.safeDisconnect(...extraAll, ...bus.nodes);
        }
      };
    };

    options.build(ctx, bus.input, now, pitchMult, cleanup);

    if (remaining === 0) {
      this.safeDisconnect(...bus.nodes);
    }
  }

  private addTone(
    ctx: AudioContext,
    target: AudioNode,
    cleanup: (src: AudioScheduledSourceNode, extra?: AudioNode[]) => void,
    cfg: {
      type: OscillatorType;
      f0: number;
      f1: number;
      start: number;
      dur: number;
      vol: number;
      attack?: number;
      filterType?: BiquadFilterType;
      filterF0?: number;
      filterF1?: number;
      q?: number;
    }
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = cfg.type;
    osc.frequency.setValueAtTime(Math.max(20, cfg.f0), cfg.start);
    if (Math.abs(cfg.f1 - cfg.f0) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, cfg.f1), cfg.start + cfg.dur);
    }

    const atk = cfg.attack ?? 0.004;
    gain.gain.setValueAtTime(0.0008, cfg.start);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, cfg.vol), cfg.start + atk);
    gain.gain.exponentialRampToValueAtTime(0.0008, cfg.start + cfg.dur + 0.015);

    const extra: AudioNode[] = [gain];
    if (cfg.filterF0 && cfg.filterType) {
      const f = ctx.createBiquadFilter();
      f.type = cfg.filterType;
      f.frequency.setValueAtTime(Math.max(40, cfg.filterF0), cfg.start);
      if (cfg.filterF1) {
        f.frequency.exponentialRampToValueAtTime(Math.max(40, cfg.filterF1), cfg.start + cfg.dur);
      }
      if (cfg.q !== undefined) f.Q.value = cfg.q;
      osc.connect(f);
      f.connect(gain);
      extra.push(f);
    } else {
      osc.connect(gain);
    }
    gain.connect(target);
    cleanup(osc, extra);
    osc.start(cfg.start);
    osc.stop(cfg.start + cfg.dur + 0.025);
  }

  private addNoise(
    ctx: AudioContext,
    target: AudioNode,
    cleanup: (src: AudioScheduledSourceNode, extra?: AudioNode[]) => void,
    cfg: {
      start: number;
      dur: number;
      vol: number;
      filterType: BiquadFilterType;
      f0: number;
      f1?: number;
      q?: number;
      attack?: number;
    }
  ): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const offset = Math.random() * Math.max(0, this.noiseBuffer.duration - cfg.dur - 0.05);

    const filter = ctx.createBiquadFilter();
    filter.type = cfg.filterType;
    filter.frequency.setValueAtTime(Math.max(40, cfg.f0), cfg.start);
    if (cfg.f1) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, cfg.f1), cfg.start + cfg.dur);
    }
    if (cfg.q !== undefined) filter.Q.value = cfg.q;

    const gain = ctx.createGain();
    const atk = cfg.attack ?? 0.003;
    gain.gain.setValueAtTime(0.0008, cfg.start);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, cfg.vol), cfg.start + atk);
    gain.gain.exponentialRampToValueAtTime(0.0008, cfg.start + cfg.dur + 0.01);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(target);
    cleanup(src, [filter, gain]);
    src.start(cfg.start, offset);
    src.stop(cfg.start + cfg.dur + 0.02);
  }

  // --- Dynamic Flyby Doppler Loops (Sawblades, Boomerangs, Vortex Orbs) ---

  public syncFlybyVoices(projectiles: Projectile[], _dt: number): void {
    if (!this.canPlay() || !this.ctx || !this.dryBus) {
      this.clearFlybyVoices();
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const activeIds = new Set<number>();

    // Prioritize closest looping projectiles
    const candidates: Array<{ p: Projectile; dist: number; kind: FlybyVoice['kind'] }> = [];
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      let kind: FlybyVoice['kind'] | null = null;
      if (p.isSawblade) kind = 'sawblade';
      else if (p.boomerangOwner) kind = 'boomerang';
      else if (p.isVortexOrb) kind = 'vortex';
      if (!kind) continue;
      const dist = Math.hypot(p.x - this.listenerX, p.y - this.listenerY);
      if (dist < 1350) {
        candidates.push({ p, dist, kind });
      }
    }
    candidates.sort((a, b) => a.dist - b.dist);
    const keep = candidates.slice(0, MAX_FLYBY_VOICES);

    for (let i = 0; i < keep.length; i++) {
      const { p, kind } = keep[i];
      activeIds.add(p.id);
      let voice = this.flybyVoices.get(p.id);
      if (!voice) {
        voice = this.createFlybyVoice(ctx, kind);
        this.flybyVoices.set(p.id, voice);
      }

      const sp = computeSpatialParams(
        this.listenerX,
        this.listenerY,
        p.x,
        p.y,
        1250,
        p.vx,
        p.vy,
        this.listenerVx,
        this.listenerVy
      );
      const speedNorm = Math.min(1.4, Math.hypot(p.vx, p.vy) / 680);
      const doppler = sp.dopplerRate * this.pitchScale;

      if (voice.panner) {
        voice.panner.pan.setTargetAtTime(sp.pan, now, 0.025);
      }

      if (kind === 'sawblade') {
        const gainVal = sp.gain * (0.042 + speedNorm * 0.028);
        voice.gain.gain.setTargetAtTime(gainVal, now, 0.03);
        voice.primaryOsc.frequency.setTargetAtTime(voice.baseFreq * doppler * (0.9 + speedNorm * 0.18), now, 0.03);
        voice.filter.frequency.setTargetAtTime(Math.min(sp.lowpassFreq, 2400 + speedNorm * 1400), now, 0.03);
      } else if (kind === 'boomerang') {
        const gainVal = sp.gain * (0.038 + speedNorm * 0.024);
        voice.gain.gain.setTargetAtTime(gainVal, now, 0.03);
        voice.primaryOsc.frequency.setTargetAtTime(voice.baseFreq * doppler * (0.85 + speedNorm * 0.25), now, 0.03);
        voice.filter.frequency.setTargetAtTime(Math.min(sp.lowpassFreq, 920 + speedNorm * 950), now, 0.03);
      } else {
        // Vortex orb deep resonant hum
        const gainVal = sp.gain * 0.09;
        voice.gain.gain.setTargetAtTime(gainVal, now, 0.04);
        voice.primaryOsc.frequency.setTargetAtTime(voice.baseFreq * doppler, now, 0.04);
        if (voice.subOsc) {
          voice.subOsc.frequency.setTargetAtTime(voice.baseFreq * 1.498 * doppler, now, 0.04);
        }
        voice.filter.frequency.setTargetAtTime(Math.min(sp.lowpassFreq, 540), now, 0.04);
      }
    }

    // Tear down finished voices
    for (const [id, voice] of this.flybyVoices) {
      if (!activeIds.has(id)) {
        this.disposeFlybyVoice(voice);
        this.flybyVoices.delete(id);
      }
    }
  }

  private createFlybyVoice(ctx: AudioContext, kind: FlybyVoice['kind']): FlybyVoice {
    const primaryOsc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;

    let subOsc: OscillatorNode | null = null;
    let noiseSrc: AudioBufferSourceNode | null = null;
    let baseFreq = 220;

    if (kind === 'sawblade') {
      baseFreq = 290;
      primaryOsc.type = 'sawtooth';
      primaryOsc.frequency.value = baseFreq;
      filter.type = 'bandpass';
      filter.frequency.value = 2600;
      filter.Q.value = 3.2;
      if (this.noiseBuffer) {
        noiseSrc = ctx.createBufferSource();
        noiseSrc.buffer = this.noiseBuffer;
        noiseSrc.loop = true;
        const ng = ctx.createGain();
        ng.gain.value = 0.25;
        noiseSrc.connect(ng);
        ng.connect(filter);
        noiseSrc.start();
      }
    } else if (kind === 'boomerang') {
      baseFreq = 165;
      primaryOsc.type = 'triangle';
      primaryOsc.frequency.value = baseFreq;
      filter.type = 'bandpass';
      filter.frequency.value = 1100;
      filter.Q.value = 2.1;
      if (this.noiseBuffer) {
        noiseSrc = ctx.createBufferSource();
        noiseSrc.buffer = this.noiseBuffer;
        noiseSrc.loop = true;
        const ng = ctx.createGain();
        ng.gain.value = 0.55;
        noiseSrc.connect(ng);
        ng.connect(filter);
        noiseSrc.start();
      }
    } else {
      baseFreq = 72;
      primaryOsc.type = 'sine';
      primaryOsc.frequency.value = baseFreq;
      subOsc = ctx.createOscillator();
      subOsc.type = 'triangle';
      subOsc.frequency.value = baseFreq * 1.498;
      const sg = ctx.createGain();
      sg.gain.value = 0.45;
      subOsc.connect(sg);
      sg.connect(filter);
      subOsc.start();
      filter.type = 'lowpass';
      filter.frequency.value = 520;
      filter.Q.value = 2.4;
    }

    gain.gain.value = 0.0001;
    primaryOsc.connect(filter);
    filter.connect(gain);
    if (panner) {
      gain.connect(panner);
      panner.connect(this.dryBus!);
    } else {
      gain.connect(this.dryBus!);
    }

    primaryOsc.start();
    return { kind, primaryOsc, subOsc, noiseSrc, filter, panner, gain, baseFreq };
  }

  private disposeFlybyVoice(voice: FlybyVoice): void {
    try {
      const now = this.ctx?.currentTime ?? 0;
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0.0001, now, 0.015);
      const stopAt = now + 0.06;
      voice.primaryOsc.onended = () => {
        this.safeDisconnect(
          voice.primaryOsc,
          voice.subOsc,
          voice.noiseSrc,
          voice.filter,
          voice.gain,
          voice.panner
        );
      };
      voice.primaryOsc.stop(stopAt);
      voice.subOsc?.stop(stopAt);
      voice.noiseSrc?.stop(stopAt);
    } catch {
      this.safeDisconnect(
        voice.primaryOsc,
        voice.subOsc,
        voice.noiseSrc,
        voice.filter,
        voice.gain,
        voice.panner
      );
    }
  }

  public clearFlybyVoices(): void {
    for (const voice of this.flybyVoices.values()) {
      this.disposeFlybyVoice(voice);
    }
    this.flybyVoices.clear();
  }

  // --- Movement & Spatial Foley ---

  public playJump(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.08,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.04) * p;
        // Airy upward whoosh + crisp body lift
        this.addTone(ctx, target, cleanup, {
          type: 'triangle',
          f0: 175 * j,
          f1: 420 * j,
          start: now,
          dur: 0.095,
          vol: 0.075,
        });
        this.addNoise(ctx, target, cleanup, {
          start: now,
          dur: 0.09,
          vol: 0.032,
          filterType: 'bandpass',
          f0: 680 * j,
          f1: 2100 * j,
          q: 1.5,
        });
      },
    });
  }

  public playLand(impactSpeed: number, x?: number, y?: number): void {
    const intensity = Math.min(1, Math.max(0.18, impactSpeed / 880));
    this.playSpatialSound(x, y, {
      reverbSend: 0.14 * intensity,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.04) * p;
        // Sub-bass heel thud
        this.addTone(ctx, target, cleanup, {
          type: 'sine',
          f0: (108 + intensity * 32) * j,
          f1: 38 * j,
          start: now,
          dur: 0.09 + intensity * 0.05,
          vol: 0.13 * intensity,
        });
        // Subtle floor grit transient
        this.addNoise(ctx, target, cleanup, {
          start: now,
          dur: 0.055 + intensity * 0.04,
          vol: 0.065 * intensity,
          filterType: 'bandpass',
          f0: 420 * j,
          f1: 180 * j,
          q: 1.2,
        });
      },
    });
  }

  public playStep(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.05,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.04) * p;
        this.addNoise(ctx, target, cleanup, {
          start: now,
          dur: 0.032,
          vol: 0.022,
          filterType: 'bandpass',
          f0: 980 * j,
          q: 2.3,
        });
        this.addTone(ctx, target, cleanup, {
          type: 'sine',
          f0: 110 * j,
          f1: 60 * j,
          start: now,
          dur: 0.024,
          vol: 0.015,
        });
      },
    });
  }

  public playDash(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.16,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.04) * p;
        // Airy stereo high-velocity sweep
        this.addNoise(ctx, target, cleanup, {
          start: now,
          dur: 0.16,
          vol: 0.13,
          filterType: 'bandpass',
          f0: 2100 * j,
          f1: 360 * j,
          q: 0.9,
          attack: 0.008,
        });
        // Punchy sub kick impulse
        this.addTone(ctx, target, cleanup, {
          type: 'sine',
          f0: 220 * j,
          f1: 58 * j,
          start: now,
          dur: 0.12,
          vol: 0.11,
        });
      },
    });
  }

  public playDashReady(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      spatial: false,
      reverbSend: 0.14,
      build: (ctx, target, now, p, cleanup) => {
        this.addTone(ctx, target, cleanup, {
          type: 'sine',
          f0: 760 * p,
          f1: 1140 * p,
          start: now,
          dur: 0.065,
          vol: 0.028,
        });
      },
    });
  }

  public playWallSlideSpark(x?: number, y?: number): void {
    if (!this.ctx) return;
    const nowSec = this.ctx.currentTime;
    if (nowSec - this.lastWallSparkAt < 0.055) return;
    this.lastWallSparkAt = nowSec;
    this.playSpatialSound(x, y, {
      reverbSend: 0.06,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.06) * p;
        // Metallic friction hiss
        this.addNoise(ctx, target, cleanup, {
          start: now,
          dur: 0.048,
          vol: 0.024,
          filterType: 'bandpass',
          f0: 3200 * j,
          f1: 2100 * j,
          q: 2.8,
        });
      },
    });
  }

  public playWallJump(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.12,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.04) * p;
        this.addTone(ctx, target, cleanup, {
          type: 'triangle',
          f0: 210 * j,
          f1: 520 * j,
          start: now,
          dur: 0.095,
          vol: 0.09,
        });
        this.addNoise(ctx, target, cleanup, {
          start: now,
          dur: 0.06,
          vol: 0.045,
          filterType: 'highpass',
          f0: 1400 * j,
        });
      },
    });
  }

  public playCasingClink(x?: number, y?: number, impactSpeed = 200): void {
    if (!this.ctx) return;
    const nowSec = this.ctx.currentTime;
    if (nowSec - this.lastCasingClinkAt < 0.058) return;
    this.lastCasingClinkAt = nowSec;

    const velScale = Math.min(1.2, Math.max(0.45, impactSpeed / 320));
    this.playSpatialSound(x, y, {
      reverbSend: 0.24,
      maxDist: 920,
      build: (ctx, target, now, p, cleanup) => {
        const base = (4100 + Math.random() * 1450) * p;
        // Two inharmonic metallic partials for authentic tiny brass ring
        this.addTone(ctx, target, cleanup, {
          type: 'sine',
          f0: base,
          f1: base * 0.94,
          start: now,
          dur: 0.045,
          vol: 0.018 * velScale,
          attack: 0.001,
        });
        this.addTone(ctx, target, cleanup, {
          type: 'triangle',
          f0: base * 1.61,
          f1: base * 1.54,
          start: now,
          dur: 0.028,
          vol: 0.01 * velScale,
          attack: 0.001,
        });
      },
    });
  }

  // --- 15 Distinct Multi-Layered Weapon Signatures ---

  public playShoot(weaponId: WeaponId, volumeScale = 1, x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      volume: volumeScale,
      reverbSend: weaponId === 'heavy' || weaponId === 'shotgun' || weaponId === 'railgun' || weaponId === 'mortar' ? 0.24 : 0.14,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.04) * p;
        switch (weaponId) {
          case 'heavy':
            // Magnum sub-crack + chamber punch + crisp brass transient
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 195 * j, f1: 36 * j, start: now, dur: 0.24, vol: 0.24 });
            this.addTone(ctx, target, cleanup, { type: 'sawtooth', f0: 280 * j, f1: 68 * j, start: now, dur: 0.16, vol: 0.11, filterType: 'lowpass', filterF0: 1900, filterF1: 280 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.21, vol: 0.23, filterType: 'bandpass', f0: 1350 * j, f1: 360 * j, q: 0.7 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.028, vol: 0.15, filterType: 'highpass', f0: 3200 * j });
            return;

          case 'light':
            // Snappy suppressed tactical pistol pop
            this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 340 * j, f1: 78 * j, start: now, dur: 0.09, vol: 0.14 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.075, vol: 0.14, filterType: 'bandpass', f0: 2200 * j, f1: 820 * j, q: 1.2 });
            return;

          case 'fast':
            // Tight rapid SMG mechanical bark
            this.addTone(ctx, target, cleanup, { type: 'square', f0: 410 * j, f1: 115 * j, start: now, dur: 0.052, vol: 0.06, filterType: 'lowpass', filterF0: 2200, filterF1: 620 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.048, vol: 0.1, filterType: 'bandpass', f0: 2700 * j, f1: 1100 * j, q: 1.6 });
            return;

          case 'shotgun':
            // Wide chest-punch boom + scatter crack + metallic rack rattle
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 155 * j, f1: 30 * j, start: now, dur: 0.29, vol: 0.28 });
            this.addTone(ctx, target, cleanup, { type: 'sawtooth', f0: 185 * j, f1: 42 * j, start: now, dur: 0.21, vol: 0.13, filterType: 'lowpass', filterF0: 1300, filterF1: 220 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.27, vol: 0.28, filterType: 'bandpass', f0: 920 * j, f1: 240 * j, q: 0.5 });
            this.addNoise(ctx, target, cleanup, { start: now + 0.02, dur: 0.06, vol: 0.12, filterType: 'highpass', f0: 2600 * j });
            return;

          case 'railgun':
            // Razor supersonic crack + sub-bass plasma release + shimmering harmonic tail
            this.addTone(ctx, target, cleanup, { type: 'sawtooth', f0: 1180 * j, f1: 48 * j, start: now, dur: 0.38, vol: 0.2, filterType: 'lowpass', filterF0: 4200, filterF1: 260 });
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 180 * j, f1: 28 * j, start: now, dur: 0.34, vol: 0.24 });
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 2140 * j, f1: 420 * j, start: now, dur: 0.26, vol: 0.09 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.25, vol: 0.2, filterType: 'bandpass', f0: 2800 * j, f1: 480 * j, q: 0.8 });
            return;

          case 'sawblade':
            // Pneumatic metallic launcher whirr + ringing steel launch ping
            this.addTone(ctx, target, cleanup, { type: 'sawtooth', f0: 660 * j, f1: 260 * j, start: now, dur: 0.16, vol: 0.095, filterType: 'bandpass', filterF0: 2400, filterF1: 900, q: 2.2 });
            this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 1480 * j, f1: 1120 * j, start: now, dur: 0.11, vol: 0.065 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.14, vol: 0.1, filterType: 'bandpass', f0: 3400 * j, q: 2.6 });
            return;

          case 'sticky':
            // Pressurized tube thwump + suction click
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 255 * j, f1: 72 * j, start: now, dur: 0.15, vol: 0.17 });
            this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 620 * j, f1: 220 * j, start: now, dur: 0.04, vol: 0.06 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.09, vol: 0.09, filterType: 'bandpass', f0: 680 * j, q: 1.4 });
            return;

          case 'boomerang':
            // Clean wrist-flick spinning air slice
            this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 290 * j, f1: 760 * j, start: now, dur: 0.12, vol: 0.08 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.16, vol: 0.09, filterType: 'bandpass', f0: 1100 * j, f1: 2600 * j, q: 2.0 });
            return;

          case 'vortex':
            // Deep resonant gravity-well release hum + harmonic swell
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 190 * j, f1: 42 * j, start: now, dur: 0.36, vol: 0.2 });
            this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 285 * j, f1: 86 * j, start: now, dur: 0.3, vol: 0.08, filterType: 'lowpass', filterF0: 840, filterF1: 180 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.22, vol: 0.06, filterType: 'bandpass', f0: 520 * j, f1: 180 * j, q: 1.8 });
            return;

          case 'tesla':
            // High-voltage arc crackle + ozone snap
            this.addTone(ctx, target, cleanup, { type: 'sawtooth', f0: 1420 * j, f1: 190 * j, start: now, dur: 0.095, vol: 0.075, filterType: 'bandpass', filterF0: 3600, filterF1: 1200, q: 2.4 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.11, vol: 0.14, filterType: 'highpass', f0: 2900 * j });
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 120 * j, f1: 60 * j, start: now, dur: 0.07, vol: 0.07 });
            return;

          case 'pulse':
            // Crisp futuristic pulse dart
            this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 580 * j, f1: 155 * j, start: now, dur: 0.062, vol: 0.09 });
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 1160 * j, f1: 480 * j, start: now, dur: 0.045, vol: 0.045 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.045, vol: 0.075, filterType: 'bandpass', f0: 2400 * j, q: 1.6 });
            return;

          case 'minigun':
            // Heavy rotary metallic punch kept crisp so sustained fire stays clean
            this.addTone(ctx, target, cleanup, { type: 'square', f0: 270 * j, f1: 78 * j, start: now, dur: 0.046, vol: 0.058, filterType: 'lowpass', filterF0: 1850, filterF1: 480 });
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 130 * j, f1: 48 * j, start: now, dur: 0.042, vol: 0.08 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.044, vol: 0.095, filterType: 'bandpass', f0: 1950 * j, q: 1.3 });
            return;

          case 'laser':
            // Focused glassy dual-harmonic beam sting
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 1380 * j, f1: 390 * j, start: now, dur: 0.13, vol: 0.1 });
            this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 2420 * j, f1: 780 * j, start: now, dur: 0.095, vol: 0.055 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.055, vol: 0.045, filterType: 'highpass', f0: 3600 * j });
            return;

          case 'harpoon':
            // Mechanical chain-snap + spring steel twang
            this.addTone(ctx, target, cleanup, { type: 'sawtooth', f0: 460 * j, f1: 115 * j, start: now, dur: 0.14, vol: 0.11, filterType: 'bandpass', filterF0: 1800, filterF1: 600, q: 1.9 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.042, vol: 0.15, filterType: 'highpass', f0: 2800 * j });
            this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 1620 * j, f1: 920 * j, start: now + 0.025, dur: 0.09, vol: 0.055 });
            return;

          case 'mortar':
            // Deep hollow tube thoomp
            this.addTone(ctx, target, cleanup, { type: 'sine', f0: 168 * j, f1: 34 * j, start: now, dur: 0.27, vol: 0.26 });
            this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 240 * j, f1: 95 * j, start: now, dur: 0.12, vol: 0.08 });
            this.addNoise(ctx, target, cleanup, { start: now, dur: 0.18, vol: 0.17, filterType: 'bandpass', f0: 480 * j, f1: 160 * j, q: 0.85 });
            return;
        }
      },
    });
  }

  public playSawbladeClang(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.24,
      build: (ctx, target, now, p, cleanup) => {
        const base = 1880 * this.jitter(0.06) * p;
        // Inharmonic steel ring partials for realistic circular-saw clang
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: base, f1: base * 0.72, start: now, dur: 0.14, vol: 0.09, attack: 0.001 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: base * 1.47, f1: base * 1.18, start: now, dur: 0.12, vol: 0.055, attack: 0.001 });
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.04, vol: 0.09, filterType: 'highpass', f0: 2600 });
      },
    });
  }

  public playStickyBeep(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.14,
      build: (ctx, target, now, p, cleanup) => {
        this.addTone(ctx, target, cleanup, {
          type: 'sine',
          f0: 1560 * p,
          f1: 1480 * p,
          start: now,
          dur: 0.06,
          vol: 0.08,
          attack: 0.002,
        });
      },
    });
  }

  public playRailgunCharge(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.22,
      build: (ctx, target, now, p, cleanup) => {
        // Rising dual capacitor whine
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 220 * p, f1: 1240 * p, start: now, dur: 0.34, vol: 0.08, attack: 0.04 });
        this.addTone(ctx, target, cleanup, { type: 'sawtooth', f0: 110 * p, f1: 620 * p, start: now, dur: 0.34, vol: 0.032, attack: 0.06, filterType: 'lowpass', filterF0: 600, filterF1: 2800 });
      },
    });
  }

  // --- 2-Stage Mechanical Reload & Pickups ---

  public playReloadEject(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.12,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.03) * p;
        // Stage 1: sharp metallic mag-release latch click + slide drop
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.022, vol: 0.085, filterType: 'highpass', f0: 2800 * j });
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 760 * j, f1: 310 * j, start: now, dur: 0.048, vol: 0.075 });
      },
    });
  }

  public playReloadSnap(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.14,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.03) * p;
        // Stage 2: firm seat clack + crisp bolt lock-in
        this.addTone(ctx, target, cleanup, { type: 'square', f0: 520 * j, f1: 880 * j, start: now, dur: 0.034, vol: 0.045, filterType: 'lowpass', filterF0: 2200 });
        this.addNoise(ctx, target, cleanup, { start: now + 0.048, dur: 0.026, vol: 0.11, filterType: 'bandpass', f0: 2600 * j, q: 2.0 });
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 1080 * j, f1: 1420 * j, start: now + 0.05, dur: 0.055, vol: 0.068 });
      },
    });
  }

  public playPickup(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.18,
      build: (ctx, target, now, p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 460 * p, f1: 690 * p, start: now, dur: 0.065, vol: 0.08 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 690 * p, f1: 1040 * p, start: now + 0.04, dur: 0.09, vol: 0.065 });
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.025, vol: 0.055, filterType: 'highpass', f0: 2400 });
      },
    });
  }

  // --- Combat Feedback, ROUNDS Block & Parry ---

  public playHitTick(x?: number, y?: number): void {
    if (!this.ctx) return;
    const nowSec = this.ctx.currentTime;
    if (nowSec - this.lastHitAt > HIT_COMBO_RESET_SEC) {
      this.hitComboCount = 0;
    } else {
      this.hitComboCount = Math.min(HIT_COMBO_MAX_STACKS, this.hitComboCount + 1);
    }
    this.lastHitAt = nowSec;
    const comboMult = computeHitComboPitch(this.hitComboCount);

    this.playSpatialSound(x, y, {
      spatial: false,
      reverbSend: 0.08,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.03) * p * comboMult;
        // Crisp tactile hit-marker tick rising on consecutive hits
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 1520 * j, f1: 920 * j, start: now, dur: 0.038, vol: 0.075, attack: 0.001 });
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.018, vol: 0.065, filterType: 'highpass', f0: 3600 });
      },
    });
  }

  public playKill(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.28,
      build: (ctx, target, now, p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 210 * p, f1: 42 * p, start: now, dur: 0.22, vol: 0.19 });
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.14, vol: 0.14, filterType: 'bandpass', f0: 1400 * p, f1: 380 * p, q: 1.0 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 880 * p, f1: 1320 * p, start: now + 0.02, dur: 0.16, vol: 0.068 });
      },
    });
  }

  public playRicochetPing(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.22,
      build: (ctx, target, now, p, cleanup) => {
        const f0 = 2480 * this.jitter(0.06) * p;
        this.addTone(ctx, target, cleanup, { type: 'sine', f0, f1: f0 * 0.34, start: now, dur: 0.15, vol: 0.08, attack: 0.001 });
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: f0 * 1.4, f1: f0 * 0.62, start: now, dur: 0.06, vol: 0.035, attack: 0.001 });
      },
    });
  }

  public playBlock(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.26,
      build: (ctx, target, now, p, cleanup) => {
        // Glassy resonant energy dome activation chime + firm sub body
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 210 * p, f1: 520 * p, start: now, dur: 0.14, vol: 0.15 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 880 * p, f1: 1320 * p, start: now, dur: 0.22, vol: 0.065 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 1760 * p, f1: 1620 * p, start: now + 0.01, dur: 0.18, vol: 0.035 });
      },
    });
  }

  public playBlockDeflect(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.3,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.04) * p;
        // Punchy metallic PARRY ring!
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 1480 * j, f1: 2240 * j, start: now, dur: 0.09, vol: 0.11, attack: 0.001 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 2217 * j, f1: 1980 * j, start: now, dur: 0.24, vol: 0.08, attack: 0.001 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 312 * j, f1: 110 * j, start: now, dur: 0.12, vol: 0.1 });
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.035, vol: 0.11, filterType: 'highpass', f0: 3000 });
      },
    });
  }

  // --- Arena Gimmicks & Hazards ---

  public playJumpPad(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.2,
      build: (ctx, target, now, p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 150 * p, f1: 690 * p, start: now, dur: 0.18, vol: 0.14 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 320 * p, f1: 1080 * p, start: now + 0.02, dur: 0.14, vol: 0.06 });
      },
    });
  }

  public playPortalWarp(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.32,
      build: (ctx, target, now, p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 290 * p, f1: 1180 * p, start: now, dur: 0.095, vol: 0.1 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 1180 * p, f1: 220 * p, start: now + 0.095, dur: 0.14, vol: 0.085 });
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.2, vol: 0.06, filterType: 'bandpass', f0: 800 * p, f1: 2600 * p, q: 2.0 });
      },
    });
  }

  public playLavaSizzle(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.22,
      build: (ctx, target, now, p, cleanup) => {
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.3, vol: 0.17, filterType: 'bandpass', f0: 2100 * p, f1: 480 * p, q: 1.2 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 110 * p, f1: 44 * p, start: now, dur: 0.22, vol: 0.1 });
      },
    });
  }

  public playBlockCrack(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.18,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.06) * p;
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.085, vol: 0.09, filterType: 'bandpass', f0: 980 * j, q: 2.0 });
      },
    });
  }

  public playBlockShatter(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.26,
      build: (ctx, target, now, p, cleanup) => {
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.28, vol: 0.19, filterType: 'lowpass', f0: 1700 * p, f1: 240 * p });
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 155 * p, f1: 40 * p, start: now, dur: 0.22, vol: 0.15 });
      },
    });
  }

  public playExplosion(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      maxDist: 1750,
      reverbSend: 0.34,
      build: (ctx, target, now, p, cleanup) => {
        // Layered chest-shaking sub boom + filtered roar + debris crackle
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 125 * p, f1: 26 * p, start: now, dur: 0.48, vol: 0.32 });
        this.addTone(ctx, target, cleanup, { type: 'sawtooth', f0: 145 * p, f1: 30 * p, start: now, dur: 0.42, vol: 0.18, filterType: 'lowpass', filterF0: 660, filterF1: 88 });
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.46, vol: 0.28, filterType: 'lowpass', f0: 1650 * p, f1: 160 * p });
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.09, vol: 0.18, filterType: 'highpass', f0: 2400 });
      },
    });
  }

  public playLaserCharge(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.24,
      build: (ctx, target, now, p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 250 * p, f1: 790 * p, start: now, dur: 0.56, vol: 0.042, attack: 0.12 });
      },
    });
  }

  public playLaserFire(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.26,
      build: (ctx, target, now, p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'sawtooth', f0: 540 * p, f1: 105 * p, start: now, dur: 0.27, vol: 0.085, filterType: 'lowpass', filterF0: 2400, filterF1: 320 });
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.18, vol: 0.09, filterType: 'bandpass', f0: 1800 * p, f1: 420 * p, q: 1.4 });
      },
    });
  }

  public playCrumbleShake(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.16,
      build: (ctx, target, now, p, cleanup) => {
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.18, vol: 0.075, filterType: 'lowpass', f0: 440 * p });
      },
    });
  }

  public playCrumbleBreak(x?: number, y?: number): void {
    this.playBlockShatter(x, y);
  }

  public playPendulumClang(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.3,
      build: (ctx, target, now, p, cleanup) => {
        const j = this.jitter(0.05) * p;
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 360 * j, f1: 145 * j, start: now, dur: 0.22, vol: 0.12 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 940 * j, f1: 680 * j, start: now, dur: 0.18, vol: 0.055 });
      },
    });
  }

  public playVortex(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.35,
      build: (ctx, target, now, p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 145 * p, f1: 52 * p, start: now, dur: 0.52, vol: 0.18, attack: 0.05 });
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 218 * p, f1: 78 * p, start: now, dur: 0.44, vol: 0.06, attack: 0.06 });
      },
    });
  }

  public playHealPulse(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.22,
      build: (ctx, target, now, p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 523.25 * p, f1: 783.99 * p, start: now, dur: 0.16, vol: 0.045, attack: 0.015 });
      },
    });
  }

  public playPhoenixRevive(x?: number, y?: number): void {
    this.playSpatialSound(x, y, {
      reverbSend: 0.34,
      build: (ctx, target, now, p, cleanup) => {
        const freqs = [293.66, 440, 587.33, 880];
        freqs.forEach((freq, idx) => {
          this.addTone(ctx, target, cleanup, {
            type: 'sawtooth',
            f0: freq * p,
            f1: freq * 1.15 * p,
            start: now + idx * 0.04,
            dur: 0.48,
            vol: 0.075,
            attack: 0.02,
            filterType: 'lowpass',
            filterF0: 2200,
            filterF1: 480,
          });
        });
      },
    });
  }

  // --- Match Flow, Harmonic Chimes & Sleek UI Ticks ---

  public playUiHover(): void {
    if (!this.ctx) return;
    const nowSec = this.ctx.currentTime;
    if (nowSec - this.lastUiHoverAt < 0.04) return;
    this.lastUiHoverAt = nowSec;
    this.playSpatialSound(undefined, undefined, {
      spatial: false,
      reverbSend: 0.05,
      build: (ctx, target, now, _p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 780, f1: 920, start: now, dur: 0.024, vol: 0.024, attack: 0.002 });
      },
    });
  }

  public playUiClick(): void {
    this.playSpatialSound(undefined, undefined, {
      spatial: false,
      reverbSend: 0.08,
      build: (ctx, target, now, _p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 540, f1: 280, start: now, dur: 0.036, vol: 0.05, attack: 0.001 });
        this.addNoise(ctx, target, cleanup, { start: now, dur: 0.014, vol: 0.04, filterType: 'highpass', f0: 2800 });
      },
    });
  }

  public playCardHover(): void {
    this.playSpatialSound(undefined, undefined, {
      spatial: false,
      reverbSend: 0.14,
      build: (ctx, target, now, _p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 640, f1: 820, start: now, dur: 0.04, vol: 0.036, attack: 0.003 });
      },
    });
  }

  public playCardPick(): void {
    this.playSpatialSound(undefined, undefined, {
      spatial: false,
      reverbSend: 0.28,
      build: (ctx, target, now, _p, cleanup) => {
        [440, 659.25, 880, 1174.66].forEach((freq, idx) => {
          this.addTone(ctx, target, cleanup, {
            type: idx === 3 ? 'sine' : 'triangle',
            f0: freq,
            f1: freq * 1.005,
            start: now + idx * 0.042,
            dur: 0.28,
            vol: idx === 3 ? 0.06 : 0.085,
            attack: 0.01,
          });
        });
      },
    });
  }

  public playRoundWinChime(): void {
    this.playSpatialSound(undefined, undefined, {
      spatial: false,
      reverbSend: 0.34,
      build: (ctx, target, now, _p, cleanup) => {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, i) => {
          this.addTone(ctx, target, cleanup, {
            type: i === notes.length - 1 ? 'triangle' : 'sine',
            f0: freq,
            f1: freq * 1.01,
            start: now + i * 0.065,
            dur: 0.42,
            vol: 0.1,
            attack: 0.012,
          });
        });
      },
    });
  }

  public playRoundLoseTone(): void {
    this.playSpatialSound(undefined, undefined, {
      spatial: false,
      reverbSend: 0.3,
      build: (ctx, target, now, _p, cleanup) => {
        this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 290, f1: 140, start: now, dur: 0.4, vol: 0.11, attack: 0.018 });
        this.addTone(ctx, target, cleanup, { type: 'sine', f0: 145, f1: 72, start: now, dur: 0.42, vol: 0.08, attack: 0.02 });
      },
    });
  }

  public playCountdownTick(isFight: boolean): void {
    this.playSpatialSound(undefined, undefined, {
      spatial: false,
      reverbSend: isFight ? 0.28 : 0.16,
      build: (ctx, target, now, _p, cleanup) => {
        if (!isFight) {
          this.addTone(ctx, target, cleanup, { type: 'triangle', f0: 520, f1: 440, start: now, dur: 0.095, vol: 0.085, attack: 0.006 });
          return;
        }
        [392.0, 783.99].forEach((freq, idx) => {
          this.addTone(ctx, target, cleanup, {
            type: idx === 0 ? 'sawtooth' : 'triangle',
            f0: freq,
            f1: freq * 1.05,
            start: now,
            dur: 0.24,
            vol: idx === 0 ? 0.095 : 0.085,
            attack: 0.008,
            filterType: 'lowpass',
            filterF0: 2600,
            filterF1: 620,
          });
        });
      },
    });
  }

  public playScreenWipe(): void {
    this.playSpatialSound(undefined, undefined, {
      spatial: false,
      reverbSend: 0.2,
      build: (ctx, target, now, _p, cleanup) => {
        this.addNoise(ctx, target, cleanup, {
          start: now,
          dur: 0.34,
          vol: 0.095,
          filterType: 'bandpass',
          f0: 380,
          f1: 1850,
          q: 1.0,
          attack: 0.1,
        });
      },
    });
  }

  public playVictoryChord(): void {
    this.playSpatialSound(undefined, undefined, {
      spatial: false,
      reverbSend: 0.42,
      build: (ctx, target, now, _p, cleanup) => {
        // Cmaj9 wide warm-bright neon chord
        const freqs = [261.63, 392.0, 493.88, 587.33, 659.25];
        freqs.forEach((f, idx) => {
          this.addTone(ctx, target, cleanup, {
            type: idx === 0 ? 'triangle' : 'sawtooth',
            f0: f,
            f1: f,
            start: now + idx * 0.032,
            dur: 1.5,
            vol: idx === 0 ? 0.11 : 0.055,
            attack: 0.055,
            filterType: 'lowpass',
            filterF0: 440,
            filterF1: 2400,
          });
        });
      },
    });
  }

  public playDefeatDrop(): void {
    this.playSpatialSound(undefined, undefined, {
      spatial: false,
      reverbSend: 0.38,
      build: (ctx, target, now, _p, cleanup) => {
        this.addTone(ctx, target, cleanup, {
          type: 'sawtooth',
          f0: 128,
          f1: 26,
          start: now,
          dur: 1.15,
          vol: 0.22,
          attack: 0.035,
          filterType: 'lowpass',
          filterF0: 480,
          filterF1: 72,
        });
        this.addNoise(ctx, target, cleanup, {
          start: now,
          dur: 0.72,
          vol: 0.09,
          filterType: 'lowpass',
          f0: 640,
          f1: 90,
        });
      },
    });
  }
}
