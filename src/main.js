// Main application controller, canvas renderer, interactions, and HUD wiring for Slime Synth
import { PhysarumSim, PRESET_META } from './simulation.js';
import { PALETTES } from './palettes.js';
import { SCALES, positionToPitch } from './scales.js';
import { SlimeAudio } from './audio.js';

const simCanvas = document.getElementById('sim-canvas');
const overlayCanvas = document.getElementById('overlay-canvas');
const simCtx = simCanvas.getContext('2d', { alpha: false });
const overlayCtx = overlayCanvas.getContext('2d');

// Compute an aspect-matched simulation grid (~155,000 pixels for crisp 60fps performance)
function computeSimDims() {
  const aspect = Math.max(0.55, Math.min(2.4, window.innerWidth / Math.max(1, window.innerHeight)));
  const targetArea = 155000;
  const h = Math.max(200, Math.min(420, Math.round(Math.sqrt(targetArea / aspect))));
  const w = Math.max(260, Math.min(640, Math.round(h * aspect)));
  return { w, h };
}

const initialDims = computeSimDims();
const sim = new PhysarumSim(initialDims.w, initialDims.h);
const audio = new SlimeAudio();

// Offscreen pixel buffer matching simulation dimensions
let offscreen = document.createElement('canvas');
offscreen.width = sim.width;
offscreen.height = sim.height;
let offCtx = offscreen.getContext('2d');
let imgData = offCtx.createImageData(sim.width, sim.height);

const state = {
  paletteId: 'abyssal',
  activePreset: 'constellation',
  tool: 'node', // 'node' | 'trail' | 'salt' | 'spore'
  paused: false,
  userMutedAudio: false,
  pointerDown: false,
  draggingNodeId: null,
  lastDraggedMidi: null,
  pointerSimX: -100,
  pointerSimY: -100,
  pointerInStage: false,
  lastSaltX: null,
  lastSaltY: null,
  floatingNotes: [],
  fps: 60,
  frameCount: 0,
  lastFpsSample: performance.now(),
  lastTickTime: performance.now(),
  stepAccumulator: 0,
};

function applyPaletteTheme(paletteId) {
  const pal = PALETTES[paletteId] || PALETTES.abyssal;
  state.paletteId = pal.id;
  document.documentElement.style.setProperty('--accent', pal.accent);
  document.documentElement.style.setProperty(
    '--bg',
    `rgb(${pal.bg[0]}, ${pal.bg[1]}, ${pal.bg[2]})`
  );
  document.querySelectorAll('.palette-swatch').forEach((el) => {
    el.classList.toggle('active', el.dataset.palette === pal.id);
  });
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2100);
}

function updateAudioButton() {
  const btn = document.getElementById('btn-audio');
  const icon = document.getElementById('audio-icon');
  const label = document.getElementById('audio-label');
  if (audio.enabled) {
    btn.classList.add('live');
    icon.textContent = '🔊';
    label.textContent = 'Synth Live';
  } else {
    btn.classList.remove('live');
    icon.textContent = '🔇';
    label.textContent = state.userMutedAudio ? 'Sound Muted' : 'Click Dish for Sound';
  }
}

async function autoEnableAudioOnGesture() {
  if (!audio.enabled && !state.userMutedAudio) {
    const ok = await audio.enable();
    if (ok) {
      updateAudioButton();
      showToast('Generative synth active');
    }
  }
}

function resizeCanvases() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  simCanvas.width = Math.round(w * dpr);
  simCanvas.height = Math.round(h * dpr);
  overlayCanvas.width = Math.round(w * dpr);
  overlayCanvas.height = Math.round(h * dpr);
  overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function clientToSim(clientX, clientY) {
  const rect = simCanvas.getBoundingClientRect();
  const sx = ((clientX - rect.left) / Math.max(1, rect.width)) * sim.width;
  const sy = ((clientY - rect.top) / Math.max(1, rect.height)) * sim.height;
  return { x: sx, y: sy };
}

