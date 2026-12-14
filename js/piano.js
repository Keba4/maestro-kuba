import { isBlackKey, midiToNoteInfo, P45_MIN_MIDI, P45_MAX_MIDI } from './music.js?v=5';

/**
 * Interactive Piano Keyboard Renderer with realistic Yamaha key proportions,
 * pointer/multi-touch input, hand-colored targets, finger badges, and next-note hints.
 */
export class PianoKeyboard {
  constructor(containerEl, { onKeyPress, onKeyRelease }) {
    this.container = containerEl;
    this.onKeyPress = onKeyPress;
    this.onKeyRelease = onKeyRelease;

    this.minMidi = 48;
    this.maxMidi = 76;
    this.full88Mode = false;
    this.showLabels = true;

    this.keyElements = new Map();
    this.activePointers = new Map(); // pointerId -> midi
    this.highlightedMidis = new Set();

    this.bindPointerEvents();
  }

  setRange(minMidi, maxMidi, full88Mode = false) {
    this.full88Mode = full88Mode;
    this.minMidi = full88Mode ? P45_MIN_MIDI : minMidi;
    this.maxMidi = full88Mode ? P45_MAX_MIDI : maxMidi;
    this.render();
  }

  setShowLabels(show) {
    this.showLabels = show;
    this.container.classList.toggle('hide-key-labels', !show);
  }

  render() {
    this.container.innerHTML = '';
    this.container.classList.toggle('is-88-keys', this.full88Mode);
    this.container.classList.toggle('hide-key-labels', !this.showLabels);
    this.keyElements.clear();
    this.highlightedMidis.clear();

    const whiteMidis = [];
    for (let m = this.minMidi; m <= this.maxMidi; m++) {
      if (!isBlackKey(m)) {
        whiteMidis.push(m);
      }
    }

    const whiteCount = whiteMidis.length;
    const whiteIndexByMidi = new Map();

    // 1. Render White Keys
    whiteMidis.forEach((midi, index) => {
      whiteIndexByMidi.set(midi, index);
      const info = midiToNoteInfo(midi);
      const keyEl = document.createElement('div');
      keyEl.className = 'piano-key piano-key--white';
      if (midi === 60) {
        keyEl.classList.add('piano-key--middle-c');
      }
      keyEl.dataset.midi = String(midi);
      keyEl.id = `piano-key-${midi}`;

      const nextDot = document.createElement('span');
      nextDot.className = 'key-next-dot';

      const fingerEl = document.createElement('span');
      fingerEl.className = 'key-finger';

      const labelEl = document.createElement('span');
      labelEl.className = 'key-label';
      if (info.pc === 0) {
        labelEl.classList.add('key-label--octave-c');
        labelEl.textContent = info.name;
      } else {
        labelEl.textContent = info.letter;
      }

      keyEl.append(nextDot, fingerEl, labelEl);
      this.container.appendChild(keyEl);
      this.keyElements.set(midi, { root: keyEl, fingerEl, labelEl, nextDot });
    });

    // 2. Render Black Keys with authentic acoustic grouping offsets
    const blackWidthPct = (100 / whiteCount) * 0.62;
    const blackCenterOffsets = {
      1: 0.93,  // C#
      3: 1.07,  // D#
      6: 0.91,  // F#
      8: 1.0,   // G#
      10: 1.09, // A#
    };

    for (let m = this.minMidi; m <= this.maxMidi; m++) {
      if (!isBlackKey(m)) continue;
      const prevWhiteIndex = whiteIndexByMidi.get(m - 1);
      if (prevWhiteIndex === undefined) continue;

      const info = midiToNoteInfo(m);
      const offset = blackCenterOffsets[info.pc] ?? 1.0;
      const centerPct = ((prevWhiteIndex + offset) / whiteCount) * 100;
      const leftPct = centerPct - blackWidthPct / 2;

      const keyEl = document.createElement('div');
      keyEl.className = 'piano-key piano-key--black';
      keyEl.dataset.midi = String(m);
      keyEl.id = `piano-key-${m}`;
      keyEl.style.left = `${leftPct}%`;
      keyEl.style.width = `${blackWidthPct}%`;

      const nextDot = document.createElement('span');
      nextDot.className = 'key-next-dot';

      const fingerEl = document.createElement('span');
      fingerEl.className = 'key-finger';

      const labelEl = document.createElement('span');
      labelEl.className = 'key-label';
      labelEl.textContent = info.pitchName;

      keyEl.append(nextDot, fingerEl, labelEl);
      this.container.appendChild(keyEl);
      this.keyElements.set(m, { root: keyEl, fingerEl, labelEl, nextDot });
    }
  }

