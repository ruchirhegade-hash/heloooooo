import type { TierId } from './types.ts';

const MUTE_KEY = 'krillion-fc:muted:v1';

type CrowdReaction = 'groan' | 'clap' | 'cheer' | 'roar';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private revealBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private unlocked = false;

  constructor() {
    this.muted = this.readMuted();
  }

  private readMuted(): boolean {
    try {
      return window.localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      window.localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (this.muted) {
      this.fadeOutRevealBus();
    } else {
      this.unlock();
    }
    return this.muted;
  }

  /**
   * Call from the first pointerdown/keydown gesture so iOS Safari and desktop
   * browsers reliably unlock Web Audio before timer-driven cues fire.
   */
  unlock(): void {
    if (typeof window === 'undefined') return;
    const ctx = this.initContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    if (!this.unlocked) {
      try {
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
        this.unlocked = true;
      } catch {
        // ignore unlock failure
      }
    }
  }

  private initContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;

      const ctx = new Ctx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-16, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, ctx.currentTime);
      compressor.release.setValueAtTime(0.16, ctx.currentTime);

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.92, ctx.currentTime);

      master.connect(compressor);
      compressor.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
    }
    return this.ctx;
  }

  private ensureContext(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted) return null;
    const ctx = this.initContext();
    if (!ctx || !this.masterGain) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return { ctx, out: this.masterGain };
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 2.2);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private fadeOutRevealBus(): void {
    if (!this.ctx || !this.revealBus) return;
    const now = this.ctx.currentTime;
    try {
      this.revealBus.gain.cancelScheduledValues(now);
      this.revealBus.gain.setValueAtTime(Math.max(0.0001, this.revealBus.gain.value), now);
      this.revealBus.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    } catch {
      // ignore
    }
    this.revealBus = null;
  }

  private freshRevealBus(ctx: AudioContext, master: GainNode): GainNode {
    this.fadeOutRevealBus();
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1, ctx.currentTime);
    bus.connect(master);
    this.revealBus = bus;
    return bus;
  }

  stopReveal(): void {
    this.fadeOutRevealBus();
  }

  private scheduleTone(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.08,
    endFreq?: number,
  ): void {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    const attack = Math.min(0.015, duration * 0.25);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak), now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  /**
   * FM + AM modulated referee pea-whistle with filtered breath burst.
   */
  private scheduleWhistle(
    ctx: AudioContext,
    dest: AudioNode,
    startOffset: number,
    duration: number,
    baseFreq = 2820,
    peakGain = 0.11,
  ): void {
    const now = ctx.currentTime + startOffset;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peakGain, now + 0.016);
    env.gain.setValueAtTime(peakGain * 0.92, now + Math.max(0.02, duration - 0.035));
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    env.connect(dest);

    const carrierA = ctx.createOscillator();
    const carrierB = ctx.createOscillator();
    carrierA.type = 'sine';
    carrierB.type = 'sine';
    carrierA.frequency.setValueAtTime(baseFreq, now);
    carrierB.frequency.setValueAtTime(baseFreq * 1.018, now);
    // Subtle natural pitch dip at tail
    carrierA.frequency.setValueAtTime(baseFreq, now + Math.max(0.02, duration - 0.05));
    carrierA.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, now + duration);

    // Cork pea rattle LFO (FM + subtle AM)
    const lfo = ctx.createOscillator();
    const fmGain = ctx.createGain();
    const amGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(32, now);
    fmGain.gain.setValueAtTime(78, now);
    amGain.gain.setValueAtTime(peakGain * 0.24, now);

    lfo.connect(fmGain);
    fmGain.connect(carrierA.frequency);
    fmGain.connect(carrierB.frequency);
    lfo.connect(amGain);
    amGain.connect(env.gain);

    const mixA = ctx.createGain();
    const mixB = ctx.createGain();
    mixA.gain.setValueAtTime(0.68, now);
    mixB.gain.setValueAtTime(0.32, now);

    carrierA.connect(mixA);
    carrierB.connect(mixB);
    mixA.connect(env);
    mixB.connect(env);

    // Filtered breath noise layer
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(baseFreq * 1.05, now);
    bp.Q.setValueAtTime(5.5, now);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.exponentialRampToValueAtTime(peakGain * 0.34, now + 0.015);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(bp);
    bp.connect(noiseGain);
    noiseGain.connect(dest);

    carrierA.start(now);
    carrierB.start(now);
    lfo.start(now);
    noise.start(now, Math.random() * 0.5, duration + 0.03);

    const stopAt = now + duration + 0.04;
    carrierA.stop(stopAt);
    carrierB.stop(stopAt);
    lfo.stop(stopAt);
  }

  /**
   * Leather boot-to-ball strike (sub-bass pitch drop + short leather slap transient).
   */
  private scheduleKick(
    ctx: AudioContext,
    dest: AudioNode,
    startOffset: number,
    power = 0.75,
    chipPitch = false,
  ): void {
    const now = ctx.currentTime + startOffset;
    const p = Math.max(0.15, Math.min(1, power));

    // Body thump
    const startFreq = chipPitch ? 240 : 125 + p * 65;
    const endFreq = chipPitch ? 92 : 36 + (1 - p) * 22;
    const dur = chipPitch ? 0.075 : 0.095 + p * 0.065;
    this.scheduleTone(ctx, dest, startFreq, startOffset, dur, 'sine', 0.14 + p * 0.22, endFreq);

    // Leather contact transient
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = chipPitch ? 'bandpass' : 'lowpass';
    filter.frequency.setValueAtTime(chipPitch ? 1450 : 620 + p * 900, now);
    filter.Q.setValueAtTime(chipPitch ? 2.2 : 1.0, now);

    const nGain = ctx.createGain();
    const slapDur = chipPitch ? 0.035 : 0.042 + p * 0.025;
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.exponentialRampToValueAtTime(0.05 + p * 0.14, now + 0.004);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + slapDur);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(dest);
    noise.start(now, Math.random() * 0.8, slapDur + 0.02);
  }

  /**
   * Nylon goal net swish / top-bins rip.
   */
  private scheduleNetSwish(
    ctx: AudioContext,
    dest: AudioNode,
    startOffset: number,
    intensity = 0.7,
  ): void {
    const now = ctx.currentTime + startOffset;
    const level = Math.max(0.2, Math.min(1, intensity));
    const dur = 0.16 + level * 0.14;

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2100 + level * 950, now);
    bp.frequency.exponentialRampToValueAtTime(680, now + dur);
    bp.Q.setValueAtTime(1.5, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06 + level * 0.14, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(dest);
    noise.start(now, Math.random() * 0.8, dur + 0.03);

    // Crisp twine snap on forceful finishes
    if (level >= 0.72) {
      const snap = ctx.createBufferSource();
      snap.buffer = this.getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2800, now);
      const sGain = ctx.createGain();
      sGain.gain.setValueAtTime(0.0001, now);
      sGain.gain.exponentialRampToValueAtTime(0.08 * level, now + 0.003);
      sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
      snap.connect(hp);
      hp.connect(sGain);
      sGain.connect(dest);
      snap.start(now, Math.random() * 0.8, 0.05);
    }
  }

  /**
   * Metallic aluminum crossbar clang with inharmonic resonant partials.
   */
  private scheduleCrossbarClang(ctx: AudioContext, dest: AudioNode, startOffset: number): void {
    const now = ctx.currentTime + startOffset;
    const partials: Array<[number, number, number]> = [
      [538, 0.56, 0.13],
      [1184, 0.42, 0.09],
      [1922, 0.28, 0.065],
      [2870, 0.17, 0.04],
    ];

    for (const [freq, dur, peak] of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.992, now + dur);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + dur + 0.03);
    }

    // Impact transient click
    const click = ctx.createBufferSource();
    click.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, now);
    bp.Q.setValueAtTime(3.2, now);
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, now);
    cGain.gain.exponentialRampToValueAtTime(0.14, now + 0.002);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);

    click.connect(bp);
    bp.connect(cGain);
    cGain.connect(dest);
    click.start(now, Math.random() * 0.6, 0.035);
  }

  /**
   * Crisp laminated yellow-card snap when the referee whips out a booking.
   */
  private scheduleCardSnap(ctx: AudioContext, dest: AudioNode, startOffset: number): void {
    const now = ctx.currentTime + startOffset;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1500, now);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2750, now);
    bp.Q.setValueAtTime(1.8, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);

    noise.connect(hp);
    hp.connect(bp);
    bp.connect(gain);
    gain.connect(dest);
    noise.start(now, Math.random() * 0.8, 0.06);

    // Subtle crisp plastic flick pitch drop
    this.scheduleTone(ctx, dest, 860, startOffset, 0.028, 'triangle', 0.045, 340);
  }

  /**
   * Stadium crowd bed: groan, lukewarm clap, cheer, or full terrace roar.
   */
  private scheduleCrowd(
    ctx: AudioContext,
    dest: AudioNode,
    startOffset: number,
    reaction: CrowdReaction,
    intensity = 0.7,
  ): void {
    const now = ctx.currentTime + startOffset;

    if (reaction === 'clap') {
      // Dry, sparse lukewarm golf-clap (4 staggered claps)
      const offsets = [0, 0.12, 0.25, 0.39];
      offsets.forEach((off, idx) => {
        const t = now + off;
        const src = ctx.createBufferSource();
        src.buffer = this.getNoiseBuffer(ctx);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1250 + idx * 90, t);
        bp.Q.setValueAtTime(2.6, t);
        const g = ctx.createGain();
        const peak = 0.055 * (1 - idx * 0.14);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);
        src.connect(bp);
        bp.connect(g);
        g.connect(dest);
        src.start(t, Math.random() * 0.8, 0.06);
      });
      return;
    }

    if (reaction === 'groan') {
      const dur = 0.68;
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(420, now);
      bp.frequency.exponentialRampToValueAtTime(215, now + dur);
      bp.Q.setValueAtTime(2.1, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.1 * intensity, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(now, Math.random() * 0.5, dur + 0.05);
      return;
    }

    // 'cheer' or 'roar'
    const isRoar = reaction === 'roar';
    const dur = isRoar ? 1.15 + intensity * 0.55 : 0.72;

    // Warm lower-mid crowd body
    const body = ctx.createBufferSource();
    body.buffer = this.getNoiseBuffer(ctx);
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'bandpass';
    bodyFilter.frequency.setValueAtTime(380, now);
    bodyFilter.frequency.exponentialRampToValueAtTime(isRoar ? 860 : 680, now + dur * 0.35);
    bodyFilter.frequency.exponentialRampToValueAtTime(460, now + dur);
    bodyFilter.Q.setValueAtTime(1.2, now);

    const bodyGain = ctx.createGain();
    const peak = (isRoar ? 0.14 : 0.085) * intensity;
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.exponentialRampToValueAtTime(peak, now + 0.12);
    bodyGain.gain.setValueAtTime(peak * 0.86, now + dur * 0.45);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    body.connect(bodyFilter);
    bodyFilter.connect(bodyGain);
    bodyGain.connect(dest);
    body.start(now, Math.random() * 0.4, dur + 0.05);

    if (isRoar) {
      // Upper terrace air/cheering presence
      const air = ctx.createBufferSource();
      air.buffer = this.getNoiseBuffer(ctx);
      const airFilter = ctx.createBiquadFilter();
      airFilter.type = 'bandpass';
      airFilter.frequency.setValueAtTime(1100, now);
      airFilter.frequency.exponentialRampToValueAtTime(2150, now + dur * 0.3);
      airFilter.frequency.exponentialRampToValueAtTime(1200, now + dur);
      airFilter.Q.setValueAtTime(1.4, now);

      const airGain = ctx.createGain();
      airGain.gain.setValueAtTime(0.0001, now);
      airGain.gain.exponentialRampToValueAtTime(0.095 * intensity, now + 0.1);
      airGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      air.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(dest);
      air.start(now, 0.3 + Math.random() * 0.4, dur + 0.05);
    }
  }

  /**
   * Warm low-pass-swept brass chord swell for One in a Krillion.
   */
  private scheduleKrillionBrass(ctx: AudioContext, dest: AudioNode, startOffset: number): void {
    const now = ctx.currentTime + startOffset;
    const dur = 1.25;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(2600, now + 0.24);
    filter.frequency.exponentialRampToValueAtTime(1350, now + dur);
    filter.Q.setValueAtTime(1.1, now);

    const chordGain = ctx.createGain();
    chordGain.gain.setValueAtTime(0.0001, now);
    chordGain.gain.exponentialRampToValueAtTime(0.11, now + 0.08);
    chordGain.gain.setValueAtTime(0.095, now + 0.48);
    chordGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    filter.connect(chordGain);
    chordGain.connect(dest);

    // Rich Cmaj9 voicing (C4, G4, B4, D5, E5)
    const freqs = [261.63, 392.0, 493.88, 587.33, 659.25];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx < 2 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.detune.setValueAtTime((idx - 2) * 3.5, now);

      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(idx === 0 ? 0.32 : 0.22, now);
      osc.connect(voiceGain);
      voiceGain.connect(filter);
      osc.start(now);
      osc.stop(now + dur + 0.04);
    });

    // Crisp high octave chime confirmation
    this.scheduleTone(ctx, dest, 1046.5, startOffset + 0.04, 0.55, 'sine', 0.065);
    this.scheduleTone(ctx, dest, 1318.5, startOffset + 0.12, 0.62, 'sine', 0.055);
  }

  /* ---------- Public Game SFX API ---------- */

  playCountdownBeep(finalKickoff = false): void {
    const audio = this.ensureContext();
    if (!audio) return;
    if (finalKickoff) {
      // Crisp single referee kickoff pea-whistle
      this.scheduleWhistle(audio.ctx, audio.out, 0, 0.24, 2860, 0.115);
    } else {
      // Clean editorial studio countdown pip
      this.scheduleTone(audio.ctx, audio.out, 540, 0, 0.065, 'triangle', 0.05);
    }
  }

  playFullTimeWhistle(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    this.fadeOutRevealBus();
    // Classic referee full-time triple whistle: short - short - long
    this.scheduleWhistle(audio.ctx, audio.out, 0.02, 0.13, 2840, 0.105);
    this.scheduleWhistle(audio.ctx, audio.out, 0.22, 0.13, 2870, 0.105);
    this.scheduleWhistle(audio.ctx, audio.out, 0.43, 0.44, 2820, 0.12);
    this.scheduleCrowd(audio.ctx, audio.out, 0.45, 'cheer', 0.55);
  }

  playUrgentTick(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    // Crisp stopwatch tick
    this.scheduleTone(audio.ctx, audio.out, 920, 0, 0.032, 'triangle', 0.04, 720);
    this.scheduleTone(audio.ctx, audio.out, 1840, 0, 0.014, 'sine', 0.02);
  }

  /**
   * Scuffed leather thud + muted woodwork/low bounce synced to the wrong-shot animation.
   */
  playWrongBuzz(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    this.scheduleKick(audio.ctx, audio.out, 0.02, 0.48, false);
    this.scheduleTone(audio.ctx, audio.out, 165, 0.08, 0.12, 'triangle', 0.055, 118);
  }

  /**
   * Soft neutral double-tap chime for spelling near-misses so players hear "close, tweak it".
   */
  playNearMissHint(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    this.scheduleTone(audio.ctx, audio.out, 587.33, 0, 0.075, 'sine', 0.05);
    this.scheduleTone(audio.ctx, audio.out, 659.25, 0.075, 0.095, 'sine', 0.048);
  }

  /**
   * Impact-synced football foley & musical cadence matched to pitchScene.ts animation timings.
   */
  playTierReveal(tier: TierId): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const bus = this.freshRevealBus(ctx, out);

    switch (tier) {
      case 'miss':
        // Skied blast (0.28s) + sharp offside double-whistle (0.35s) + crowd groan
        this.scheduleKick(ctx, bus, 0.28, 0.68, false);
        this.scheduleWhistle(ctx, bus, 0.35, 0.09, 2940, 0.095);
        this.scheduleWhistle(ctx, bus, 0.49, 0.18, 2760, 0.095);
        this.scheduleCrowd(ctx, bus, 0.44, 'groan', 0.85);
        break;

      case 'tap-in':
        // Deadpan lazy toe-poke (0.72s) + faint net brush (1.22s) + polite lukewarm clap
        this.scheduleKick(ctx, bus, 0.72, 0.22, false);
        this.scheduleNetSwish(ctx, bus, 1.22, 0.22);
        this.scheduleCrowd(ctx, bus, 1.26, 'clap', 0.7);
        this.scheduleTone(ctx, bus, 329.63, 1.24, 0.14, 'triangle', 0.045);
        this.scheduleTone(ctx, bus, 392.0, 1.34, 0.18, 'triangle', 0.04);
        break;

      case 'too-clever':
        // Delicate Panenka chip (0.42s) + cheeky ref whistle + crisp yellow card snap (0.68s)
        this.scheduleKick(ctx, bus, 0.42, 0.34, true);
        this.scheduleWhistle(ctx, bus, 0.62, 0.13, 2920, 0.095);
        this.scheduleCardSnap(ctx, bus, 0.69);
        this.scheduleTone(ctx, bus, 466.16, 0.72, 0.11, 'triangle', 0.055);
        this.scheduleTone(ctx, bus, 329.63, 0.84, 0.22, 'triangle', 0.055);
        this.scheduleNetSwish(ctx, bus, 1.2, 0.3);
        break;

      case 'squad':
        // Clean driven strike (0.32s) + crisp net swish (0.76s) + modest cheer
        this.scheduleKick(ctx, bus, 0.32, 0.72, false);
        this.scheduleNetSwish(ctx, bus, 0.76, 0.58);
        this.scheduleCrowd(ctx, bus, 0.78, 'cheer', 0.72);
        this.scheduleTone(ctx, bus, 392.0, 0.78, 0.14, 'triangle', 0.055);
        this.scheduleTone(ctx, bus, 493.88, 0.87, 0.22, 'triangle', 0.058);
        break;

      case 'cult-hero':
        // Whipped curler (0.34s) + sharp upper-corner net snap (0.94s) + terrace roar
        this.scheduleKick(ctx, bus, 0.34, 0.82, false);
        this.scheduleNetSwish(ctx, bus, 0.94, 0.8);
        this.scheduleCrowd(ctx, bus, 0.92, 'roar', 0.68);
        this.scheduleTone(ctx, bus, 440.0, 0.94, 0.14, 'triangle', 0.055);
        this.scheduleTone(ctx, bus, 554.37, 1.02, 0.16, 'triangle', 0.058);
        this.scheduleTone(ctx, bus, 659.25, 1.1, 0.28, 'sine', 0.065);
        break;

      case 'deep-cut':
        // Heavy volley boom (0.38s) + metallic crossbar clang (0.84s) + net rip + roar
        this.scheduleKick(ctx, bus, 0.38, 0.95, false);
        this.scheduleCrossbarClang(ctx, bus, 0.84);
        this.scheduleNetSwish(ctx, bus, 0.96, 0.92);
        this.scheduleCrowd(ctx, bus, 0.94, 'roar', 0.85);
        this.scheduleTone(ctx, bus, 493.88, 0.96, 0.14, 'triangle', 0.055);
        this.scheduleTone(ctx, bus, 622.25, 1.03, 0.16, 'triangle', 0.06);
        this.scheduleTone(ctx, bus, 739.99, 1.1, 0.18, 'sine', 0.065);
        this.scheduleTone(ctx, bus, 987.77, 1.18, 0.36, 'sine', 0.07);
        break;

      case 'krillion':
        // Massive overhead bicycle kick boom (0.48s) + top-bins rip (1.04s) + stadium roar + brass chord swell
        this.scheduleKick(ctx, bus, 0.48, 1.0, false);
        this.scheduleNetSwish(ctx, bus, 1.04, 1.0);
        this.scheduleCrowd(ctx, bus, 1.02, 'roar', 1.0);
        this.scheduleKrillionBrass(ctx, bus, 1.06);
        break;
    }
  }
}

export const sound = new SoundEngine();