function simToClient(sx, sy) {
  return {
    x: (sx / sim.width) * window.innerWidth,
    y: (sy / sim.height) * window.innerHeight,
  };
}

// Render the pheromone trail buffers + crystalline salt barriers to pixel buffer
function renderTrails() {
  const pal = PALETTES[state.paletteId] || PALETTES.abyssal;
  const data = imgData.data;
  const size = sim.size;
  const spCount = sim.params.speciesCount;
  const bgR = pal.bg[0];
  const bgG = pal.bg[1];
  const bgB = pal.bg[2];
  const saltR = pal.saltColor[0];
  const saltG = pal.saltColor[1];
  const saltB = pal.saltColor[2];
  const salt = sim.salt;

  const t0 = sim.trails[0];
  const lut0 = pal.speciesLuts[0];

  if (spCount === 1) {
    for (let i = 0; i < size; i++) {
      const p = i * 4;
      const sv = salt[i];
      if (sv > 0.08) {
        // Subtle crystalline stipple for salt barriers
        const sparkle = ((i * 2654435761) >>> 28) * 3;
        const m = Math.min(1, sv * 1.15);
        data[p] = Math.min(255, bgR + (saltR - bgR + sparkle) * m);
        data[p + 1] = Math.min(255, bgG + (saltG - bgG + sparkle) * m);
        data[p + 2] = Math.min(255, bgB + (saltB - bgB + sparkle) * m);
        data[p + 3] = 255;
        continue;
      }

      const v = t0[i];
      if (v <= 0.005) {
        data[p] = bgR;
        data[p + 1] = bgG;
        data[p + 2] = bgB;
        data[p + 3] = 255;
      } else {
        // Soft gamma curve makes faint tendrils visibly luminous
        const norm = v > 1.8 ? 1 : v / 1.8;
        const idx = Math.min(255, Math.floor(Math.pow(norm, 0.72) * 255)) * 3;
        data[p] = Math.min(255, bgR + lut0[idx]);
        data[p + 1] = Math.min(255, bgG + lut0[idx + 1]);
        data[p + 2] = Math.min(255, bgB + lut0[idx + 2]);
        data[p + 3] = 255;
      }
    }
  } else {
    const t1 = sim.trails[1];
    const t2 = sim.trails[2];
    const lut1 = pal.speciesLuts[1];
    const lut2 = pal.speciesLuts[2];

    for (let i = 0; i < size; i++) {
      const p = i * 4;
      const sv = salt[i];
      if (sv > 0.08) {
        const sparkle = ((i * 2654435761) >>> 28) * 3;
        const m = Math.min(1, sv * 1.15);
        data[p] = Math.min(255, bgR + (saltR - bgR + sparkle) * m);
        data[p + 1] = Math.min(255, bgG + (saltG - bgG + sparkle) * m);
        data[p + 2] = Math.min(255, bgB + (saltB - bgB + sparkle) * m);
        data[p + 3] = 255;
        continue;
      }

      let r = bgR;
      let g = bgG;
      let b = bgB;

      const v0 = t0[i];
      if (v0 > 0.005) {
        const idx0 = Math.min(255, Math.floor(Math.pow(Math.min(1, v0 / 1.7), 0.72) * 255)) * 3;
        r += lut0[idx0];
        g += lut0[idx0 + 1];
        b += lut0[idx0 + 2];
      }

      const v1 = t1[i];
      if (v1 > 0.005) {
        const idx1 = Math.min(255, Math.floor(Math.pow(Math.min(1, v1 / 1.7), 0.72) * 255)) * 3;
        r += lut1[idx1];
        g += lut1[idx1 + 1];
        b += lut1[idx1 + 2];
      }

      if (spCount === 3) {
        const v2 = t2[i];
        if (v2 > 0.005) {
          const idx2 = Math.min(255, Math.floor(Math.pow(Math.min(1, v2 / 1.7), 0.72) * 255)) * 3;
          r += lut2[idx2];
          g += lut2[idx2 + 1];
          b += lut2[idx2 + 2];
        }
      }

      data[p] = r > 255 ? 255 : r;
      data[p + 1] = g > 255 ? 255 : g;
      data[p + 2] = b > 255 ? 255 : b;
      data[p + 3] = 255;
    }
  }

  offCtx.putImageData(imgData, 0, 0);
  simCtx.imageSmoothingEnabled = true;
  simCtx.drawImage(offscreen, 0, 0, simCanvas.width, simCanvas.height);
}