  /**
   * Updates target keys, next-step hints, and satisfied chord keys touching only affected keys (O(k)).
   */
  updateLessonHighlights({ currentTargets = [], nextTargets = [], satisfiedMidis = new Set() }) {
    for (const midi of this.highlightedMidis) {
      const entry = this.keyElements.get(midi);
      if (!entry) continue;
      entry.root.classList.remove(
        'is-target-rh',
        'is-target-lh',
        'is-satisfied',
        'is-next-rh',
        'is-next-lh'
      );
      entry.fingerEl.textContent = '';
    }
    this.highlightedMidis.clear();

    const currentMidiSet = new Set(currentTargets.map((n) => n.midi));
    for (const nextNote of nextTargets) {
      if (currentMidiSet.has(nextNote.midi)) continue;
      const entry = this.keyElements.get(nextNote.midi);
      if (!entry) continue;
      entry.root.classList.add(nextNote.hand === 'left' ? 'is-next-lh' : 'is-next-rh');
      this.highlightedMidis.add(nextNote.midi);
    }

    for (const target of currentTargets) {
      const entry = this.keyElements.get(target.midi);
      if (!entry) continue;
      if (satisfiedMidis.has(target.midi)) {
        entry.root.classList.add('is-satisfied');
        entry.fingerEl.textContent = '✓';
      } else {
        entry.root.classList.add(target.hand === 'left' ? 'is-target-lh' : 'is-target-rh');
        entry.fingerEl.textContent = target.finger ? String(target.finger) : '';
      }
      this.highlightedMidis.add(target.midi);
    }
  }

  setKeyPressed(midi, pressed) {
    const entry = this.keyElements.get(midi);
    if (!entry) return;
    entry.root.classList.toggle('is-pressed', pressed);
    if (!pressed) {
      entry.root.classList.remove('is-wrong');
    }
  }

  flashWrongKey(midi) {
    const entry = this.keyElements.get(midi);
    if (!entry) return;
    entry.root.classList.add('is-wrong');
    clearTimeout(entry.wrongTimer);
    entry.wrongTimer = setTimeout(() => {
      entry.root.classList.remove('is-wrong');
    }, 460);
  }

  bindPointerEvents() {
    const resolveMidiFromPoint = (clientX, clientY) => {
      const el = document.elementFromPoint(clientX, clientY);
      const keyEl = el?.closest?.('.piano-key');
      return keyEl ? Number(keyEl.dataset.midi) : null;
    };

    this.container.addEventListener('pointerdown', (e) => {
      const keyEl = e.target.closest('.piano-key');
      if (!keyEl) return;
      e.preventDefault();
      this.container.setPointerCapture?.(e.pointerId);
      const midi = Number(keyEl.dataset.midi);
      this.activePointers.set(e.pointerId, midi);
      this.onKeyPress?.(midi, 96, 'screen');
    });

    this.container.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const prevMidi = this.activePointers.get(e.pointerId);
      const newMidi = resolveMidiFromPoint(e.clientX, e.clientY);
      if (newMidi !== null && newMidi !== prevMidi) {
        this.onKeyRelease?.(prevMidi, 'screen');
        this.activePointers.set(e.pointerId, newMidi);
        this.onKeyPress?.(newMidi, 92, 'screen');
      }
    });

    const endPointer = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const midi = this.activePointers.get(e.pointerId);
      this.activePointers.delete(e.pointerId);
      this.onKeyRelease?.(midi, 'screen');
    };

    this.container.addEventListener('pointerup', endPointer);
    this.container.addEventListener('pointercancel', endPointer);
  }
}
