// Physarum polycephalum multi-species chemotaxis engine + harmonic node flux triggers
import { positionToPitch } from './scales.js';

export const DEFAULT_PARAMS = {
  agentCount: 22000,
  speciesCount: 1, // 1 to 3
  sensorAngle: 0.52, // radians (~30 deg)
  sensorDist: 11.0, // simulation pixels
  turnSpeed: 0.42, // radians per step
  moveSpeed: 1.45, // simulation pixels per step
  depositAmount: 0.42,
  decayRate: 0.945,
  diffuseWeight: 0.48,
  rivalRepulsion: 0.65,
  randomJitter: 0.14,
  scaleId: 'pentatonic',
};

export const PRESET_META = [
  {
    id: 'constellation',
    name: 'Harmonic Ring',
    desc: 'Orbital chord mandala that weaves itself into a generative music box',
  },
  {
    id: 'tokyo',
    name: 'Tokyo Rail',
    desc: 'Classic Physarum shortest-path transport network with central hub',
  },
  {
    id: 'maze',
    name: 'Salt Maze',
    desc: 'Slime navigates toxic salt corridors to unlock harmonic beacons',
  },
  {
    id: 'symbiosis',
    name: '3-Strain Ecosystem',
    desc: 'Three competing bioluminescent strains battling over harmonic food',
  },
  {
    id: 'blank',
    name: 'Clean Dish',
    desc: 'Empty petri dish — place your own notes, trails, and salt walls',
  },
];

const TAU = Math.PI * 2;

export class PhysarumSim {
  constructor(width = 480, height = 300, params = {}) {
    this.width = width;
    this.height = height;
    this.params = { ...DEFAULT_PARAMS, ...params };

    this.size = width * height;
    // 3 species trail buffers + scratch buffer for diffusion
    this.trails = [
      new Float32Array(this.size),
      new Float32Array(this.size),
      new Float32Array(this.size),
    ];
    this.scratch = new Float32Array(this.size);
    this.salt = new Float32Array(this.size);

    // Structure-of-Arrays for cache-friendly agent stepping
    this.maxAgents = 40000;
    this.activeAgents = Math.min(this.maxAgents, this.params.agentCount);
    this.ax = new Float32Array(this.maxAgents);
    this.ay = new Float32Array(this.maxAgents);
    this.aa = new Float32Array(this.maxAgents);
    this.as = new Uint8Array(this.maxAgents);

    this.nodes = [];
    this.nextNodeId = 1;
    this.ripples = [];
    this.time = 0;

    // Telemetry metrics updated each step
    this.stats = {
      networkDensity: 0,
      saltHits: 0,
      totalTriggers: 0,
      activeSpecies: this.params.speciesCount,
    };

    this.seedAgents('ring');
  }

  resize(width, height) {
    const newW = Math.max(160, Math.round(width));
    const newH = Math.max(120, Math.round(height));
    if (newW === this.width && newH === this.height) return;

    const sx = newW / this.width;
    const sy = newH / this.height;

    this.width = newW;
    this.height = newH;
    this.size = newW * newH;
    this.trails = [
      new Float32Array(this.size),
      new Float32Array(this.size),
      new Float32Array(this.size),
    ];
    this.scratch = new Float32Array(this.size);
    this.salt = new Float32Array(this.size);

    for (let i = 0; i < this.activeAgents; i++) {
      this.ax[i] = Math.max(1, Math.min(newW - 2, this.ax[i] * sx));
      this.ay[i] = Math.max(1, Math.min(newH - 2, this.ay[i] * sy));
    }
    for (const node of this.nodes) {
      node.x *= sx;
      node.y *= sy;
    }
  }

  setParam(key, value) {
    this.params[key] = value;
    if (key === 'agentCount') {
      const target = Math.max(1000, Math.min(this.maxAgents, Math.round(value)));
      if (target > this.activeAgents) {
        const cx = this.width * 0.5;
        const cy = this.height * 0.5;
        for (let i = this.activeAgents; i < target; i++) {
          const r = Math.random() * Math.min(this.width, this.height) * 0.25;
          const theta = Math.random() * TAU;
          this.ax[i] = Math.max(2, Math.min(this.width - 3, cx + Math.cos(theta) * r));
          this.ay[i] = Math.max(2, Math.min(this.height - 3, cy + Math.sin(theta) * r));
          this.aa[i] = theta + Math.PI;
          this.as[i] = i % this.params.speciesCount;
        }
      }
      this.activeAgents = target;
    } else if (key === 'speciesCount') {
      const count = Math.max(1, Math.min(3, Math.round(value)));
      this.params.speciesCount = count;
      this.stats.activeSpecies = count;
      for (let i = 0; i < this.activeAgents; i++) {
        this.as[i] = i % count;
      }
      if (count < 3) this.trails[2].fill(0);
      if (count < 2) this.trails[1].fill(0);
    } else if (key === 'scaleId') {
      this.refreshNodePitches();
    }
  }