// Render crisp HiDPI overlay: ripples, harmonic nodes, charge rings, floating note tags, tool cursor
function renderOverlay() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const sx = w / sim.width;
  const sy = h / sim.height;
  const scaleAvg = (sx + sy) * 0.5;
  const pal = PALETTES[state.paletteId] || PALETTES.abyssal;

  overlayCtx.clearRect(0, 0, w, h);

  // 1. Expanding harmonic ripples
  for (const r of sim.ripples) {
    const cx = r.x * sx;
    const cy = r.y * sy;
    const rad = r.radius * scaleAvg;
    const color = pal.speciesCss[r.species % pal.speciesCss.length] || pal.accent;

    overlayCtx.save();
    overlayCtx.beginPath();
    overlayCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    overlayCtx.strokeStyle = color;
    overlayCtx.globalAlpha = r.alpha * 0.65;
    overlayCtx.lineWidth = 1.6;
    overlayCtx.stroke();
    overlayCtx.restore();
  }

  // 2. Harmonic Food Nodes
  const triggerThreshold = Math.max(12, sim.activeAgents * 0.0014);
  for (const node of sim.nodes) {
    const cx = node.x * sx;
    const cy = node.y * sy;
    const rad = Math.max(9, node.radius * scaleAvg * 0.72);
    const chargeFrac = Math.min(1, node.charge / triggerThreshold);

    // Outer bioluminescent aura
    const glowR = rad * (2.2 + node.pulse * 1.4);
    const grad = overlayCtx.createRadialGradient(cx, cy, rad * 0.2, cx, cy, glowR);
    grad.addColorStop(0, `rgba(255, 255, 255, ${0.32 + node.pulse * 0.45})`);
    grad.addColorStop(0.45, `${pal.nodeColor}44`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    overlayCtx.fillStyle = grad;
    overlayCtx.beginPath();
    overlayCtx.arc(cx, cy, glowR, 0, Math.PI * 2);
    overlayCtx.fill();

    // Core nutrient orb
    overlayCtx.beginPath();
    overlayCtx.arc(cx, cy, rad * (0.62 + node.pulse * 0.22), 0, Math.PI * 2);
    overlayCtx.fillStyle = node.pulse > 0.45 ? '#ffffff' : pal.nodeColor;
    overlayCtx.fill();

    // Charge ring arc
    overlayCtx.beginPath();
    overlayCtx.arc(cx, cy, rad + 4, -Math.PI * 0.5, -Math.PI * 0.5 + chargeFrac * Math.PI * 2);
    overlayCtx.strokeStyle = pal.accent;
    overlayCtx.lineWidth = 2;
    overlayCtx.stroke();

    // Outer subtle dashed ring
    overlayCtx.beginPath();
    overlayCtx.arc(cx, cy, rad + 4, 0, Math.PI * 2);
    overlayCtx.strokeStyle = 'rgba(255,255,255,0.22)';
    overlayCtx.lineWidth = 1;
    overlayCtx.stroke();

    // Pitch label
    overlayCtx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    overlayCtx.textAlign = 'center';
    overlayCtx.fillStyle = 'rgba(235, 248, 255, 0.88)';
    overlayCtx.fillText(node.noteName, cx, cy - rad - 8);
  }

  // 3. Ephemeral floating triggered note names
  for (let i = state.floatingNotes.length - 1; i >= 0; i--) {
    const fn = state.floatingNotes[i];
    fn.y -= 0.7;
    fn.alpha *= 0.955;
    if (fn.alpha < 0.04) {
      state.floatingNotes.splice(i, 1);
      continue;
    }
    overlayCtx.save();
    overlayCtx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    overlayCtx.textAlign = 'center';
    overlayCtx.fillStyle = fn.color;
    overlayCtx.globalAlpha = fn.alpha;
    overlayCtx.fillText(`♪ ${fn.text}`, fn.x, fn.y);
    overlayCtx.restore();
  }

  // 4. Interactive cursor preview
  if (state.pointerInStage && state.draggingNodeId === null) {
    const pos = simToClient(state.pointerSimX, state.pointerSimY);
    overlayCtx.save();
    if (state.tool === 'node') {
      const pitch = positionToPitch(state.pointerSimY / sim.height, sim.params.scaleId);
      overlayCtx.beginPath();
      overlayCtx.arc(pos.x, pos.y, 13, 0, Math.PI * 2);
      overlayCtx.setLineDash([4, 4]);
      overlayCtx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      overlayCtx.lineWidth = 1.2;
      overlayCtx.stroke();
      overlayCtx.setLineDash([]);
      overlayCtx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillStyle = pal.accent;
      overlayCtx.fillText(`+ ${pitch.noteName}`, pos.x, pos.y - 18);
    } else if (state.tool === 'trail' || state.tool === 'salt') {
      const brushPx = (state.tool === 'salt' ? 9 : 11) * scaleAvg;
      overlayCtx.beginPath();
      overlayCtx.arc(pos.x, pos.y, brushPx, 0, Math.PI * 2);
      overlayCtx.strokeStyle =
        state.tool === 'salt' ? 'rgba(200, 215, 235, 0.65)' : `${pal.accent}aa`;
      overlayCtx.lineWidth = 1.4;
      overlayCtx.stroke();
    } else if (state.tool === 'spore') {
      overlayCtx.beginPath();
      overlayCtx.arc(pos.x, pos.y, 16, 0, Math.PI * 2);
      overlayCtx.strokeStyle = pal.accent;
      overlayCtx.lineWidth = 1.2;
      overlayCtx.stroke();
    }
    overlayCtx.restore();
  }
}

