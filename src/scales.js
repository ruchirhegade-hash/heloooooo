// Musical scales and pitch-mapping utilities for Slime Synth

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const SCALES = {
  pentatonic: {
    id: 'pentatonic',
    name: 'Pentatonic Dream',
    rootMidi: 48, // C3
    intervals: [0, 2, 4, 7, 9],
    droneMidi: [36, 43], // C2, G2
  },
  lydian: {
    id: 'lydian',
    name: 'Lydian Float',
    rootMidi: 53, // F3
    intervals: [0, 2, 4, 6, 7, 9, 11],
    droneMidi: [41, 48], // F2, C3
  },
  dorian: {
    id: 'dorian',
    name: 'Dorian Mystery',
    rootMidi: 50, // D3
    intervals: [0, 2, 3, 5, 7, 9, 10],
    droneMidi: [38, 45], // D2, A2
  },
  hirajoshi: {
    id: 'hirajoshi',
    name: 'Hirajoshi',
    rootMidi: 48, // C3
    intervals: [0, 2, 3, 7, 8],
    droneMidi: [36, 43],
  },
  phrygian: {
    id: 'phrygian',
    name: 'Phrygian Dark',
    rootMidi: 52, // E3
    intervals: [0, 1, 3, 5, 7, 8, 10],
    droneMidi: [40, 47], // E2, B2
  },
  alien: {
    id: 'alien',
    name: 'Microtonal Bio',
    rootMidi: 48,
    // Bohlen-Pierce / non-octave inspired fractional semitones
    intervals: [0, 1.46, 3.15, 4.98, 6.72, 8.41, 10.18],
    droneMidi: [36, 42.72],
  },
};

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToNoteName(midi) {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  const cents = Math.round((midi - rounded) * 100);
  if (Math.abs(cents) >= 10) {
    return `${name}${octave}${cents > 0 ? '+' : ''}${cents}c`;
  }
  return `${name}${octave}`;
}

/**
 * Map a normalized vertical coordinate ny (0 = top/high pitch, 1 = bottom/low pitch)
 * onto a note in the active scale spanning ~2.5 octaves.
 */
export function positionToPitch(ny, scaleId = 'pentatonic') {
  const scale = SCALES[scaleId] || SCALES.pentatonic;
  const clamped = Math.max(0, Math.min(1, ny));
  const octaves = 2.5;
  const totalSteps = Math.floor(scale.intervals.length * octaves);
  const stepIndex = Math.round((1 - clamped) * totalSteps);
  const octaveOffset = Math.floor(stepIndex / scale.intervals.length);
  const degree = stepIndex % scale.intervals.length;
  const midi = scale.rootMidi + octaveOffset * 12 + scale.intervals[degree];

  return {
    midi,
    freq: midiToFreq(midi),
    noteName: midiToNoteName(midi),
    degree,
  };
}
