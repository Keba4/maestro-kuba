/**
 * Music & MIDI pitch utilities for Maestro Kuba.
 * Supports full 88-key Yamaha P-45 range (A0 = MIDI 21 to C8 = MIDI 108).
 */

const PITCH_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const IS_BLACK_PC = [false, true, false, true, false, false, true, false, true, false, true, false];
const DIATONIC_IN_OCTAVE = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];

export const P45_MIN_MIDI = 21; // A0
export const P45_MAX_MIDI = 108; // C8

export function isBlackKey(midi) {
  return IS_BLACK_PC[((midi % 12) + 12) % 12];
}

export function midiToNoteInfo(midi) {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const pitchName = PITCH_NAMES[pc];
  const isSharp = IS_BLACK_PC[pc];
  const letter = pitchName[0];
  const stepFromC4 = (octave - 4) * 7 + DIATONIC_IN_OCTAVE[pc];

  return {
    midi,
    pc,
    octave,
    letter,
    pitchName,
    name: `${pitchName}${octave}`,
    isBlack: isSharp,
    isSharp,
    stepFromC4,
  };
}

export function noteNameToMidi(noteStr) {
  const match = /^([A-G])(#|♯|b|♭)?(-?\d)$/.exec(noteStr.trim());
  if (!match) {
    throw new Error(`Invalid note name: ${noteStr}`);
  }
  const [, letter, accidental, octStr] = match;
  const baseMap = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let pc = baseMap[letter];
  if (accidental === '#' || accidental === '♯') pc += 1;
  if (accidental === 'b' || accidental === '♭') pc -= 1;
  const octave = Number(octStr);
  return (octave + 1) * 12 + pc;
}

export function midiToFrequency(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Computes comfortable auto-zoomed keyboard bounds [minMidi, maxMidi]
 * padded to natural white keys (ideally C..C) so keys are large on a 10.4" tablet.
 */
export function computeKeyboardRange(midis) {
  let low = 48; // C3 default
  let high = 72; // C5 default

  if (midis.length > 0) {
    low = Math.min(...midis);
    high = Math.max(...midis);
  }

  // Pad at least 2 semitones and snap outward to C..C (or white keys within A0..C8)
  low = Math.max(P45_MIN_MIDI, low - 2);
  high = Math.min(P45_MAX_MIDI, high + 2);

  // Snap low down to nearest C (or A0 if below C1)
  while (low > P45_MIN_MIDI && low % 12 !== 0) {
    low -= 1;
  }

  // Ensure at least 2 octaves (25 semitones) so the keyboard always looks natural
  if (high - low < 24) {
    const extra = 24 - (high - low);
    low = Math.max(P45_MIN_MIDI, low - Math.floor(extra / 2));
    high = Math.min(P45_MAX_MIDI, high + Math.ceil(extra / 2));
    while (low > P45_MIN_MIDI && low % 12 !== 0) low -= 1;
  }

  // Snap high up to nearest C (or E/G if near C8)
  while (high < P45_MAX_MIDI && high % 12 !== 0 && high - low < 36) {
    high += 1;
  }
  while (high < P45_MAX_MIDI && isBlackKey(high)) {
    high += 1;
  }
  while (low > P45_MIN_MIDI && isBlackKey(low)) {
    low -= 1;
  }

  return { minMidi: low, maxMidi: high };
}