  refreshNodePitches() {
    for (const node of this.nodes) {
      const ny = node.y / this.height;
      const pitch = positionToPitch(ny, this.params.scaleId);
      node.midi = pitch.midi;
      node.freq = pitch.freq;
      node.noteName = pitch.noteName;
    }
  }

  clearTrails() {
    for (let s = 0; s < 3; s++) this.trails[s].fill(0);
  }

  clearAll() {
    this.clearTrails();
    this.salt.fill(0);
    this.nodes = [];
    this.ripples = [];
    this.stats.totalTriggers = 0;
  }

  seedAgents(mode = 'ring', originX = this.width * 0.5, originY = this.height * 0.5) {
    const cx = originX;
    const cy = originY;
    const minDim = Math.min(this.width, this.height);
    const speciesCount = this.params.speciesCount;

    for (let i = 0; i < this.activeAgents; i++) {
      const sp = i % speciesCount;
      this.as[i] = sp;

      if (mode === 'center') {
        const r = Math.sqrt(Math.random()) * minDim * 0.12;
        const theta = Math.random() * TAU;
        this.ax[i] = Math.max(2, Math.min(this.width - 3, cx + Math.cos(theta) * r));
        this.ay[i] = Math.max(2, Math.min(this.height - 3, cy + Math.sin(theta) * r));
        this.aa[i] = theta;
      } else if (mode === 'clusters') {
        const angleBase = (sp / Math.max(1, speciesCount)) * TAU - Math.PI * 0.5;
        const dist = minDim * 0.28;
        const scx = this.width * 0.5 + Math.cos(angleBase) * dist;
        const scy = this.height * 0.5 + Math.sin(angleBase) * dist;
        const r = Math.sqrt(Math.random()) * minDim * 0.1;
        const theta = Math.random() * TAU;
        this.ax[i] = Math.max(2, Math.min(this.width - 3, scx + Math.cos(theta) * r));
        this.ay[i] = Math.max(2, Math.min(this.height - 3, scy + Math.sin(theta) * r));
        this.aa[i] = Math.atan2(this.height * 0.5 - this.ay[i], this.width * 0.5 - this.ax[i]) + (Math.random() - 0.5) * 1.2;
      } else if (mode === 'random') {
        this.ax[i] = 4 + Math.random() * (this.width - 8);
        this.ay[i] = 4 + Math.random() * (this.height - 8);
        this.aa[i] = Math.random() * TAU;
      } else {
        // 'ring' inward
        const r = minDim * (0.12 + Math.random() * 0.24);
        const theta = Math.random() * TAU;
        this.ax[i] = Math.max(2, Math.min(this.width - 3, cx + Math.cos(theta) * r));
        this.ay[i] = Math.max(2, Math.min(this.height - 3, cy + Math.sin(theta) * r));
        this.aa[i] = theta + Math.PI + (Math.random() - 0.5) * 0.4;
      }
    }
  }

  addNode(x, y, opts = {}) {
    const cx = Math.max(10, Math.min(this.width - 10, x));
    const cy = Math.max(10, Math.min(this.height - 10, y));
    const pitch = positionToPitch(cy / this.height, this.params.scaleId);
    const node = {
      id: this.nextNodeId++,
      x: cx,
      y: cy,
      radius: opts.radius ?? 9,
      strength: opts.strength ?? 1.0,
      midi: opts.midi ?? pitch.midi,
      freq: opts.freq ?? pitch.freq,
      noteName: opts.noteName ?? pitch.noteName,
      charge: 0,
      cooldown: 0,
      pulse: 0.7, // visual glow pulse 0..1
      label: opts.label || null,
    };
    this.nodes.push(node);
    this.ripples.push({
      x: cx,
      y: cy,
      radius: node.radius,
      maxRadius: 46,
      alpha: 0.9,
      species: 0,
    });
    return node;
  }