// Sync slider DOM readouts with current sim.params
function syncControlsFromSim() {
  const p = sim.params;
  document.getElementById('slider-agents').value = p.agentCount;
  document.getElementById('val-agents').textContent = `${Math.round(p.agentCount / 1000)}k`;

  document.getElementById('slider-sensor-angle').value = p.sensorAngle;
  document.getElementById('val-sensor-angle').textContent = `${Math.round((p.sensorAngle * 180) / Math.PI)}°`;

  document.getElementById('slider-sensor-dist').value = p.sensorDist;
  document.getElementById('val-sensor-dist').textContent = p.sensorDist.toFixed(1);

  document.getElementById('slider-turn-speed').value = p.turnSpeed;
  document.getElementById('val-turn-speed').textContent = p.turnSpeed.toFixed(2);

  document.getElementById('slider-decay').value = p.decayRate;
  document.getElementById('val-decay').textContent = p.decayRate.toFixed(3);

  document.querySelectorAll('#species-segmented button').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.species) === p.speciesCount);
  });

  document.getElementById('select-scale').value = p.scaleId;
}

function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll('.tool-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
}

function applyPreset(presetId) {
  state.activePreset = presetId;
  sim.loadPreset(presetId);
  syncControlsFromSim();
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === presetId);
  });
  const meta = PRESET_META.find((p) => p.id === presetId);
  if (meta) showToast(`Loaded: ${meta.name}`);
}

