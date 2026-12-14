import { noteNameToMidi, midiToNoteInfo } from './music.js?v=5';

/**
 * Helper to create a structured note entry matching our MusicXML model.
 * @param {string} noteStr e.g. 'E4', 'D#5', 'C3'
 * @param {'right'|'left'} hand
 * @param {number} finger 1..5 (1 = palec, 5 = malíček)
 * @param {number} [beats] Individual rhythmic duration in quarter-note beats (4 = celá, 2 = půlová, 1 = čtvrťová, 0.5 = osmina)
 */
function n(noteStr, hand, finger, beats = null) {
  const midi = noteNameToMidi(noteStr);
  const info = midiToNoteInfo(midi);
  return {
    midi,
    name: info.name,
    hand,
    finger,
    ...(beats !== null ? { beats } : {}),
  };
}

export const DEMO_SONGS = [
  {
    id: 'ode-to-joy',
    title: 'Óda na radost — L. van Beethoven',
    bpm: 102,
    timeSignature: [4, 4],
    steps: [
      // Takt 1: Pravá 4 čtvrťové, Levá celá nota C3 (4 doby)
      { measure: 1, beats: 1, notes: [n('E4', 'right', 3, 1), n('C3', 'left', 5, 4)] },
      { measure: 1, beats: 1, notes: [n('E4', 'right', 3, 1)] },
      { measure: 1, beats: 1, notes: [n('F4', 'right', 4, 1)] },
      { measure: 1, beats: 1, notes: [n('G4', 'right', 5, 1)] },
      // Takt 2: Pravá 4 čtvrťové, Levá celá nota G2 (4 doby)
      { measure: 2, beats: 1, notes: [n('G4', 'right', 5, 1), n('G2', 'left', 5, 4)] },
      { measure: 2, beats: 1, notes: [n('F4', 'right', 4, 1)] },
      { measure: 2, beats: 1, notes: [n('E4', 'right', 3, 1)] },
      { measure: 2, beats: 1, notes: [n('D4', 'right', 2, 1)] },
      // Takt 3: Pravá 4 čtvrťové, Levá celá nota C3 (4 doby)
      { measure: 3, beats: 1, notes: [n('C4', 'right', 1, 1), n('C3', 'left', 5, 4)] },
      { measure: 3, beats: 1, notes: [n('C4', 'right', 1, 1)] },
      { measure: 3, beats: 1, notes: [n('D4', 'right', 2, 1)] },
      { measure: 3, beats: 1, notes: [n('E4', 'right', 3, 1)] },
      // Takt 4: Tečkovaná čtvrťová (1.5) + osmina s praporkem (0.5) + půlová (2)
      { measure: 4, beats: 1.5, notes: [n('E4', 'right', 3, 1.5), n('G3', 'left', 1, 2)] },
      { measure: 4, beats: 0.5, notes: [n('D4', 'right', 2, 0.5)] },
      { measure: 4, beats: 2, notes: [n('D4', 'right', 2, 2), n('G2', 'left', 5, 2)] },
      // Takt 5
      { measure: 5, beats: 1, notes: [n('E4', 'right', 3, 1), n('C3', 'left', 5, 4)] },
      { measure: 5, beats: 1, notes: [n('E4', 'right', 3, 1)] },
      { measure: 5, beats: 1, notes: [n('F4', 'right', 4, 1)] },
      { measure: 5, beats: 1, notes: [n('G4', 'right', 5, 1)] },
      // Takt 6
      { measure: 6, beats: 1, notes: [n('G4', 'right', 5, 1), n('G2', 'left', 5, 4)] },
      { measure: 6, beats: 1, notes: [n('F4', 'right', 4, 1)] },
      { measure: 6, beats: 1, notes: [n('E4', 'right', 3, 1)] },
      { measure: 6, beats: 1, notes: [n('D4', 'right', 2, 1)] },
      // Takt 7
      { measure: 7, beats: 1, notes: [n('C4', 'right', 1, 1), n('C3', 'left', 5, 4)] },
      { measure: 7, beats: 1, notes: [n('C4', 'right', 1, 1)] },
      { measure: 7, beats: 1, notes: [n('D4', 'right', 2, 1)] },
      { measure: 7, beats: 1, notes: [n('E4', 'right', 3, 1)] },
      // Takt 8: Tečkovaná čtvrťová (1.5) + osmina (0.5) + půlový závěrečný akord (2)
      { measure: 8, beats: 1.5, notes: [n('D4', 'right', 2, 1.5), n('G3', 'left', 1, 2)] },
      { measure: 8, beats: 0.5, notes: [n('C4', 'right', 1, 0.5)] },
      { measure: 8, beats: 2, notes: [n('C4', 'right', 1, 2), n('E4', 'right', 3, 2), n('C3', 'left', 5, 2)] },
    ],
  },
  {
    id: 'ovcaci-ctveraci',
    title: 'Ovčáci, čtveráci — Česká lidová',
    bpm: 108,
    timeSignature: [4, 4],
    steps: [
      // Takt 1: čtvrťová + čtvrťová + půlová
      { measure: 1, beats: 1, notes: [n('C4', 'right', 1, 1), n('C3', 'left', 5, 1)] },
      { measure: 1, beats: 1, notes: [n('E4', 'right', 3, 1), n('G3', 'left', 1, 1)] },
      { measure: 1, beats: 2, notes: [n('G4', 'right', 5, 2), n('E3', 'left', 3, 2)] },
      // Takt 2: čtvrťová + čtvrťová + půlová
      { measure: 2, beats: 1, notes: [n('C4', 'right', 1, 1), n('C3', 'left', 5, 1)] },
      { measure: 2, beats: 1, notes: [n('E4', 'right', 3, 1), n('G3', 'left', 1, 1)] },
      { measure: 2, beats: 2, notes: [n('G4', 'right', 5, 2), n('E3', 'left', 3, 2)] },
      // Takt 3: 4 osminové noty spojené trámcem + 2 čtvrťové (v levé dvě půlové)
      { measure: 3, beats: 0.5, notes: [n('E4', 'right', 3, 0.5), n('C3', 'left', 5, 2)] },
      { measure: 3, beats: 0.5, notes: [n('E4', 'right', 3, 0.5)] },
      { measure: 3, beats: 0.5, notes: [n('D4', 'right', 2, 0.5)] },
      { measure: 3, beats: 0.5, notes: [n('E4', 'right', 3, 0.5)] },
      { measure: 3, beats: 1, notes: [n('F4', 'right', 4, 1), n('G2', 'left', 5, 2)] },
      { measure: 3, beats: 1, notes: [n('D4', 'right', 2, 1)] },
      // Takt 4: čtvrťová + čtvrťová + půlová
      { measure: 4, beats: 1, notes: [n('E4', 'right', 3, 1), n('C3', 'left', 5, 1)] },
      { measure: 4, beats: 1, notes: [n('D4', 'right', 2, 1), n('G3', 'left', 1, 1)] },
      { measure: 4, beats: 2, notes: [n('C4', 'right', 1, 2), n('C3', 'left', 5, 2)] },
    ],
  },
  {
    id: 'fur-elise-intro',
    title: 'Pro Elišku (úvod) — L. van Beethoven',
    bpm: 74,
    timeSignature: [3, 4],
    steps: [
      // Takt 1 (předtaktí — 2 osminy s trámcem)
      { measure: 1, beats: 0.5, notes: [n('E5', 'right', 5, 0.5)] },
      { measure: 1, beats: 0.5, notes: [n('D#5', 'right', 4, 0.5)] },
      // Takt 2 (6 osmin s trámci)
      { measure: 2, beats: 0.5, notes: [n('E5', 'right', 5, 0.5)] },
      { measure: 2, beats: 0.5, notes: [n('D#5', 'right', 4, 0.5)] },
      { measure: 2, beats: 0.5, notes: [n('E5', 'right', 5, 0.5)] },
      { measure: 2, beats: 0.5, notes: [n('B4', 'right', 2, 0.5)] },
      { measure: 2, beats: 0.5, notes: [n('D5', 'right', 4, 0.5)] },
      { measure: 2, beats: 0.5, notes: [n('C5', 'right', 3, 0.5)] },
      // Takt 3 (levá rozklad A2-E3-A3, pravá drží tečkovanou čtvrťovou A4 a pokračuje C4-E4-A4)
      { measure: 3, beats: 0.5, notes: [n('A4', 'right', 1, 1.5), n('A2', 'left', 5, 0.5)] },
      { measure: 3, beats: 0.5, notes: [n('E3', 'left', 2, 0.5)] },
      { measure: 3, beats: 0.5, notes: [n('A3', 'left', 1, 0.5)] },
      { measure: 3, beats: 0.5, notes: [n('C4', 'right', 1, 0.5)] },
      { measure: 3, beats: 0.5, notes: [n('E4', 'right', 2, 0.5)] },
      { measure: 3, beats: 0.5, notes: [n('A4', 'right', 3, 0.5)] },
      // Takt 4
      { measure: 4, beats: 0.5, notes: [n('B4', 'right', 4, 1.5), n('E2', 'left', 5, 0.5)] },
      { measure: 4, beats: 0.5, notes: [n('E3', 'left', 2, 0.5)] },
      { measure: 4, beats: 0.5, notes: [n('G#3', 'left', 1, 0.5)] },
      { measure: 4, beats: 0.5, notes: [n('E4', 'right', 1, 0.5)] },
      { measure: 4, beats: 0.5, notes: [n('G#4', 'right', 2, 0.5)] },
      { measure: 4, beats: 0.5, notes: [n('B4', 'right', 3, 0.5)] },
      // Takt 5
      { measure: 5, beats: 0.5, notes: [n('C5', 'right', 4, 2.5), n('A2', 'left', 5, 0.5)] },
      { measure: 5, beats: 0.5, notes: [n('E3', 'left', 2, 0.5)] },
      { measure: 5, beats: 1.5, notes: [n('A3', 'left', 1, 1.5)] },
    ],
  },
];
