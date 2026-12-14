import { noteNameToMidi, midiToNoteInfo } from './music.js';

/**
 * Helper to create a structured note entry matching our MusicXML model.
 * @param {string} noteStr e.g. 'E4', 'D#5', 'C3'
 * @param {'right'|'left'} hand
 * @param {number} finger 1..5 (1 = palec, 5 = malíček)
 */
function n(noteStr, hand, finger) {
  const midi = noteNameToMidi(noteStr);
  const info = midiToNoteInfo(midi);
  return {
    midi,
    name: info.name,
    hand,
    finger,
  };
}

export const DEMO_SONGS = [
  {
    id: 'ode-to-joy',
    title: 'Óda na radost — L. van Beethoven',
    bpm: 100,
    timeSignature: [4, 4],
    steps: [
      // Takt 1
      { measure: 1, beats: 1, notes: [n('E4', 'right', 3), n('C3', 'left', 5)] },
      { measure: 1, beats: 1, notes: [n('E4', 'right', 3)] },
      { measure: 1, beats: 1, notes: [n('F4', 'right', 4)] },
      { measure: 1, beats: 1, notes: [n('G4', 'right', 5)] },
      // Takt 2
      { measure: 2, beats: 1, notes: [n('G4', 'right', 5), n('G2', 'left', 5)] },
      { measure: 2, beats: 1, notes: [n('F4', 'right', 4)] },
      { measure: 2, beats: 1, notes: [n('E4', 'right', 3)] },
      { measure: 2, beats: 1, notes: [n('D4', 'right', 2)] },
      // Takt 3
      { measure: 3, beats: 1, notes: [n('C4', 'right', 1), n('C3', 'left', 5)] },
      { measure: 3, beats: 1, notes: [n('C4', 'right', 1)] },
      { measure: 3, beats: 1, notes: [n('D4', 'right', 2)] },
      { measure: 3, beats: 1, notes: [n('E4', 'right', 3)] },
      // Takt 4 (tečkovaná čtvrťová + osmina + půlová)
      { measure: 4, beats: 1.5, notes: [n('E4', 'right', 3), n('G3', 'left', 1)] },
      { measure: 4, beats: 0.5, notes: [n('D4', 'right', 2)] },
      { measure: 4, beats: 2, notes: [n('D4', 'right', 2)] },
      // Takt 5
      { measure: 5, beats: 1, notes: [n('E4', 'right', 3), n('C3', 'left', 5)] },
      { measure: 5, beats: 1, notes: [n('E4', 'right', 3)] },
      { measure: 5, beats: 1, notes: [n('F4', 'right', 4)] },
      { measure: 5, beats: 1, notes: [n('G4', 'right', 5)] },
      // Takt 6
      { measure: 6, beats: 1, notes: [n('G4', 'right', 5), n('G2', 'left', 5)] },
      { measure: 6, beats: 1, notes: [n('F4', 'right', 4)] },
      { measure: 6, beats: 1, notes: [n('E4', 'right', 3)] },
      { measure: 6, beats: 1, notes: [n('D4', 'right', 2)] },
      // Takt 7
      { measure: 7, beats: 1, notes: [n('C4', 'right', 1), n('C3', 'left', 5)] },
      { measure: 7, beats: 1, notes: [n('C4', 'right', 1)] },
      { measure: 7, beats: 1, notes: [n('D4', 'right', 2)] },
      { measure: 7, beats: 1, notes: [n('E4', 'right', 3)] },
      // Takt 8 (tečkovaná čtvrťová + osmina + půlová)
      { measure: 8, beats: 1.5, notes: [n('D4', 'right', 2), n('G3', 'left', 1)] },
      { measure: 8, beats: 0.5, notes: [n('C4', 'right', 1)] },
      { measure: 8, beats: 2, notes: [n('C4', 'right', 1), n('E4', 'right', 3), n('C3', 'left', 5)] },
    ],
  },
  {
    id: 'ovcaci-ctveraci',
    title: 'Ovčáci, čtveráci — Česká lidová',
    bpm: 108,
    timeSignature: [4, 4],
    steps: [
      // Takt 1
      { measure: 1, beats: 1, notes: [n('C4', 'right', 1), n('C3', 'left', 5)] },
      { measure: 1, beats: 1, notes: [n('E4', 'right', 3), n('G3', 'left', 1)] },
      { measure: 1, beats: 2, notes: [n('G4', 'right', 5), n('E3', 'left', 3)] },
      // Takt 2
      { measure: 2, beats: 1, notes: [n('C4', 'right', 1), n('C3', 'left', 5)] },
      { measure: 2, beats: 1, notes: [n('E4', 'right', 3), n('G3', 'left', 1)] },
      { measure: 2, beats: 2, notes: [n('G4', 'right', 5), n('E3', 'left', 3)] },
      // Takt 3
      { measure: 3, beats: 0.5, notes: [n('E4', 'right', 3), n('C3', 'left', 5)] },
      { measure: 3, beats: 0.5, notes: [n('E4', 'right', 3)] },
      { measure: 3, beats: 0.5, notes: [n('D4', 'right', 2), n('G3', 'left', 1)] },
      { measure: 3, beats: 0.5, notes: [n('E4', 'right', 3)] },
      { measure: 3, beats: 1, notes: [n('F4', 'right', 4), n('G2', 'left', 5)] },
      { measure: 3, beats: 1, notes: [n('D4', 'right', 2)] },
      // Takt 4
      { measure: 4, beats: 1, notes: [n('E4', 'right', 3), n('C3', 'left', 5)] },
      { measure: 4, beats: 1, notes: [n('D4', 'right', 2), n('G3', 'left', 1)] },
      { measure: 4, beats: 2, notes: [n('C4', 'right', 1), n('C3', 'left', 5)] },
    ],
  },
  {
    id: 'fur-elise-intro',
    title: 'Pro Elišku (úvod) — L. van Beethoven',
    bpm: 74,
    timeSignature: [3, 8],
    steps: [
      // Takt 1 (předtaktí)
      { measure: 1, beats: 0.5, notes: [n('E5', 'right', 5)] },
      { measure: 1, beats: 0.5, notes: [n('D#5', 'right', 4)] },
      // Takt 2
      { measure: 2, beats: 0.5, notes: [n('E5', 'right', 5)] },
      { measure: 2, beats: 0.5, notes: [n('D#5', 'right', 4)] },
      { measure: 2, beats: 0.5, notes: [n('E5', 'right', 5)] },
      { measure: 2, beats: 0.5, notes: [n('B4', 'right', 2)] },
      { measure: 2, beats: 0.5, notes: [n('D5', 'right', 4)] },
      { measure: 2, beats: 0.5, notes: [n('C5', 'right', 3)] },
      // Takt 3
      { measure: 3, beats: 0.5, notes: [n('A4', 'right', 1), n('A2', 'left', 5)] },
      { measure: 3, beats: 0.5, notes: [n('E3', 'left', 2)] },
      { measure: 3, beats: 0.5, notes: [n('A3', 'left', 1)] },
      { measure: 3, beats: 0.5, notes: [n('C4', 'right', 1)] },
      { measure: 3, beats: 0.5, notes: [n('E4', 'right', 2)] },
      { measure: 3, beats: 0.5, notes: [n('A4', 'right', 3)] },
      // Takt 4
      { measure: 4, beats: 0.5, notes: [n('B4', 'right', 4), n('E2', 'left', 5)] },
      { measure: 4, beats: 0.5, notes: [n('E3', 'left', 2)] },
      { measure: 4, beats: 0.5, notes: [n('G#3', 'left', 1)] },
      { measure: 4, beats: 0.5, notes: [n('E4', 'right', 1)] },
      { measure: 4, beats: 0.5, notes: [n('G#4', 'right', 2)] },
      { measure: 4, beats: 0.5, notes: [n('B4', 'right', 3)] },
      // Takt 5
      { measure: 5, beats: 0.5, notes: [n('C5', 'right', 4), n('A2', 'left', 5)] },
      { measure: 5, beats: 0.5, notes: [n('E3', 'left', 2)] },
      { measure: 5, beats: 1.5, notes: [n('A3', 'left', 1)] },
    ],
  },
];