function buildHudControls() {
  // Presets
  const presetGrid = document.getElementById('preset-grid');
  for (const preset of PRESET_META) {
    const btn = document.createElement('button');
    btn.className = 'preset-btn';
    btn.dataset.preset = preset.id;
    btn.textContent = preset.name;
    btn.title = preset.desc;
    btn.addEventListener('click', () => {
      autoEnableAudioOnGesture();
      applyPreset(preset.id);
    });
    presetGrid.appendChild(btn);
  }

  // Scales dropdown
  const scaleSelect = document.getElementById('select-scale');
  for (const scale of Object.values(SCALES)) {
    const opt = document.createElement('option');
    opt.value = scale.id;
    opt.textContent = scale.name;
    scaleSelect.appendChild(opt);
  }
  scaleSelect.addEventListener('change', (e) => {
    sim.setParam('scaleId', e.target.value);
    audio.setScale(e.target.value);
    showToast(`Scale: ${SCALES[e.target.value].name}`);
  });

  // Palette swatches
  const palRow = document.getElementById('palette-row');
  for (const pal of Object.values(PALETTES)) {
    const swatch = document.createElement('button');
    swatch.className = 'palette-swatch';
    swatch.dataset.palette = pal.id;
    swatch.title = pal.name;
    swatch.style.background = `linear-gradient(135deg, rgb(${pal.bg.join(',')}) 10%, ${pal.speciesCss[0]} 55%, ${pal.speciesCss[1]} 100%)`;
    swatch.addEventListener('click', () => applyPaletteTheme(pal.id));
    palRow.appendChild(swatch);
  }

  // Species segmented buttons
  document.querySelectorAll('#species-segmented button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const count = Number(btn.dataset.species);
      sim.setParam('speciesCount', count);
      syncControlsFromSim();
      showToast(count === 1 ? 'Single strain' : `${count} competing strains`);
    });
  });

  // Sliders
  const bindSlider = (id, param, formatter) => {
    const input = document.getElementById(id);
    const valEl = document.getElementById(id.replace('slider-', 'val-'));
    input.addEventListener('input', () => {
      const num = parseFloat(input.value);
      sim.setParam(param, num);
      valEl.textContent = formatter(num);
    });
  };

  bindSlider('slider-agents', 'agentCount', (v) => `${Math.round(v / 1000)}k`);
  bindSlider('slider-sensor-angle', 'sensorAngle', (v) => `${Math.round((v * 180) / Math.PI)}°`);
  bindSlider('slider-sensor-dist', 'sensorDist', (v) => v.toFixed(1));
  bindSlider('slider-turn-speed', 'turnSpeed', (v) => v.toFixed(2));
  bindSlider('slider-decay', 'decayRate', (v) => v.toFixed(3));

  const volSlider = document.getElementById('slider-volume');
  const volVal = document.getElementById('val-volume');
  volSlider.addEventListener('input', () => {
    const v = parseFloat(volSlider.value);
    audio.setVolume(v);
    volVal.textContent = `${Math.round(v * 100)}%`;
  });

  // Tool buttons
  document.querySelectorAll('.tool-btn').forEach((btn) => {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
  });

  // Top-right buttons
  document.getElementById('btn-audio').addEventListener('click', async () => {
    if (audio.enabled) {
      state.userMutedAudio = true;
      audio.disable();
    } else {
      state.userMutedAudio = false;
      await audio.enable();
    }
    updateAudioButton();
  });

  const pauseBtn = document.getElementById('btn-pause');
  pauseBtn.addEventListener('click', () => {
    state.paused = !state.paused;
    pauseBtn.textContent = state.paused ? '▶' : '⏸';
    showToast(state.paused ? 'Paused' : 'Running');
  });

  document.getElementById('btn-toggle-panel').addEventListener('click', () => {
    document.getElementById('lab-drawer').classList.toggle('collapsed');
  });

  document.getElementById('btn-snapshot').addEventListener('click', saveSnapshot);

  // Mutate button: randomize biology params + palette for instant wild discoveries
  document.getElementById('btn-mutate').addEventListener('click', () => {
    autoEnableAudioOnGesture();
    sim.setParam('sensorAngle', +(0.2 + Math.random() * 1.05).toFixed(2));
    sim.setParam('sensorDist', +(5.5 + Math.random() * 18).toFixed(1));
    sim.setParam('turnSpeed', +(0.18 + Math.random() * 0.85).toFixed(2));
    sim.setParam('decayRate', +(0.905 + Math.random() * 0.068).toFixed(3));
    const palKeys = Object.keys(PALETTES);
    applyPaletteTheme(palKeys[Math.floor(Math.random() * palKeys.length)]);
    syncControlsFromSim();
    showToast('Mutated organism genome!');
  });

  document.getElementById('btn-reseed').addEventListener('click', () => {
    sim.seedAgents(sim.params.speciesCount > 1 ? 'clusters' : 'ring');
    showToast('Reseeded colony');
  });

  document.getElementById('btn-clear-trails').addEventListener('click', () => {
    sim.clearTrails();
    showToast('Trails cleared');
  });

  document.getElementById('btn-clear-all').addEventListener('click', () => {
    sim.clearAll();
    sim.seedAgents('ring');
    showToast('Dish sterilized');
  });
}

