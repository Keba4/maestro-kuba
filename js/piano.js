import { isBlackKey, midiToNoteInfo, P45_MIN_MIDI, P45_MAX_MIDI } from './music.js?v=8';

/**
 * Interactive Piano Keyboard Renderer with authentic Yamaha key proportions,
 * multi-touch input, hand-colored targets, finger badges, and Smart Auto-Follow
 * horizontal windowing (~4 octaves visible at once) so wide-range songs (e.g. C1–C7)
 * keep wide, readable, comfortable keys instead of squashing into thin strips.
 */

const IDEAL_VISIBLE_WHITE_KEYS = 28; // ~4 full octaves (~38-40px wide white keys on 10.4" tablet)

export class PianoKeyboard {
  constructor(containerEl, { onKeyPress, onKeyRelease }) {
    this.container = containerEl;
    this.viewport = containerEl.parentElement;
    this.onKeyPress = onKeyPress;
    this.onKeyRelease = onKeyRelease;

    this.minMidi = 48;
    this.maxMidi = 76;
    this.full88Mode = false;
    this.showLabels = true;

    this.whiteCount = 0;
    this.midiToWhitePos = new Map(); // midi -> fractional white-key coordinate [0..whiteCount]
    this.visibleWhiteKeys = IDEAL_VISIBLE_WHITE_KEYS;
    this.windowStartWhite = 0;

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
    this.midiToWhitePos.clear();

    const whiteMidis = [];
    for (let m = this.minMidi; m <= this.maxMidi; m++) {
      if (!isBlackKey(m)) {
        whiteMidis.push(m);
      }
    }

    const whiteCount = whiteMidis.length;
    this.whiteCount = whiteCount;
    const whiteIndexByMidi = new Map();

    // 1. Render White Keys
    whiteMidis.forEach((midi, index) => {
      whiteIndexByMidi.set(midi, index);
      this.midiToWhitePos.set(midi, index + 0.5);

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
      const centerWhiteUnits = prevWhiteIndex + offset;
      this.midiToWhitePos.set(m, centerWhiteUnits);

      const centerPct = (centerWhiteUnits / whiteCount) * 100;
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

    // 3. Apply initial comfortable zoom window (capped at ~4 octaves unless in 88-key overview)
    this.visibleWhiteKeys = this.full88Mode
      ? whiteCount
      : Math.min(whiteCount, IDEAL_VISIBLE_WHITE_KEYS);

    // Center initial view around Middle C (C4) if wider than viewport
    if (!this.full88Mode && whiteCount > this.visibleWhiteKeys) {
      const c4Pos = this.midiToWhitePos.get(60) ?? whiteCount / 2;
      this.windowStartWhite = this.clampWindowStart(
        c4Pos - this.visibleWhiteKeys / 2,
        this.visibleWhiteKeys
      );
    } else {
      this.windowStartWhite = 0;
    }

    this.applyViewportTransform();
  }

  clampWindowStart(candidate, visibleWhite) {
    const maxStart = Math.max(0, this.whiteCount - visibleWhite);
    return Math.max(0, Math.min(maxStart, candidate));
  }

  applyViewportTransform() {
    if (this.whiteCount <= 0) return;
    const widthPct = (this.whiteCount / Math.max(1, this.visibleWhiteKeys)) * 100;
    const shiftPct = (this.windowStartWhite / this.whiteCount) * 100;

    this.container.style.width = `${widthPct.toFixed(3)}%`;
    this.container.style.transform =
      shiftPct > 0.01 ? `translate3d(-${shiftPct.toFixed(3)}%, 0, 0)` : 'translate3d(0, 0, 0)';

    if (this.viewport) {
      const hasLeft = !this.full88Mode && this.windowStartWhite > 0.25;
      const hasRight =
        !this.full88Mode && this.windowStartWhite + this.visibleWhiteKeys < this.whiteCount - 0.25;
      this.viewport.classList.toggle('has-scroll-left', hasLeft);
      this.viewport.classList.toggle('has-scroll-right', hasRight);
    }
  }

  /**
   * Smoothly pans (and temporarily widens only if a single chord exceeds 4 octaves)
   * so all active target keys are always comfortably visible with wide natural key proportions.
   */
  autoFollowTargets(currentTargets = [], nextTargets = []) {
    if (this.full88Mode || this.whiteCount <= IDEAL_VISIBLE_WHITE_KEYS) {
      return;
    }
    if (currentTargets.length === 0) return;

    const currentPositions = currentTargets
      .map((t) => this.midiToWhitePos.get(t.midi))
      .filter((p) => typeof p === 'number');
    if (currentPositions.length === 0) return;

    const minPos = Math.min(...currentPositions);
    const maxPos = Math.max(...currentPositions);
    const neededSpan = maxPos - minPos + 5; // 2.5 white keys margin on each side

    const desiredVisible = Math.min(
      this.whiteCount,
      Math.max(IDEAL_VISIBLE_WHITE_KEYS, Math.ceil(neededSpan))
    );

    const margin = 2.5;
    const currentLeft = this.windowStartWhite + margin;
    const currentRight = this.windowStartWhite + this.visibleWhiteKeys - margin;
    const alreadyComfortable =
      desiredVisible === this.visibleWhiteKeys &&
      minPos >= currentLeft &&
      maxPos <= currentRight;

    if (alreadyComfortable) {
      return;
    }

    // Center on active chord, biased gently toward upcoming notes if they fit cleanly
    let focusMin = minPos;
    let focusMax = maxPos;
    for (const nt of nextTargets) {
      const p = this.midiToWhitePos.get(nt.midi);
      if (typeof p !== 'number') continue;
      const candMin = Math.min(focusMin, p);
      const candMax = Math.max(focusMax, p);
      if (candMax - candMin + 5 <= desiredVisible) {
        focusMin = candMin;
        focusMax = candMax;
      }
    }

    const focusCenter = (focusMin + focusMax) / 2;
    this.visibleWhiteKeys = desiredVisible;
    this.windowStartWhite = this.clampWindowStart(
      focusCenter - desiredVisible / 2,
      desiredVisible
    );
    this.applyViewportTransform();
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

    this.autoFollowTargets(currentTargets, nextTargets);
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
