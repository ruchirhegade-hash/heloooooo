import test from 'node:test';
import assert from 'node:assert/strict';

import { SCALES, midiToFreq, midiToNoteName, positionToPitch } from '../src/scales.js';
import { PALETTES } from '../src/palettes.js';
import { PhysarumSim, PRESET_META } from '../src/simulation.js';

test('scales: midiToFreq and positionToPitch map vertical space monotonically', () => {
  assert.ok(Math.abs(midiToFreq(69) - 440) < 1e-6);
  assert.equal(midiToNoteName(60), 'C4');

  for (const scaleId of Object.keys(SCALES)) {
    const high = positionToPitch(0.05, scaleId);
    const mid = positionToPitch(0.5, scaleId);
    const low = positionToPitch(0.95, scaleId);
    assert.ok(high.freq > mid.freq, `${scaleId}: top should be higher pitch than middle`);
    assert.ok(mid.freq > low.freq, `${scaleId}: middle should be higher pitch than bottom`);
    assert.ok(high.noteName.length >= 2);
  }
});

test('palettes: every palette has valid 256-entry RGB lookup tables for all 3 species', () => {
  for (const pal of Object.values(PALETTES)) {
    assert.equal(pal.bg.length, 3);
    assert.equal(pal.speciesLuts.length, 3);
    for (const lut of pal.speciesLuts) {
      assert.equal(lut.length, 256 * 3);
      // Last stop should be luminous
      assert.ok(lut[255 * 3] + lut[255 * 3 + 1] + lut[255 * 3 + 2] > 500);
    }
  }
});

test('PhysarumSim: all presets load cleanly and advance without NaN', () => {
  const sim = new PhysarumSim(200, 140, { agentCount: 3000 });
  for (const preset of PRESET_META) {
    sim.loadPreset(preset.id);
    for (let i = 0; i < 6; i++) {
      const res = sim.step();
      assert.ok(Number.isFinite(res.density));
      assert.ok(res.density >= 0 && res.density <= 1);
    }
    for (let i = 0; i < 50; i++) {
      assert.ok(Number.isFinite(sim.ax[i]) && Number.isFinite(sim.ay[i]));
      assert.ok(sim.ax[i] >= 0 && sim.ax[i] < sim.width);
      assert.ok(sim.ay[i] >= 0 && sim.ay[i] < sim.height);
    }
  }
});

test('PhysarumSim: harmonic nodes charge up and fire musical trigger events when swarmed', () => {
  const sim = new PhysarumSim(160, 120, { agentCount: 4000 });
  sim.clearAll();
  const node = sim.addNode(80, 60, { radius: 12 });
  sim.spawnSporeBurst(80, 60, 2500);

  let totalTriggered = 0;
  for (let step = 0; step < 30; step++) {
    const res = sim.step();
    for (const trig of res.triggers) {
      assert.equal(trig.nodeId, node.id);
      assert.ok(trig.freq > 50 && trig.freq < 4000);
      assert.ok(trig.velocity >= 0.25 && trig.velocity <= 1);
      totalTriggered++;
    }
  }
  assert.ok(totalTriggered >= 1, 'Expected swarmed food node to emit at least one note trigger');
});

test('PhysarumSim: salt barrier repels agents and registers recoil hits', () => {
  const sim = new PhysarumSim(160, 120, { agentCount: 2500 });
  sim.clearAll();
  sim.paintSalt(80, 60, 18, false);
  // Spawn agents right beside the salt barrier facing into it
  for (let i = 0; i < sim.activeAgents; i++) {
    sim.ax[i] = 60;
    sim.ay[i] = 60;
    sim.aa[i] = 0; // moving right directly toward (80, 60)
  }

  let totalSaltHits = 0;
  for (let step = 0; step < 15; step++) {
    const res = sim.step();
    totalSaltHits += res.saltHits;
  }
  assert.ok(totalSaltHits > 100, `Expected significant salt recoil hits, got ${totalSaltHits}`);
});

test('PhysarumSim: multi-species mode distributes agents across species and populates channels', () => {
  const sim = new PhysarumSim(160, 120, { agentCount: 3000 });
  sim.loadPreset('symbiosis');
  assert.equal(sim.params.speciesCount, 3);

  for (let step = 0; step < 10; step++) sim.step();

  for (let s = 0; s < 3; s++) {
    let sum = 0;
    for (let i = 0; i < sim.size; i++) sum += sim.trails[s][i];
    assert.ok(sum > 5, `Species ${s} trail buffer should have active pheromone deposits`);
  }
});
