import type { TierId } from './types.ts';

const MUTE_KEY = 'krillion-fc:muted:v1';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean;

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
      // ignore
    }
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.08,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playCountdownBeep(finalKickoff = false): void {
    if (finalKickoff) {
      // Crisp referee whistle-like high chirp
      this.tone(1760, 0, 0.14, 'triangle', 0.07);
      this.tone(2093, 0.06, 0.18, 'sine', 0.06);
    } else {
      this.tone(520, 0, 0.07, 'sine', 0.045);
    }
  }

  playUrgentTick(): void {
    this.tone(880, 0, 0.045, 'triangle', 0.035);
  }

  playWrongBuzz(): void {
    this.tone(170, 0, 0.09, 'sawtooth', 0.045);
    this.tone(138, 0.06, 0.12, 'sawtooth', 0.04);
  }

  playTierReveal(tier: TierId): void {
    switch (tier) {
      case 'miss':
        this.tone(196, 0, 0.16, 'sawtooth', 0.05);
        this.tone(146.8, 0.1, 0.24, 'sawtooth', 0.045);
        break;
      case 'tap-in':
        this.tone(330, 0, 0.14, 'triangle', 0.06);
        this.tone(392, 0.09, 0.18, 'triangle', 0.05);
        break;
      case 'too-clever':
        // Cheeky yellow-card double chirp
        this.tone(466.16, 0, 0.11, 'square', 0.035);
        this.tone(329.63, 0.11, 0.19, 'square', 0.035);
        break;
      case 'squad':
        this.tone(392, 0, 0.12, 'triangle', 0.06);
        this.tone(493.88, 0.08, 0.18, 'triangle', 0.06);
        break;
      case 'cult-hero':
        this.tone(440, 0, 0.12, 'triangle', 0.06);
        this.tone(554.37, 0.08, 0.14, 'triangle', 0.06);
        this.tone(659.25, 0.16, 0.24, 'sine', 0.065);
        break;
      case 'deep-cut':
        this.tone(493.88, 0, 0.12, 'triangle', 0.06);
        this.tone(622.25, 0.07, 0.14, 'triangle', 0.065);
        this.tone(739.99, 0.14, 0.16, 'sine', 0.07);
        this.tone(987.77, 0.22, 0.3, 'sine', 0.07);
        break;
      case 'krillion':
        // Bioluminescent top-bins arpeggio
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
          this.tone(freq, i * 0.065, 0.36, i >= 3 ? 'sine' : 'triangle', 0.075);
        });
        break;
    }
  }
}

export const sound = new SoundEngine();