  moveNode(nodeId, x, y) {
    const node = this.nodes.find((n) => n.id === nodeId);
    if (!node) return null;
    node.x = Math.max(10, Math.min(this.width - 10, x));
    node.y = Math.max(10, Math.min(this.height - 10, y));
    const pitch = positionToPitch(node.y / this.height, this.params.scaleId);
    node.midi = pitch.midi;
    node.freq = pitch.freq;
    node.noteName = pitch.noteName;
    return node;
  }

  removeNodeAt(x, y, maxDist = 18) {
    let bestIdx = -1;
    let bestD2 = maxDist * maxDist;
    for (let i = 0; i < this.nodes.length; i++) {
      const dx = this.nodes[i].x - x;
      const dy = this.nodes[i].y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      return this.nodes.splice(bestIdx, 1)[0];
    }
    return null;
  }

  findNodeAt(x, y, maxDist = 16) {
    let best = null;
    let bestD2 = maxDist * maxDist;
    for (const node of this.nodes) {
      const dx = node.x - x;
      const dy = node.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = node;
      }
    }
    return best;
  }

  paintTrail(x, y, radius = 8, intensity = 1.6, species = 0) {
    const sp = species % this.params.speciesCount;
    const trail = this.trails[sp];
    const r = Math.ceil(radius);
    const r2 = radius * radius;
    const minX = Math.max(1, Math.floor(x - r));
    const maxX = Math.min(this.width - 2, Math.ceil(x + r));
    const minY = Math.max(1, Math.floor(y - r));
    const maxY = Math.min(this.height - 2, Math.ceil(y + r));

    for (let py = minY; py <= maxY; py++) {
      const dy = py - y;
      const row = py * this.width;
      for (let px = minX; px <= maxX; px++) {
        const dx = px - x;
        const d2 = dx * dx + dy * dy;
        if (d2 <= r2) {
          const falloff = 1 - Math.sqrt(d2) / radius;
          const idx = row + px;
          if (this.salt[idx] < 0.2) {
            trail[idx] = Math.min(4.0, trail[idx] + intensity * falloff);
          }
        }
      }
    }
  }

  paintSalt(x, y, radius = 10, erase = false) {
    const r = Math.ceil(radius);
    const r2 = radius * radius;
    const minX = Math.max(1, Math.floor(x - r));
    const maxX = Math.min(this.width - 2, Math.ceil(x + r));
    const minY = Math.max(1, Math.floor(y - r));
    const maxY = Math.min(this.height - 2, Math.ceil(y + r));

    for (let py = minY; py <= maxY; py++) {
      const dy = py - y;
      const row = py * this.width;
      for (let px = minX; px <= maxX; px++) {
        const dx = px - x;
        const d2 = dx * dx + dy * dy;
        if (d2 <= r2) {
          const idx = row + px;
          if (erase) {
            this.salt[idx] = 0;
          } else {
            const falloff = 1 - Math.sqrt(d2) / radius;
            this.salt[idx] = Math.min(1.0, this.salt[idx] + 0.85 * (0.4 + 0.6 * falloff));
            for (let s = 0; s < this.params.speciesCount; s++) {
              this.trails[s][idx] *= 0.2;
            }
          }
        }
      }
    }
  }

  paintSaltSegment(x0, y0, x1, y1, radius = 6) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / (radius * 0.45)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.paintSalt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius, false);
    }
  }

  spawnSporeBurst(x, y, count = 900, species = null) {
    // Reassign a rolling slice of agents into a vibrant radial burst at (x, y)
    const n = Math.min(count, this.activeAgents);
    const start = Math.floor(Math.random() * this.activeAgents);
    const spCount = this.params.speciesCount;
    for (let k = 0; k < n; k++) {
      const i = (start + k) % this.activeAgents;
      const angle = Math.random() * TAU;
      const r = Math.sqrt(Math.random()) * 7;
      this.ax[i] = Math.max(2, Math.min(this.width - 3, x + Math.cos(angle) * r));
      this.ay[i] = Math.max(2, Math.min(this.height - 3, y + Math.sin(angle) * r));
      this.aa[i] = angle;
      this.as[i] = species === null ? k % spCount : species % spCount;
    }
    this.ripples.push({
      x,
      y,
      radius: 4,
      maxRadius: 36,
      alpha: 0.75,
      species: species === null ? 0 : species % spCount,
    });
  }

  loadPreset(presetId) {
    this.clearAll();
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const minDim = Math.min(w, h);

    if (presetId === 'constellation') {
      this.setParam('speciesCount', 1);
      this.setParam('sensorAngle', 0.52);
      this.setParam('sensorDist', 11.5);
      this.setParam('turnSpeed', 0.44);
      this.setParam('decayRate', 0.948);
      this.seedAgents('center', cx, cy);

      const count = 8;
      const rx = w * 0.31;
      const ry = h * 0.33;
      for (let i = 0; i < count; i++) {
        const theta = (i / count) * TAU - Math.PI * 0.5;
        this.addNode(cx + Math.cos(theta) * rx, cy + Math.sin(theta) * ry, { radius: 8.5 });
      }
      this.addNode(cx, cy, { radius: 10 });
    } else if (presetId === 'tokyo') {
      this.setParam('speciesCount', 1);
      this.setParam('sensorAngle', 0.45);
      this.setParam('sensorDist', 13.0);
      this.setParam('turnSpeed', 0.38);
      this.setParam('decayRate', 0.955);
      this.seedAgents('center', cx, cy);

      // Tokyo hub + surrounding metro stations
      this.addNode(cx, cy, { radius: 10.5, label: 'HUB' });
      const stations = [
        [-0.28, -0.30], [0.02, -0.36], [0.27, -0.26],
        [0.36, 0.02], [0.26, 0.28], [0.01, 0.35],
        [-0.25, 0.28], [-0.36, 0.01], [-0.15, -0.14],
        [0.16, -0.11], [0.15, 0.14], [-0.14, 0.13],
      ];
      for (const [ox, oy] of stations) {
        this.addNode(cx + ox * w, cy + oy * h, { radius: 7.5 });
      }
    } else if (presetId === 'maze') {
      this.setParam('speciesCount', 1);
      this.setParam('sensorAngle', 0.62);
      this.setParam('sensorDist', 10.0);
      this.setParam('turnSpeed', 0.52);
      this.setParam('decayRate', 0.95);
      this.seedAgents('center', w * 0.14, h * 0.5);

      // Build three staggered salt baffle walls with gaps
      const x1 = w * 0.33;
      const x2 = w * 0.55;
      const x3 = w * 0.74;
      this.paintSaltSegment(x1, h * 0.06, x1, h * 0.62, 6);
      this.paintSaltSegment(x1, h * 0.80, x1, h * 0.96, 6);

      this.paintSaltSegment(x2, h * 0.04, x2, h * 0.24, 6);
      this.paintSaltSegment(x2, h * 0.42, x2, h * 0.94, 6);

      this.paintSaltSegment(x3, h * 0.06, x3, h * 0.58, 6);
      this.paintSaltSegment(x3, h * 0.76, x3, h * 0.95, 6);

      // Stepping-stone harmonic waypoints + high-value goals
      this.addNode(w * 0.14, h * 0.5, { radius: 9, label: 'START' });
      this.addNode(w * 0.33, h * 0.71, { radius: 8 });
      this.addNode(w * 0.55, h * 0.33, { radius: 8 });
      this.addNode(w * 0.74, h * 0.67, { radius: 8 });
      this.addNode(w * 0.88, h * 0.28, { radius: 10, label: 'GOAL A' });
      this.addNode(w * 0.88, h * 0.74, { radius: 10, label: 'GOAL B' });
    } else if (presetId === 'symbiosis') {
      this.setParam('speciesCount', 3);
      this.setParam('sensorAngle', 0.55);
      this.setParam('sensorDist', 12.0);
      this.setParam('turnSpeed', 0.46);
      this.setParam('decayRate', 0.942);
      this.seedAgents('clusters');

      const ringNodes = 6;
      for (let i = 0; i < ringNodes; i++) {
        const theta = (i / ringNodes) * TAU + Math.PI / 6;
        this.addNode(
          cx + Math.cos(theta) * minDim * 0.36,
          cy + Math.sin(theta) * minDim * 0.36,
          { radius: 8.5 }
        );
      }
      this.addNode(cx, cy, { radius: 9.5 });
    } else {
      // blank petri dish with a soft central colony
      this.setParam('speciesCount', 1);
      this.seedAgents('ring', cx, cy);
    }
  }

  sampleSense(x, y, species) {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 1 || ix >= this.width - 1 || iy < 1 || iy >= this.height - 1) {
      return -2.5;
    }
    const idx = iy * this.width + ix;
    const saltVal = this.salt[idx];
    if (saltVal > 0.05) {
      return -8.0 * saltVal;
    }
    let val = this.trails[species][idx];
    const spCount = this.params.speciesCount;
    if (spCount > 1) {
      const rep = this.params.rivalRepulsion;
      for (let s = 0; s < spCount; s++) {
        if (s !== species) {
          val -= this.trails[s][idx] * rep;
        }
      }
    }
    return val;
  }

  step() {
    this.time += 1;
    const w = this.width;
    const h = this.height;
    const p = this.params;
    const spCount = p.speciesCount;

    // 1. Food nodes emit gentle pheromone scent into all active species channels
    for (const node of this.nodes) {
      if (node.cooldown > 0) node.cooldown -= 1;
      node.pulse *= 0.92;
      node.charge *= 0.94;

      const nx = Math.round(node.x);
      const ny = Math.round(node.y);
      const haloR = Math.ceil(node.radius * 1.45);
      const haloR2 = haloR * haloR;
      const minX = Math.max(1, nx - haloR);
      const maxX = Math.min(w - 2, nx + haloR);
      const minY = Math.max(1, ny - haloR);
      const maxY = Math.min(h - 2, ny + haloR);

      for (let py = minY; py <= maxY; py++) {
        const dy = py - ny;
        const row = py * w;
        for (let px = minX; px <= maxX; px++) {
          const dx = px - nx;
          const d2 = dx * dx + dy * dy;
          if (d2 <= haloR2) {
            const idx = row + px;
            if (this.salt[idx] > 0.25) continue;
            const boost = 0.085 * node.strength * (1 - d2 / haloR2);
            for (let s = 0; s < spCount; s++) {
              const nextVal = this.trails[s][idx] + boost;
              this.trails[s][idx] = nextVal > 3.5 ? 3.5 : nextVal;
            }
          }
        }
      }
    }

    // 2. Step all agents (sense -> steer -> move -> deposit)
    const sa = p.sensorAngle;
    const sd = p.sensorDist;
    const ts = p.turnSpeed;
    const ms = p.moveSpeed;
    const dep = p.depositAmount;
    const jitter = p.randomJitter;
    const nAgents = this.activeAgents;
    const ax = this.ax;
    const ay = this.ay;
    const aa = this.aa;
    const as = this.as;
    const salt = this.salt;

    // Track per-node hits this frame
    const nodeCount = this.nodes.length;
    const nodeHits = nodeCount > 0 ? new Float32Array(nodeCount) : null;
    const nodeSpeciesVotes = nodeCount > 0 ? new Uint16Array(nodeCount * 3) : null;
    let saltHits = 0;

    for (let i = 0; i < nAgents; i++) {
      let x = ax[i];
      let y = ay[i];
      let angle = aa[i];
      const sp = as[i] < spCount ? as[i] : 0;

      // Sense front, left, right
      const fx = x + Math.cos(angle) * sd;
      const fy = y + Math.sin(angle) * sd;
      const lx = x + Math.cos(angle - sa) * sd;
      const ly = y + Math.sin(angle - sa) * sd;
      const rx = x + Math.cos(angle + sa) * sd;
      const ry = y + Math.sin(angle + sa) * sd;

      const vF = this.sampleSense(fx, fy, sp);
      const vL = this.sampleSense(lx, ly, sp);
      const vR = this.sampleSense(rx, ry, sp);

      if (vF > vL && vF > vR) {
        // stay on course with tiny biological wobble
        angle += (Math.random() - 0.5) * jitter;
      } else if (vF < vL && vF < vR) {
        angle += (Math.random() < 0.5 ? -1 : 1) * ts;
      } else if (vL > vR) {
        angle -= ts * (0.7 + Math.random() * 0.5);
      } else if (vR > vL) {
        angle += ts * (0.7 + Math.random() * 0.5);
      } else {
        angle += (Math.random() - 0.5) * jitter * 1.8;
      }

      let nx = x + Math.cos(angle) * ms;
      let ny = y + Math.sin(angle) * ms;

      // Boundary reflection
      if (nx < 2 || nx >= w - 2) {
        angle = Math.PI - angle + (Math.random() - 0.5) * 0.4;
        nx = Math.max(2, Math.min(w - 3, x));
      }
      if (ny < 2 || ny >= h - 2) {
        angle = -angle + (Math.random() - 0.5) * 0.4;
        ny = Math.max(2, Math.min(h - 3, y));
      }

      const idx = (ny | 0) * w + (nx | 0);
      if (salt[idx] > 0.25) {
        // Recoil sharply off salt wall
        angle += Math.PI + (Math.random() - 0.5) * 1.1;
        nx = x;
        ny = y;
        saltHits++;
      } else {
        const tBuf = this.trails[sp];
        const v = tBuf[idx] + dep;
        tBuf[idx] = v > 3.5 ? 3.5 : v;
      }

      ax[i] = nx;
      ay[i] = ny;
      aa[i] = angle;

      // Sample every 4th agent for node flux (fast + statistically smooth)
      if (nodeCount > 0 && (i & 3) === 0) {
        for (let n = 0; n < nodeCount; n++) {
          const node = this.nodes[n];
          const dx = nx - node.x;
          const dy = ny - node.y;
          const r = node.radius + 3;
          if (dx * dx + dy * dy <= r * r) {
            nodeHits[n] += 1;
            nodeSpeciesVotes[n * 3 + sp] += 1;
          }
        }
      }
    }

    // 3. Evaluate harmonic node triggers
    const triggers = [];
    // Threshold scales sensibly with total agents
    const triggerThreshold = Math.max(12, nAgents * 0.0014);
    for (let n = 0; n < nodeCount; n++) {
      const node = this.nodes[n];
      const flux = nodeHits[n];
      node.charge = Math.min(triggerThreshold * 1.5, node.charge + flux * 0.45);

      if (node.cooldown <= 0 && node.charge >= triggerThreshold) {
        // Pick dominant species at this node
        let domSp = 0;
        let bestVotes = nodeSpeciesVotes[n * 3];
        for (let s = 1; s < spCount; s++) {
          const votes = nodeSpeciesVotes[n * 3 + s];
          if (votes > bestVotes) {
            bestVotes = votes;
            domSp = s;
          }
        }

        const velocity = Math.min(1, Math.max(0.28, flux / (triggerThreshold * 0.9)));
        node.charge = 0;
        // Musical cooldown between 14 and 34 frames (~230ms–560ms at 60fps)
        node.cooldown = Math.round(16 + Math.random() * 16);
        node.pulse = 1.0;
        this.stats.totalTriggers += 1;

        this.ripples.push({
          x: node.x,
          y: node.y,
          radius: node.radius,
          maxRadius: 34 + velocity * 34,
          alpha: 0.95,
          species: domSp,
        });

        triggers.push({
          nodeId: node.id,
          x: node.x / w,
          y: node.y / h,
          freq: node.freq,
          midi: node.midi,
          noteName: node.noteName,
          velocity,
          species: domSp,
        });
      }
    }

    // 4. Diffuse & decay active species trail buffers
    const decay = p.decayRate;
    const diff = p.diffuseWeight;
    const keep = 1 - diff;
    const scratch = this.scratch;
    let densitySum = 0;

    for (let s = 0; s < spCount; s++) {
      const src = this.trails[s];
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        const up = row - w;
        const dn = row + w;
        for (let x = 1; x < w - 1; x++) {
          const i = row + x;
          const avg =
            (src[up + x - 1] +
              src[up + x] +
              src[up + x + 1] +
              src[i - 1] +
              src[i] +
              src[i + 1] +
              src[dn + x - 1] +
              src[dn + x] +
              src[dn + x + 1]) *
            0.11111111;
          const next = (src[i] * keep + avg * diff) * decay;
          scratch[i] = next < 0.002 ? 0 : next;
        }
      }
      // Swap/copy back (sampling every 32nd cell for fast telemetry)
      for (let i = 0; i < this.size; i++) {
        const v = scratch[i];
        src[i] = v;
        if ((i & 31) === 0) densitySum += v;
      }
    }

    // 5. Advance visual ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.radius += (r.maxRadius - r.radius) * 0.12 + 0.45;
      r.alpha *= 0.92;
      if (r.alpha < 0.03) {
        this.ripples.splice(i, 1);
      }
    }

    const sampledCells = Math.max(1, (this.size >> 5) * spCount);
    this.stats.networkDensity = Math.min(1, (densitySum / sampledCells) * 1.4);
    this.stats.saltHits = saltHits;

    return {
      triggers,
      density: this.stats.networkDensity,
      saltHits,
    };
  }
}
