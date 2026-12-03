// Procedural Web Audio generative synthesizer for Slime Synth
import { SCALES, midiToFreq } from './scales.js';

function createReverbImpulse(ctx, duration = 2.6, decay = 2.8) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay);
      const white = Math.random() * 2 - 1;
      // Simple one-pole lowpass so the tail stays warm and atmospheric
      lp = lp * 0.72 + white * 0.28;
      data[i] = lp * env;
    }
  }
  return impulse;
}

export class SlimeAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.volume = 0.72;
    this.scaleId = 'pentatonic';
    this.activeVoices = 0;
    this.maxVoices = 16;
    this.lastTriggerTime = 0;
    this.lastSaltTime = 0;

    this.masterGain = null;
    this.dryBus = null;
    this.reverbSend = null;
    this.delaySend = null;
    this.droneFilter = null;
    this.droneGain = null;
    this.droneOscs = [];
  }

  async enable() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this._buildGraph();
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.enabled = true;
    this._applyMasterGain();
    return true;
  }

  disable() {
    this.enabled = false;
    this._applyMasterGain();
  }

  async toggle() {
    if (this.enabled) {
      this.disable();
      return false;
    }
    return this.enable();
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, val));
    this._applyMasterGain();
  }

  setScale(scaleId) {
    this.scaleId = scaleId;
    if (!this.ctx || this.droneOscs.length < 2) return;
    const scale = SCALES[scaleId] || SCALES.pentatonic;
    const now = this.ctx.currentTime;
    const f0 = midiToFreq(scale.droneMidi[0]);
    const f1 = midiToFreq(scale.droneMidi[1]);
    this.droneOscs[0].frequency.setTargetAtTime(f0, now, 0.35);
    this.droneOscs[1].frequency.setTargetAtTime(f1, now, 0.35);
    this.droneOscs[2].frequency.setTargetAtTime(f0 * 2.003, now, 0.35);
  }

  _applyMasterGain() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.enabled ? this.volume : 0.0001;
    this.masterGain.gain.setTargetAtTime(target, now, 0.06);
  }

  _buildGraph() {
    const ctx = this.ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.22;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.0001;

    this.dryBus = ctx.createGain();
    this.dryBus.gain.value = 0.78;

    // Lush atmospheric reverb
    const convolver = ctx.createConvolver();
    convolver.buffer = createReverbImpulse(ctx, 2.7, 2.9);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.44;

    // Warm damped stereo-ish delay
    const delayL = ctx.createDelay(1.0);
    const delayR = ctx.createDelay(1.0);
    delayL.delayTime.value = 0.29;
    delayR.delayTime.value = 0.43;

    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.value = 0.34;
    fbR.gain.value = 0.32;

    const delayFilterL = ctx.createBiquadFilter();
    delayFilterL.type = 'lowpass';
    delayFilterL.frequency.value = 2200;
    const delayFilterR = ctx.createBiquadFilter();
    delayFilterR.type = 'lowpass';
    delayFilterR.frequency.value = 1900;

    const panL = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const panR = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panL) panL.pan.value = -0.55;
    if (panR) panR.pan.value = 0.55;

    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 0.30;

    // Cross-coupled delay routing
    this.delaySend.connect(delayL);
    delayL.connect(delayFilterL);
    delayFilterL.connect(fbL);
    fbL.connect(delayR);

    delayR.connect(delayFilterR);
    delayFilterR.connect(fbR);
    fbR.connect(delayL);

    if (panL && panR) {
      delayFilterL.connect(panL);
      panL.connect(compressor);
      delayFilterR.connect(panR);
      panR.connect(compressor);
    } else {
      delayFilterL.connect(compressor);
      delayFilterR.connect(compressor);
    }

    this.dryBus.connect(compressor);
    this.reverbSend.connect(convolver);
    convolver.connect(compressor);
    compressor.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // Living organic background drone driven by network density
    const scale = SCALES[this.scaleId] || SCALES.pentatonic;
    const f0 = midiToFreq(scale.droneMidi[0]);
    const f1 = midiToFreq(scale.droneMidi[1]);

    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 220;
    this.droneFilter.Q.value = 1.8;

    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.0001;

    const oscA = ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.value = f0;

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = f1;

    const oscC = ctx.createOscillator();
    oscC.type = 'sine';
    oscC.frequency.value = f0 * 2.003;

    const subMixA = ctx.createGain();
    subMixA.gain.value = 0.55;
    const subMixB = ctx.createGain();
    subMixB.gain.value = 0.22;
    const subMixC = ctx.createGain();
    subMixC.gain.value = 0.14;

    oscA.connect(subMixA).connect(this.droneFilter);
    oscB.connect(subMixB).connect(this.droneFilter);
    oscC.connect(subMixC).connect(this.droneFilter);

    this.droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.dryBus);
    this.droneGain.connect(this.reverbSend);

    oscA.start();
    oscB.start();
    oscC.start();
    this.droneOscs = [oscA, oscB, oscC];
  }

  updateAtmosphere(networkDensity, saltHits = 0) {
    if (!this.enabled || !this.ctx || !this.droneFilter || !this.droneGain) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0, Math.min(1, networkDensity));
    const targetCutoff = 160 + clamped * 520;
    const targetGain = 0.03 + clamped * 0.095;
    this.droneFilter.frequency.setTargetAtTime(targetCutoff, now, 0.25);
    this.droneGain.gain.setTargetAtTime(targetGain, now, 0.25);

    // Subtle bio-static fizz if a big swarm hits salt
    if (saltHits > 260 && now - this.lastSaltTime > 0.22 && this.activeVoices < this.maxVoices) {
      this.lastSaltTime = now;
      this._playSaltCrackle(Math.min(1, saltHits / 1200));
    }
  }

  triggerNote({ freq, x = 0.5, velocity = 0.6, species = 0 }) {
    if (!this.enabled || !this.ctx) return;
    if (this.activeVoices >= this.maxVoices) return;

    const now = this.ctx.currentTime;
    // Slight natural stagger so clustered hits bloom as lush arpeggios
    let startTime = now;
    if (startTime - this.lastTriggerTime < 0.038) {
      startTime = this.lastTriggerTime + 0.032 + Math.random() * 0.014;
    }
    this.lastTriggerTime = startTime;
    this.activeVoices += 1;

    const ctx = this.ctx;
    const panVal = Math.max(-0.85, Math.min(0.85, (x - 0.5) * 1.65));
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) panner.pan.value = panVal;

    const amp = ctx.createGain();
    const peakGain = (0.09 + velocity * 0.13) * (species === 2 ? 0.85 : 1.0);
    const decayTime = species === 2 ? 1.55 : species === 1 ? 0.82 : 1.15;

    amp.gain.setValueAtTime(0.0001, startTime);
    amp.gain.linearRampToValueAtTime(peakGain, startTime + (species === 2 ? 0.035 : 0.009));
    amp.gain.exponentialRampToValueAtTime(0.0001, startTime + decayTime);

    const outNode = panner || amp;
    if (panner) {
      amp.connect(panner);
    }
    outNode.connect(this.dryBus);
    outNode.connect(this.reverbSend);
    outNode.connect(this.delaySend);

    if (species === 0) {
      // Bioluminescent Glass Marimba / FM Bell
      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(freq, startTime);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq * 2.0, startTime);

      const modGain = ctx.createGain();
      modGain.gain.setValueAtTime(freq * (0.45 + velocity * 0.8), startTime);
      modGain.gain.exponentialRampToValueAtTime(0.5, startTime + 0.24);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(amp);

      carrier.start(startTime);
      mod.start(startTime);
      carrier.stop(startTime + decayTime + 0.05);
      mod.stop(startTime + decayTime + 0.05);
      carrier.onended = () => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      };
    } else if (species === 1) {
      // Warm Pluck Synth (Magenta strain)
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startTime);

      const oscSub = ctx.createOscillator();
      oscSub.type = 'sine';
      oscSub.frequency.setValueAtTime(freq * 0.5, startTime);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 3.2;
      filter.frequency.setValueAtTime(freq * (3.5 + velocity * 3.5), startTime);
      filter.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 1.15), startTime + 0.35);

      const subGain = ctx.createGain();
      subGain.gain.value = 0.35;

      osc.connect(filter);
      oscSub.connect(subGain).connect(filter);
      filter.connect(amp);

      osc.start(startTime);
      oscSub.start(startTime);
      osc.stop(startTime + decayTime + 0.05);
      oscSub.stop(startTime + decayTime + 0.05);
      osc.onended = () => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      };
    } else {
      // Harmonic Shimmer Chime (Amber strain)
      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq * 2, startTime);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 3.004, startTime);

      const g2 = ctx.createGain();
      g2.gain.value = 0.24;

      osc1.connect(amp);
      osc2.connect(g2).connect(amp);

      osc1.start(startTime);
      osc2.start(startTime);
      osc1.stop(startTime + decayTime + 0.05);
      osc2.stop(startTime + decayTime + 0.05);
      osc1.onended = () => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      };
    }
  }

  playSporeShimmer(x = 0.5) {
    if (!this.enabled || !this.ctx) return;
    const scale = SCALES[this.scaleId] || SCALES.pentatonic;
    for (let i = 0; i < 3; i++) {
      const deg = scale.intervals[Math.floor(Math.random() * scale.intervals.length)];
      const freq = midiToFreq(scale.rootMidi + 24 + deg);
      this.triggerNote({ freq, x, velocity: 0.32, species: 2 });
    }
  }

  _playSaltCrackle(intensity) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const dur = 0.06;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800 + Math.random() * 1400;
    filter.Q.value = 4.5;

    const g = ctx.createGain();
    g.gain.value = 0.03 * intensity;

    src.connect(filter).connect(g).connect(this.reverbSend);
    this.activeVoices += 1;
    src.start(now);
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
  }
}
