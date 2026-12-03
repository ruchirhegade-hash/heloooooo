// Bioluminescent color palettes with precomputed 256-entry RGB ramps for fast canvas rendering

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function buildRamp(stops) {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let j = 0; j < stops.length - 1; j++) {
      if (t >= stops[j][0] && t <= stops[j + 1][0]) {
        s0 = stops[j];
        s1 = stops[j + 1];
        break;
      }
    }
    const span = Math.max(1e-6, s1[0] - s0[0]);
    const localT = (t - s0[0]) / span;
    lut[i * 3] = Math.round(lerp(s0[1][0], s1[1][0], localT));
    lut[i * 3 + 1] = Math.round(lerp(s0[1][1], s1[1][1], localT));
    lut[i * 3 + 2] = Math.round(lerp(s0[1][2], s1[1][2], localT));
  }
  return lut;
}

export const PALETTES = {
  abyssal: {
    id: 'abyssal',
    name: 'Abyssal Bio',
    bg: [4, 9, 18],
    saltColor: [110, 128, 158],
    accent: '#2ef2d0',
    nodeColor: '#67fff0',
    speciesCss: ['#2ef2d0', '#ff4fa3', '#ffb84d'],
    speciesLuts: [
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [8, 56, 98]],
        [0.6, [24, 210, 198]],
        [0.88, [160, 255, 238]],
        [1.0, [245, 255, 255]],
      ]),
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [76, 14, 62]],
        [0.62, [235, 58, 148]],
        [0.9, [255, 178, 218]],
        [1.0, [255, 240, 248]],
      ]),
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [74, 42, 8]],
        [0.62, [242, 162, 42]],
        [0.9, [255, 232, 152]],
        [1.0, [255, 252, 235]],
      ]),
    ],
  },
  mycelium: {
    id: 'mycelium',
    name: 'Neon Mycelium',
    bg: [8, 5, 18],
    saltColor: [130, 118, 162],
    accent: '#c084fc',
    nodeColor: '#e879f9',
    speciesCss: ['#c084fc', '#4ade80', '#38bdf8'],
    speciesLuts: [
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [54, 16, 108]],
        [0.6, [178, 72, 245]],
        [0.88, [240, 172, 255]],
        [1.0, [255, 245, 255]],
      ]),
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [12, 68, 42]],
        [0.6, [54, 224, 128]],
        [0.88, [186, 255, 206]],
        [1.0, [245, 255, 248]],
      ]),
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [12, 48, 96]],
        [0.6, [48, 184, 252]],
        [0.88, [182, 234, 255]],
        [1.0, [245, 252, 255]],
      ]),
    ],
  },
  ember: {
    id: 'ember',
    name: 'Solar Petri',
    bg: [12, 6, 5],
    saltColor: [148, 126, 120],
    accent: '#fb923c',
    nodeColor: '#fde047',
    speciesCss: ['#fb923c', '#f43f5e', '#38bdf8'],
    speciesLuts: [
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.22, [88, 22, 8]],
        [0.58, [245, 118, 28]],
        [0.88, [255, 226, 124]],
        [1.0, [255, 252, 230]],
      ]),
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [82, 10, 32]],
        [0.6, [238, 48, 98]],
        [0.88, [255, 166, 192]],
        [1.0, [255, 238, 244]],
      ]),
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [14, 48, 86]],
        [0.6, [56, 189, 248]],
        [0.88, [186, 238, 255]],
        [1.0, [242, 252, 255]],
      ]),
    ],
  },
  phosphor: {
    id: 'phosphor',
    name: 'Phosphor Lab',
    bg: [3, 12, 7],
    saltColor: [98, 140, 116],
    accent: '#4ade80',
    nodeColor: '#a7f3d0',
    speciesCss: ['#4ade80', '#facc15', '#22d3ee'],
    speciesLuts: [
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [10, 68, 34]],
        [0.6, [52, 224, 116]],
        [0.88, [178, 255, 204]],
        [1.0, [242, 255, 246]],
      ]),
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [76, 62, 8]],
        [0.6, [240, 202, 32]],
        [0.88, [255, 244, 152]],
        [1.0, [255, 254, 230]],
      ]),
      buildRamp([
        [0.0, [0, 0, 0]],
        [0.25, [10, 62, 76]],
        [0.6, [34, 211, 238]],
        [0.88, [176, 246, 255]],
        [1.0, [240, 253, 255]],
      ]),
    ],
  },
};