function saveSnapshot() {
  const composite = document.createElement('canvas');
  composite.width = simCanvas.width;
  composite.height = simCanvas.height;
  const ctx = composite.getContext('2d');
  ctx.drawImage(simCanvas, 0, 0);
  ctx.drawImage(overlayCanvas, 0, 0);
  const url = composite.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `slime-synth-${Date.now()}.png`;
  a.click();
  showToast('Saved petri dish PNG');
}

// Pointer & touch interactions on the petri dish
const stage = document.getElementById('stage');

stage.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const pt = clientToSim(e.clientX, e.clientY);
  const removed = sim.removeNodeAt(pt.x, pt.y, 18);
  if (removed) {
    showToast(`Removed ${removed.noteName}`);
  } else {
    sim.paintSalt(pt.x, pt.y, 14, true);
  }
});

stage.addEventListener('pointerdown', (e) => {
  if (e.button === 2) return;
  autoEnableAudioOnGesture();
  stage.setPointerCapture(e.pointerId);
  state.pointerDown = true;
  const pt = clientToSim(e.clientX, e.clientY);
  state.pointerSimX = pt.x;
  state.pointerSimY = pt.y;
  state.pointerInStage = true;

  if (state.tool === 'node') {
    const existing = sim.findNodeAt(pt.x, pt.y, 15);
    if (existing) {
      state.draggingNodeId = existing.id;
      state.lastDraggedMidi = existing.midi;
    } else {
      const created = sim.addNode(pt.x, pt.y);
      state.draggingNodeId = created.id;
      state.lastDraggedMidi = created.midi;
      audio.triggerNote({
        freq: created.freq,
        x: created.x / sim.width,
        velocity: 0.72,
        species: 0,
      });
    }
  } else if (state.tool === 'trail') {
    sim.paintTrail(pt.x, pt.y, 11, 1.8, 0);
  } else if (state.tool === 'salt') {
    sim.paintSalt(pt.x, pt.y, 9, e.shiftKey);
    state.lastSaltX = pt.x;
    state.lastSaltY = pt.y;
  } else if (state.tool === 'spore') {
    sim.spawnSporeBurst(pt.x, pt.y, 1100);
    audio.playSporeShimmer(pt.x / sim.width);
  }
});

stage.addEventListener('pointermove', (e) => {
  const pt = clientToSim(e.clientX, e.clientY);
  state.pointerSimX = pt.x;
  state.pointerSimY = pt.y;
  state.pointerInStage = true;

  if (!state.pointerDown) return;

  if (state.tool === 'node' && state.draggingNodeId !== null) {
    const moved = sim.moveNode(state.draggingNodeId, pt.x, pt.y);
    if (moved && moved.midi !== state.lastDraggedMidi) {
      state.lastDraggedMidi = moved.midi;
      audio.triggerNote({
        freq: moved.freq,
        x: moved.x / sim.width,
        velocity: 0.45,
        species: 0,
      });
    }
  } else if (state.tool === 'trail') {
    sim.paintTrail(pt.x, pt.y, 11, 1.4, 0);
  } else if (state.tool === 'salt') {
    if (!e.shiftKey && state.lastSaltX !== null) {
      sim.paintSaltSegment(state.lastSaltX, state.lastSaltY, pt.x, pt.y, 7.5);
    } else {
      sim.paintSalt(pt.x, pt.y, 11, e.shiftKey);
    }
    state.lastSaltX = pt.x;
    state.lastSaltY = pt.y;
  } else if (state.tool === 'spore') {
    sim.spawnSporeBurst(pt.x, pt.y, 400);
  }
});

stage.addEventListener('pointerup', () => {
  state.pointerDown = false;
  state.draggingNodeId = null;
  state.lastSaltX = null;
  state.lastSaltY = null;
});

stage.addEventListener('pointerleave', () => {
  state.pointerInStage = false;
  state.pointerDown = false;
  state.draggingNodeId = null;
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
  if (e.key === '1') setTool('node');
  else if (e.key === '2') setTool('trail');
  else if (e.key === '3') setTool('salt');
  else if (e.key === '4') setTool('spore');
  else if (e.key === ' ') {
    e.preventDefault();
    document.getElementById('btn-pause').click();
  } else if (e.key.toLowerCase() === 'm') {
    document.getElementById('btn-audio').click();
  } else if (e.key.toLowerCase() === 'h') {
    document.getElementById('lab-drawer').classList.toggle('collapsed');
  } else if (e.key.toLowerCase() === 's') {
    saveSnapshot();
  }
});

window.addEventListener('resize', resizeCanvases);

// Main animation loop (fixed 60Hz simulation step so 120Hz ProMotion displays keep biological groove)
const STEP_MS = 1000 / 60;
function tick(now) {
  const dt = Math.min(50, Math.max(0, now - state.lastTickTime));
  state.lastTickTime = now;

  if (!state.paused) {
    state.stepAccumulator += dt;
    let steps = 0;
    let lastResult = null;
    const pal = PALETTES[state.paletteId] || PALETTES.abyssal;

    while (state.stepAccumulator >= STEP_MS && steps < 2) {
      lastResult = sim.step();
      state.stepAccumulator -= STEP_MS;
      steps++;

      for (const trig of lastResult.triggers) {
        audio.triggerNote(trig);
        const pos = simToClient(trig.x * sim.width, trig.y * sim.height);
        state.floatingNotes.push({
          x: pos.x + (Math.random() - 0.5) * 14,
          y: pos.y - 16,
          text: trig.noteName,
          color: pal.speciesCss[trig.species % pal.speciesCss.length] || pal.accent,
          alpha: 0.95,
        });
      }
    }

    if (lastResult) {
      audio.updateAtmosphere(lastResult.density, lastResult.saltHits);
    }
  }

  renderTrails();
  renderOverlay();

  // Telemetry update twice a second
  state.frameCount++;
  if (now - state.lastFpsSample >= 450) {
    state.fps = Math.round((state.frameCount * 1000) / (now - state.lastFpsSample));
    state.frameCount = 0;
    state.lastFpsSample = now;
    document.getElementById('stat-agents').textContent = `${(sim.activeAgents / 1000).toFixed(1)}k`;
    document.getElementById('stat-nodes').textContent = `${sim.nodes.length}`;
    document.getElementById('stat-notes').textContent = `${sim.stats.totalTriggers}`;
    document.getElementById('stat-fps').textContent = `${state.fps}`;
  }

  requestAnimationFrame(tick);
}

// Boot
resizeCanvases();
buildHudControls();
applyPaletteTheme('abyssal');
applyPreset('constellation');
updateAudioButton();
requestAnimationFrame(tick);
