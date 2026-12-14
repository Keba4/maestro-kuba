import { midiToNoteInfo } from './music.js?v=6';

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_HEIGHT = 280;
const HALF_SPACE = 6.3;
const TREBLE_C4_Y = 132;
const BASS_C4_Y = 154;
const PLAYHEAD_X = 172;

const COLOR_RH = 'hsl(193, 84%, 37%)';
const COLOR_LH = 'hsl(25, 86%, 46%)';
const PAPER_BG = 'hsl(39, 32%, 95%)';

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Classifies quarter-note beat duration into classical music engraving symbols:
 * whole (celá = 4), half (půlová = 2), quarter (čtvrťová = 1), eighth (osmina = 0.5), sixteenth (0.25), plus dots.
 */
export function classifyDuration(beats = 1) {
  if (beats >= 3.5) {
    return { type: 'whole', hollow: true, hasStem: false, beams: 0, dotted: beats >= 5.2 };
  }
  if (beats >= 2.75) {
    return { type: 'half', hollow: true, hasStem: true, beams: 0, dotted: true };
  }
  if (beats >= 1.75) {
    return { type: 'half', hollow: true, hasStem: true, beams: 0, dotted: false };
  }
  if (beats >= 1.35) {
    return { type: 'quarter', hollow: false, hasStem: true, beams: 0, dotted: true };
  }
  if (beats >= 0.85) {
    return { type: 'quarter', hollow: false, hasStem: true, beams: 0, dotted: false };
  }
  if (beats >= 0.68) {
    return { type: 'eighth', hollow: false, hasStem: true, beams: 1, dotted: true };
  }
  if (beats >= 0.35) {
    return { type: 'eighth', hollow: false, hasStem: true, beams: 1, dotted: false };
  }
  return { type: 'sixteenth', hollow: false, hasStem: true, beams: 2, dotted: false };
}

function beatToHorizontalSpacing(beats = 1) {
  const b = Math.max(0.25, Math.min(4.5, beats));
  return Math.round(34 + Math.pow(b, 0.82) * 48);
}

function shiftToLabel(shift) {
  if (shift === 1) return '8va';
  if (shift === 2) return '15ma';
  if (shift === -1) return '8vb';
  if (shift === -2) return '15mb';
  return '';
}

/**
 * High-Performance Virtualized Classical Grand Staff Renderer (Treble + Bass).
 * - Automatic 8va / 15ma (E6..C8) and 8vb / 15mb (B1..A0) octave-shift brackets
 *   keep all 88 Yamaha P-45 keys cleanly inside the viewport at full readable note size.
 * - Sliding-window virtualization mounts only ~25–40 visible steps for 60 FPS playback.
 */
export class StaffRenderer {
  constructor(svgElement, { onSelectStep }) {
    this.svg = svgElement;
    this.onSelectStep = onSelectStep;

    this.scrollLayer = null;
    this.loopOverlayGroup = null;
    this.barsLayer = null;
    this.stepsLayer = null;
    this.beamsLayer = null;
    this.octaveLayer = null;

    this.steps = [];
    this.stepPositions = [];
    this.measureBars = [];
    this.allBeamSpecs = [];
    this.octaveSpans = [];
    this.rhShiftByStep = new Map(); // stepIndex -> -2|-1|0|1|2
    this.lhShiftByStep = new Map();
    this.rhBeamedMap = new Map();
    this.lhBeamedMap = new Map();
    this.handFilter = 'both';
    this.timeSignature = [4, 4];
    this.showNoteHints = true;

    this.mountedSteps = new Map();
    this.mountedBars = new Map();
    this.mountedBeams = new Map();
    this.mountedOctaves = new Map();

    this.currentStepIndex = 0;
    this.lastOpacityStepIndex = -1;
    this.currentScrollX = 0;
    this.panOffsetPx = 0;
    this.viewBoxWidth = 1100;
    this.continuousPlaybackMode = false;

    this.loopState = {
      enabled: false,
      startStep: 0,
      endStep: 0,
      picking: null,
      tempA: null,
    };

    this.bindPanEvents();
  }

  setShowNoteHints(show) {
    this.showNoteHints = show;
    this.svg.classList.toggle('hide-note-hints', !show);
  }

  setContinuousPlaybackMode(active) {
    this.continuousPlaybackMode = active;
    if (this.scrollLayer) {
      this.scrollLayer.style.transition = active ? 'none' : '';
    }
  }

  resolveNoteVisualInfo(noteOrMidi) {
    if (typeof noteOrMidi === 'number') {
      const base = midiToNoteInfo(noteOrMidi);
      return {
        ...base,
        accidental: base.isSharp ? '♯' : null,
      };
    }
    const base = midiToNoteInfo(noteOrMidi.midi);
    const stepFromC4 =
      typeof noteOrMidi.stepFromC4 === 'number' ? noteOrMidi.stepFromC4 : base.stepFromC4;
    const accidental =
      noteOrMidi.accidental !== undefined ? noteOrMidi.accidental : base.isSharp ? '♯' : null;
    const pitchName = noteOrMidi.pitchLabel || base.pitchName;
    return {
      ...base,
      stepFromC4,
      accidental,
      pitchName,
    };
  }

  getOctaveShiftForStep(stepIndex, hand) {
    const map = hand === 'left' ? this.lhShiftByStep : this.rhShiftByStep;
    return map.get(stepIndex) || 0;
  }

  /**
   * Returns displayed diatonic step after applying 8va (-7), 15ma (-14), 8vb (+7), or 15mb (+14).
   */
  displayedStepFromC4(rawStepFromC4, octaveShift = 0) {
    return rawStepFromC4 - octaveShift * 7;
  }

  noteYFromDisplayedStep(displayStep, hand) {
    const refY = hand === 'left' ? BASS_C4_Y : TREBLE_C4_Y;
    return refY - displayStep * HALF_SPACE;
  }

  noteY(noteOrMidi, hand, octaveShift = 0) {
    const { stepFromC4 } = this.resolveNoteVisualInfo(noteOrMidi);
    return this.noteYFromDisplayedStep(this.displayedStepFromC4(stepFromC4, octaveShift), hand);
  }

  getLedgerSteps(displayStep, hand) {
    const ledgers = [];
    if (hand === 'right') {
      if (displayStep <= 0) {
        for (let s = 0; s >= displayStep; s -= 2) ledgers.push(s);
      } else if (displayStep >= 12) {
        for (let s = 12; s <= displayStep; s += 2) ledgers.push(s);
      }
    } else {
      if (displayStep >= 0) {
        for (let s = 0; s <= displayStep; s += 2) ledgers.push(s);
      } else if (displayStep <= -12) {
        for (let s = -12; s >= displayStep; s -= 2) ledgers.push(s);
      }
    }
    return ledgers;
  }

  /**
   * Detects extreme high notes (E6..C8 -> 8va / 15ma) and extreme low notes (B1..A0 -> 8vb / 15mb)
   * per hand and groups consecutive shifted notes into continuous engraved octave brackets.
   */
  computeOctaveShiftsAndSpans(steps, hand) {
    const shiftMap = new Map();
    const spans = [];

    // 1. Determine required octave shift per step for this hand
    for (let idx = 0; idx < steps.length; idx++) {
      const handNotes = steps[idx].notes.filter((n) => n.hand === hand);
      if (handNotes.length === 0) continue;

      const diatonicSteps = handNotes.map((n) => this.resolveNoteVisualInfo(n).stepFromC4);
      const maxStep = Math.max(...diatonicSteps);
      const minStep = Math.min(...diatonicSteps);

      let shift = 0;
      if (hand === 'right') {
        if (maxStep >= 23) shift = 2; // E7..C8 -> 15ma
        else if (maxStep >= 16) shift = 1; // E6..D7 -> 8va
        else if (minStep <= -12) shift = -1; // Rare very low RH -> 8vb
      } else {
        if (minStep <= -22) shift = -2; // B0..A0 -> 15mb
        else if (minStep <= -15) shift = -1; // B1..C1 -> 8vb
        else if (maxStep >= 12) shift = 1; // Rare very high LH -> 8va
      }

      if (shift !== 0) {
        shiftMap.set(idx, shift);
      }
    }

    // 2. Group consecutive shifted notes of this hand into continuous spans
    //    (bridging over steps where only the other hand plays so a melody's 8va stays unbroken)
    let activeSpan = null;
    for (let idx = 0; idx < steps.length; idx++) {
      const handNotes = steps[idx].notes.filter((n) => n.hand === hand);
      if (handNotes.length === 0) {
        // Other hand only — keep activeSpan open across brief gaps within the same or adjacent measure
        continue;
      }

      const shift = shiftMap.get(idx) || 0;
      if (shift !== 0) {
        if (
          activeSpan &&
          activeSpan.shift === shift &&
          steps[idx].measure - steps[activeSpan.endStep].measure <= 1
        ) {
          activeSpan.endStep = idx;
        } else {
          if (activeSpan) spans.push(activeSpan);
          activeSpan = {
            hand,
            shift,
            label: shiftToLabel(shift),
            startStep: idx,
            endStep: idx,
          };
        }
      } else if (activeSpan) {
        spans.push(activeSpan);
        activeSpan = null;
      }
    }
    if (activeSpan) spans.push(activeSpan);

    // Precompute world X coordinates for sliding-window virtualization
    for (const span of spans) {
      const startX = this.stepPositions[span.startStep] ?? PLAYHEAD_X;
      const endX = this.stepPositions[span.endStep] ?? startX;
      span.x1 = startX - 18;
      span.x2 = endX + 18;
    }

    return { shiftMap, spans };
  }

  computeStepPositions(steps) {
    const positions = new Array(steps.length);
    let x = PLAYHEAD_X;
    for (let i = 0; i < steps.length; i++) {
      if (i > 0 && steps[i].measure !== steps[i - 1].measure) {
        x += 22;
      }
      positions[i] = x;
      x += beatToHorizontalSpacing(steps[i].beats || 1);
    }
    return positions;
  }

  computeMeasureBars(steps, positions) {
    const bars = [];
    let prevMeasure = null;

    for (let idx = 0; idx < steps.length; idx++) {
      const m = steps[idx].measure;
      if (m !== prevMeasure) {
        const x = positions[idx];
        const prevX = idx > 0 ? positions[idx - 1] : x - 70;
        if (prevMeasure !== null) {
          bars.push({
            type: 'bar',
            x: Math.round((prevX + x) / 2 + 4),
            measure: m,
          });
        } else {
          bars.push({
            type: 'first-label',
            x: x - 16,
            measure: m,
          });
        }
        prevMeasure = m;
      }
    }

    if (steps.length > 0) {
      const lastIdx = steps.length - 1;
      const endBarX =
        positions[lastIdx] + beatToHorizontalSpacing(steps[lastIdx].beats || 1) * 0.72;
      bars.push({ type: 'end', x: endBarX });
    }

    return bars;
  }

  computeBeamGroups(steps, hand) {
    const beamedStepMap = new Map();
    const groups = [];
    const maxPerGroup = this.timeSignature[1] === 8 || this.timeSignature[0] === 3 ? 6 : 4;

    let currentRun = [];

    const flushRun = () => {
      if (currentRun.length >= 2) {
        const group = { hand, items: [...currentRun] };
        groups.push(group);
        for (const item of group.items) {
          beamedStepMap.set(item.stepIndex, group);
        }
      }
      currentRun = [];
    };

    for (let idx = 0; idx < steps.length; idx++) {
      const step = steps[idx];
      const handNotes = step.notes.filter((n) => n.hand === hand);

      if (handNotes.length === 0) {
        flushRun();
        continue;
      }

      const dur = classifyDuration(handNotes[0].beats ?? step.beats ?? 1);
      const prevItem = currentRun.length > 0 ? currentRun[currentRun.length - 1] : null;
      const prevMeasure = prevItem ? steps[prevItem.stepIndex].measure : null;
      const shift = this.getOctaveShiftForStep(idx, hand);
      const prevShift = prevItem ? prevItem.octaveShift : shift;

      if (
        dur.beams >= 1 &&
        (prevMeasure === null || step.measure === prevMeasure) &&
        shift === prevShift
      ) {
        currentRun.push({ stepIndex: idx, notes: handNotes, dur, octaveShift: shift });
        if (currentRun.length === maxPerGroup) {
          flushRun();
        }
      } else {
        flushRun();
      }
    }
    flushRun();

    const middleStep = hand === 'left' ? -6 : 6;
    const RX = 7.4;
    const STEM_LEN = 34;

    for (const group of groups) {
      const allDisplayedSteps = group.items.flatMap((it) =>
        it.notes.map((n) =>
          this.displayedStepFromC4(this.resolveNoteVisualInfo(n).stepFromC4, it.octaveShift)
        )
      );
      const avgStep =
        allDisplayedSteps.reduce((acc, s) => acc + s, 0) / allDisplayedSteps.length;
      const allYs = group.items.flatMap((it) =>
        it.notes.map((n) => this.noteY(n, hand, it.octaveShift))
      );
      const groupMinY = Math.min(...allYs);
      const groupMaxY = Math.max(...allYs);

      let stemDir = avgStep >= middleStep ? -1 : 1;
      if (stemDir === -1 && groupMaxY + STEM_LEN > VIEW_HEIGHT - 26) stemDir = 1;
      if (stemDir === 1 && groupMinY - STEM_LEN < 30) stemDir = -1;
      group.stemDir = stemDir;

      for (const item of group.items) {
        const ys = item.notes.map((n) => this.noteY(n, hand, item.octaveShift));
        item.topY = Math.min(...ys);
        item.bottomY = Math.max(...ys);
        const cx = this.stepPositions[item.stepIndex];
        item.stemX = stemDir === 1 ? cx + RX - 1.0 : cx - RX + 1.0;
        item.anchorY = stemDir === 1 ? item.bottomY - 1.2 : item.topY + 1.2;
        item.rawTipY = stemDir === 1 ? item.topY - STEM_LEN : item.bottomY + STEM_LEN;
      }

      const first = group.items[0];
      const last = group.items[group.items.length - 1];
      const clampedDelta = Math.max(-13, Math.min(13, last.rawTipY - first.rawTipY));
      let y0 = first.rawTipY;
      let yEnd = first.rawTipY + clampedDelta;
      const spanX = Math.max(1, last.stemX - first.stemX);

      let shiftY = 0;
      for (const item of group.items) {
        const t = (item.stemX - first.stemX) / spanX;
        const beamY = y0 + t * (yEnd - y0);
        if (stemDir === 1) {
          const clearance = item.topY - beamY;
          if (clearance < 24) shiftY = Math.min(shiftY, -(24 - clearance));
        } else {
          const clearance = beamY - item.bottomY;
          if (clearance < 24) shiftY = Math.max(shiftY, 24 - clearance);
        }
      }
      y0 += shiftY;
      yEnd += shiftY;

      group.y0 = y0;
      group.yEnd = yEnd;
      group.firstX = first.stemX;
      group.lastX = last.stemX;

      for (const item of group.items) {
        const t = (item.stemX - first.stemX) / spanX;
        item.beamTipY = y0 + t * (yEnd - y0);
      }
    }

    return { groups, beamedStepMap };
  }

  renderNotehead(cx, cy, dur, color) {
    const g = svgEl('g');
    if (dur.type === 'whole') {
      g.appendChild(svgEl('ellipse', { cx, cy, rx: 8.4, ry: 5.4, fill: color }));
      g.appendChild(
        svgEl('ellipse', {
          cx,
          cy,
          rx: 4.5,
          ry: 3.2,
          fill: PAPER_BG,
          transform: `rotate(-22 ${cx} ${cy})`,
        })
      );
    } else if (dur.hollow) {
      g.appendChild(
        svgEl('ellipse', {
          cx,
          cy,
          rx: 7.7,
          ry: 5.3,
          fill: color,
          transform: `rotate(-18 ${cx} ${cy})`,
        })
      );
      g.appendChild(
        svgEl('ellipse', {
          cx,
          cy,
          rx: 5.0,
          ry: 2.5,
          fill: PAPER_BG,
          transform: `rotate(-18 ${cx} ${cy})`,
        })
      );
    } else {
      g.appendChild(
        svgEl('ellipse', {
          cx,
          cy,
          rx: 7.4,
          ry: 5.2,
          fill: color,
          transform: `rotate(-18 ${cx} ${cy})`,
        })
      );
    }
    return g;
  }

  renderFlag(stemX, tipY, stemDir, beams, color) {
    const g = svgEl('g');
    const drawSingleFlag = (yOffset) => {
      const y = tipY + yOffset;
      const d =
        stemDir === 1
          ? `M ${stemX} ${y} C ${stemX + 3} ${y + 6.5}, ${stemX + 12.5} ${y + 11}, ${stemX + 9} ${y + 22} C ${stemX + 10} ${y + 14}, ${stemX + 3.5} ${y + 9.5}, ${stemX} ${y + 5.5} Z`
          : `M ${stemX} ${y} C ${stemX + 3} ${y - 6.5}, ${stemX + 12.5} ${y - 11}, ${stemX + 9} ${y - 22} C ${stemX + 10} ${y - 14}, ${stemX + 3.5} ${y - 9.5}, ${stemX} ${y - 5.5} Z`;
      g.appendChild(svgEl('path', { d, fill: color }));
    };

    drawSingleFlag(0);
    if (beams >= 2) {
      drawSingleFlag(stemDir === 1 ? 7.5 : -7.5);
    }
    return g;
  }

  renderHandChord({ stepIndex, cx, handNotes, stepBeats, hand, beamedStepMap }) {
    const color = hand === 'left' ? COLOR_LH : COLOR_RH;
    const isMutedHand = this.handFilter !== 'both' && hand !== this.handFilter;
    const octaveShift = this.getOctaveShiftForStep(stepIndex, hand);

    const g = svgEl('g', {
      class: 'staff-note-group',
      opacity: isMutedHand ? '0.24' : '1',
    });

    const sorted = [...handNotes].sort((a, b) => a.midi - b.midi);
    const noteBeats = sorted[0].beats ?? stepBeats ?? 1;
    const dur = classifyDuration(noteBeats);
    const middleStep = hand === 'left' ? -6 : 6;
    const infos = sorted.map((n) => this.resolveNoteVisualInfo(n));
    const displaySteps = infos.map((inf) =>
      this.displayedStepFromC4(inf.stepFromC4, octaveShift)
    );
    const ys = displaySteps.map((ds) => this.noteYFromDisplayedStep(ds, hand));
    const topY = Math.min(...ys);
    const bottomY = Math.max(...ys);

    const beamGroup = beamedStepMap.get(stepIndex);
    const avgStep = displaySteps.reduce((acc, s) => acc + s, 0) / displaySteps.length;
    let stemDir = beamGroup ? beamGroup.stemDir : avgStep >= middleStep ? -1 : 1;
    if (!beamGroup) {
      if (stemDir === -1 && bottomY + 34 > VIEW_HEIGHT - 26) stemDir = 1;
      if (stemDir === 1 && topY - 34 < 30) stemDir = -1;
    }

    // 1. Subtle Sustain Bar only when a note holds across subsequent steps of the other hand
    if (noteBeats > (stepBeats || 1) + 0.1) {
      const startOffset = dur.dotted ? 19 : 11;
      const sustainPx = Math.max(20, beatToHorizontalSpacing(noteBeats) - startOffset - 12);
      for (const cy of ys) {
        g.appendChild(
          svgEl('rect', {
            x: cx + startOffset,
            y: cy - 2.0,
            width: sustainPx,
            height: 4.0,
            rx: 2.0,
            fill: color,
            opacity: '0.18',
          })
        );
      }
    }

    // 2. Ledger Lines (using shifted displayStep!)
    const refY = hand === 'left' ? BASS_C4_Y : TREBLE_C4_Y;
    const drawnLedgers = new Set();
    for (const dStep of displaySteps) {
      for (const lStep of this.getLedgerSteps(dStep, hand)) {
        if (drawnLedgers.has(lStep)) continue;
        drawnLedgers.add(lStep);
        const ly = refY - lStep * HALF_SPACE;
        g.appendChild(
          svgEl('line', {
            x1: cx - 13.5,
            y1: ly,
            x2: cx + 13.5,
            y2: ly,
            stroke: 'rgba(28, 36, 48, 0.48)',
            'stroke-width': 1.45,
          })
        );
      }
    }

    // 3. Accidentals (♯ / ♭), Noteheads, and Augmentation Dots
    sorted.forEach((note, i) => {
      const info = infos[i];
      const dStep = displaySteps[i];
      const cy = ys[i];

      if (info.accidental) {
        const isFlat = info.accidental.includes('♭');
        const accEl = svgEl('text', {
          x: cx - 14.5,
          y: isFlat ? cy + 4.2 : cy + 5,
          fill: color,
          'text-anchor': 'middle',
          'font-size': isFlat ? '15.5' : '14.5',
          'font-weight': '700',
          'font-family': 'Plus Jakarta Sans, serif',
        });
        accEl.textContent = info.accidental;
        g.appendChild(accEl);
      }

      g.appendChild(this.renderNotehead(cx, cy, dur, color));

      if (dur.dotted) {
        const dotY = dStep % 2 === 0 ? cy - 3.2 : cy;
        g.appendChild(svgEl('circle', { cx: cx + 13, cy: dotY, r: 2.2, fill: color }));
      }
    });

    // 4. Stem & Isolated Flag
    if (dur.hasStem) {
      const RX = 7.4;
      const STEM_LEN = 34;
      const stemX = stemDir === 1 ? cx + RX - 1.0 : cx - RX + 1.0;
      const startY = stemDir === 1 ? bottomY - 1.2 : topY + 1.2;
      let tipY = stemDir === 1 ? topY - STEM_LEN : bottomY + STEM_LEN;

      if (beamGroup) {
        const member = beamGroup.items.find((it) => it.stepIndex === stepIndex);
        if (member) tipY = member.beamTipY;
      }

      g.appendChild(
        svgEl('line', {
          x1: stemX,
          y1: startY,
          x2: stemX,
          y2: tipY,
          stroke: color,
          'stroke-width': 1.8,
          'stroke-linecap': 'round',
        })
      );

      if (!beamGroup && dur.beams >= 1) {
        g.appendChild(this.renderFlag(stemX, tipY, stemDir, dur.beams, color));
      }
    }

    // 5. Crisp Helper Label — automatically includes true octave number (e.g. C7, G1) when shifted by 8va/8vb!
    const formatNoteHint = (note, info) => {
      const pitchText = octaveShift !== 0 ? `${info.pitchName}${info.octave}` : info.pitchName;
      return note.finger ? `${pitchText}·${note.finger}` : pitchText;
    };

    const hintGroup = svgEl('g', { class: 'staff-note-hint' });
    const placeAbove = !dur.hasStem ? hand === 'right' : stemDir === -1;
    const minHintY = octaveShift > 0 ? 33 : 20;
    const maxHintY = octaveShift < 0 ? VIEW_HEIGHT - 22 : VIEW_HEIGHT - 6;

    const wouldClipVertically =
      sorted.length >= 2 &&
      (placeAbove
        ? topY - 10 - (sorted.length - 1) * 11 < minHintY
        : bottomY + 16 + (sorted.length - 1) * 11 > maxHintY);

    if (wouldClipVertically) {
      const joined = sorted.map((note, i) => formatNoteHint(note, infos[i])).join(' ');
      const hy = placeAbove
        ? Math.max(minHintY, topY - 10)
        : Math.min(maxHintY, bottomY + 15);
      const hintText = svgEl('text', {
        x: cx,
        y: hy,
        fill: color,
        'text-anchor': 'middle',
        'font-size': '9.1',
        'font-weight': '800',
        'font-family': 'JetBrains Mono, monospace',
      });
      hintText.textContent = joined;
      hintGroup.appendChild(hintText);
    } else {
      sorted.forEach((note, i) => {
        const stackOffset = placeAbove ? -(sorted.length - 1 - i) * 11 : i * 11;
        const hy = placeAbove
          ? Math.max(minHintY, topY - 10 + stackOffset)
          : Math.min(maxHintY, bottomY + 16 + stackOffset);

        const hintText = svgEl('text', {
          x: cx,
          y: hy,
          fill: color,
          'text-anchor': 'middle',
          'font-size': '9.5',
          'font-weight': '800',
          'font-family': 'JetBrains Mono, monospace',
        });
        hintText.textContent = formatNoteHint(note, infos[i]);
        hintGroup.appendChild(hintText);
      });
    }
    g.appendChild(hintGroup);

    return g;
  }

  createOctaveSpanElement(span) {
    const g = svgEl('g', { class: 'staff-octave-bracket' });
    const color = span.hand === 'left' ? COLOR_LH : COLOR_RH;
    const isMuted = this.handFilter !== 'both' && span.hand !== this.handFilter;
    if (isMuted) {
      g.setAttribute('opacity', '0.25');
    }

    const isUpper = span.shift > 0;
    const railY = isUpper ? 21 : VIEW_HEIGHT - 12;
    const badgeW = span.label.length >= 4 ? 33 : 27;
    const badgeH = 14;
    const badgeX = span.x1;
    const badgeY = railY - badgeH / 2;

    // Crisp engraved 8va / 15ma / 8vb / 15mb pill badge
    g.appendChild(
      svgEl('rect', {
        x: badgeX,
        y: badgeY,
        width: badgeW,
        height: badgeH,
        rx: 4,
        fill: color,
      })
    );
    const labelTxt = svgEl('text', {
      x: badgeX + badgeW / 2,
      y: railY + 3.6,
      fill: '#ffffff',
      'text-anchor': 'middle',
      'font-size': '9.5',
      'font-style': 'italic',
      'font-weight': '800',
      'font-family': 'Plus Jakarta Sans, sans-serif',
    });
    labelTxt.textContent = span.label;
    g.appendChild(labelTxt);

    // Dashed continuation bracket + end hook (┐ for 8va, ┘ for 8vb)
    const lineStartX = badgeX + badgeW + 4;
    const lineEndX = Math.max(lineStartX + 12, span.x2);

    g.appendChild(
      svgEl('line', {
        x1: lineStartX,
        y1: railY,
        x2: lineEndX,
        y2: railY,
        stroke: color,
        'stroke-width': 1.6,
        'stroke-dasharray': '4 3',
      })
    );

    const hookEndY = isUpper ? railY + 7 : railY - 7;
    g.appendChild(
      svgEl('line', {
        x1: lineEndX,
        y1: railY,
        x2: lineEndX,
        y2: hookEndY,
        stroke: color,
        'stroke-width': 1.7,
        'stroke-linecap': 'round',
      })
    );

    return g;
  }

  createStepElement(idx) {
    const step = this.steps[idx];
    const x = this.stepPositions[idx];
    const prevX = idx > 0 ? this.stepPositions[idx - 1] : x - 70;
    const nextX = idx < this.steps.length - 1 ? this.stepPositions[idx + 1] : x + 70;

    const stepG = svgEl('g', {
      class: 'staff-step-hitarea',
      'data-step-index': idx,
    });

    const hitLeft = Math.max(x - 42, (prevX + x) / 2);
    const hitRight = Math.min(x + 48, (x + nextX) / 2);
    stepG.appendChild(
      svgEl('rect', {
        x: hitLeft,
        y: 26,
        width: Math.max(36, hitRight - hitLeft),
        height: VIEW_HEIGHT - 42,
        fill: 'transparent',
      })
    );

    const rhNotes = step.notes.filter((n) => n.hand === 'right');
    const lhNotes = step.notes.filter((n) => n.hand === 'left');

    if (rhNotes.length > 0) {
      stepG.appendChild(
        this.renderHandChord({
          stepIndex: idx,
          cx: x,
          handNotes: rhNotes,
          stepBeats: step.beats || 1,
          hand: 'right',
          beamedStepMap: this.rhBeamedMap,
        })
      );
    }

    if (lhNotes.length > 0) {
      stepG.appendChild(
        this.renderHandChord({
          stepIndex: idx,
          cx: x,
          handNotes: lhNotes,
          stepBeats: step.beats || 1,
          hand: 'left',
          beamedStepMap: this.lhBeamedMap,
        })
      );
    }

    stepG.addEventListener('click', () => {
      if (this.suppressNextClick) return;
      this.onSelectStep?.(idx);
    });

    this.applyOpacityToStepElement(stepG, idx);
    return stepG;
  }

  createBarElement(bar) {
    const g = svgEl('g');
    const topLineY = TREBLE_C4_Y - 10 * HALF_SPACE;
    const botLineY = BASS_C4_Y + 10 * HALF_SPACE;

    if (bar.type === 'bar') {
      g.appendChild(
        svgEl('line', {
          x1: bar.x,
          y1: topLineY,
          x2: bar.x,
          y2: botLineY,
          stroke: 'rgba(28, 36, 48, 0.28)',
          'stroke-width': 1.4,
        })
      );
      const mLabel = svgEl('text', {
        x: bar.x + 12,
        y: 11,
        fill: 'rgba(42, 52, 68, 0.62)',
        'font-size': '10.2',
        'font-weight': '700',
        'font-family': 'Plus Jakarta Sans, sans-serif',
      });
      mLabel.textContent = `Takt ${bar.measure}`;
      g.appendChild(mLabel);
    } else if (bar.type === 'first-label') {
      const mLabel = svgEl('text', {
        x: bar.x,
        y: 11,
        fill: 'rgba(42, 52, 68, 0.62)',
        'font-size': '10.2',
        'font-weight': '700',
        'font-family': 'Plus Jakarta Sans, sans-serif',
      });
      mLabel.textContent = `Takt ${bar.measure}`;
      g.appendChild(mLabel);
    } else if (bar.type === 'end') {
      g.append(
        svgEl('line', {
          x1: bar.x,
          y1: topLineY,
          x2: bar.x,
          y2: botLineY,
          stroke: 'rgba(28, 36, 48, 0.45)',
          'stroke-width': 1.4,
        }),
        svgEl('line', {
          x1: bar.x + 5,
          y1: topLineY,
          x2: bar.x + 5,
          y2: botLineY,
          stroke: 'rgba(28, 36, 48, 0.7)',
          'stroke-width': 3.4,
        })
      );
    }
    return g;
  }

  createBeamElement(group) {
    const g = svgEl('g');
    const color = group.hand === 'left' ? COLOR_LH : COLOR_RH;
    const isMuted = this.handFilter !== 'both' && group.hand !== this.handFilter;
    if (isMuted) {
      g.setAttribute('opacity', '0.24');
    }

    const x1 = group.firstX - 0.9;
    const x2 = group.lastX + 0.9;
    const y1 = group.y0;
    const y2 = group.yEnd;
    const inward = group.stemDir === 1 ? 4.3 : -4.3;

    g.appendChild(
      svgEl('polygon', {
        points: `${x1},${y1} ${x2},${y2} ${x2},${y2 + inward} ${x1},${y1 + inward}`,
        fill: color,
      })
    );

    if (group.items.every((it) => it.dur.beams >= 2)) {
      const offset2 = group.stemDir === 1 ? 7.0 : -7.0;
      const inward2 = group.stemDir === 1 ? 3.7 : -3.7;
      g.appendChild(
        svgEl('polygon', {
          points: `${x1},${y1 + offset2} ${x2},${y2 + offset2} ${x2},${y2 + offset2 + inward2} ${x1},${y1 + offset2 + inward2}`,
          fill: color,
        })
      );
    }
    return g;
  }

  renderSong(steps, handFilter = 'both', loopState = null, timeSignature = [4, 4]) {
    this.steps = steps;
    this.handFilter = handFilter;
    this.timeSignature = timeSignature || [4, 4];
    if (loopState) {
      this.loopState = { ...this.loopState, ...loopState };
    }

    this.mountedSteps.clear();
    this.mountedBars.clear();
    this.mountedBeams.clear();
    this.mountedOctaves.clear();
    this.lastOpacityStepIndex = -1;
    this.svg.innerHTML = '';
    this.svg.classList.toggle('hide-note-hints', !this.showNoteHints);

    const rect = this.svg.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 5.2;
    const width = Math.max(760, Math.round(aspect * VIEW_HEIGHT));
    this.viewBoxWidth = width;
    this.svg.setAttribute('viewBox', `0 0 ${width} ${VIEW_HEIGHT}`);

    // Precompute layout arrays + automatic 8va / 8vb shifts & spans + beams
    this.stepPositions = this.computeStepPositions(steps);
    this.measureBars = this.computeMeasureBars(steps, this.stepPositions);

    const rhOct = this.computeOctaveShiftsAndSpans(steps, 'right');
    const lhOct = this.computeOctaveShiftsAndSpans(steps, 'left');
    this.rhShiftByStep = rhOct.shiftMap;
    this.lhShiftByStep = lhOct.shiftMap;
    this.octaveSpans = [...rhOct.spans, ...lhOct.spans];

    const rhBeams = this.computeBeamGroups(steps, 'right');
    const lhBeams = this.computeBeamGroups(steps, 'left');
    this.rhBeamedMap = rhBeams.beamedStepMap;
    this.lhBeamedMap = lhBeams.beamedStepMap;
    this.allBeamSpecs = [...rhBeams.groups, ...lhBeams.groups];

    // 1. Background Staff Lines
    const staticBg = svgEl('g');
    for (const s of [2, 4, 6, 8, 10]) {
      const y = TREBLE_C4_Y - s * HALF_SPACE;
      staticBg.appendChild(
        svgEl('line', {
          x1: 20,
          y1: y,
          x2: width + 200,
          y2: y,
          stroke: 'rgba(28, 36, 48, 0.25)',
          'stroke-width': 1.2,
        })
      );
    }
    for (const s of [-2, -4, -6, -8, -10]) {
      const y = BASS_C4_Y - s * HALF_SPACE;
      staticBg.appendChild(
        svgEl('line', {
          x1: 20,
          y1: y,
          x2: width + 200,
          y2: y,
          stroke: 'rgba(28, 36, 48, 0.25)',
          'stroke-width': 1.2,
        })
      );
    }
    this.svg.appendChild(staticBg);

    // 2. Playhead Vertical Cursor ("TEĎ")
    const playheadBand = svgEl('rect', {
      x: PLAYHEAD_X - 25,
      y: 30,
      width: 50,
      height: VIEW_HEIGHT - 54,
      rx: 10,
      fill: 'rgba(16, 149, 184, 0.09)',
    });
    const playheadLine = svgEl('line', {
      x1: PLAYHEAD_X,
      y1: 28,
      x2: PLAYHEAD_X,
      y2: VIEW_HEIGHT - 24,
      stroke: 'hsl(193, 84%, 39%)',
      'stroke-width': 2.1,
      'stroke-dasharray': '4 3',
    });
    this.svg.append(playheadBand, playheadLine);

    // 3. Virtualized Scrolling Layers
    this.scrollLayer = svgEl('g', { class: 'staff-scroll-layer' });
    if (this.continuousPlaybackMode) {
      this.scrollLayer.style.transition = 'none';
    }
    this.loopOverlayGroup = svgEl('g', { class: 'staff-loop-overlay' });
    this.barsLayer = svgEl('g', { class: 'staff-bars-layer' });
    this.stepsLayer = svgEl('g', { class: 'staff-steps-layer' });
    this.beamsLayer = svgEl('g', { class: 'staff-beams-layer' });
    this.octaveLayer = svgEl('g', { class: 'staff-octave-layer' });

    this.scrollLayer.append(
      this.loopOverlayGroup,
      this.barsLayer,
      this.stepsLayer,
      this.beamsLayer,
      this.octaveLayer
    );
    this.svg.appendChild(this.scrollLayer);

    // 4. Fixed Left Clef + Time Signature Margin Cover
    const defs = svgEl('defs');
    const fadeGrad = svgEl('linearGradient', {
      id: 'clef-fade-grad',
      x1: '0%',
      y1: '0%',
      x2: '100%',
      y2: '0%',
    });
    fadeGrad.append(
      svgEl('stop', { offset: '0%', 'stop-color': PAPER_BG, 'stop-opacity': '1' }),
      svgEl('stop', { offset: '78%', 'stop-color': PAPER_BG, 'stop-opacity': '1' }),
      svgEl('stop', { offset: '100%', 'stop-color': PAPER_BG, 'stop-opacity': '0' })
    );
    defs.appendChild(fadeGrad);

    const clefMask = svgEl('rect', {
      x: 0,
      y: 0,
      width: 118,
      height: VIEW_HEIGHT,
      fill: 'url(#clef-fade-grad)',
    });
    const braceLine = svgEl('line', {
      x1: 20,
      y1: TREBLE_C4_Y - 10 * HALF_SPACE,
      x2: 20,
      y2: BASS_C4_Y + 10 * HALF_SPACE,
      stroke: 'hsl(215, 24%, 18%)',
      'stroke-width': 2.6,
    });
    const trebleClef = svgEl('text', {
      x: 28,
      y: TREBLE_C4_Y - 3.3 * HALF_SPACE,
      fill: 'hsl(193, 84%, 34%)',
      'font-size': '52',
      'font-family': 'serif',
    });
    trebleClef.textContent = '𝄞';

    const bassClef = svgEl('text', {
      x: 29,
      y: BASS_C4_Y + 7.4 * HALF_SPACE,
      fill: 'hsl(25, 86%, 44%)',
      'font-size': '40',
      'font-family': 'serif',
    });
    bassClef.textContent = '𝄢';

    const [tsTop, tsBottom] = this.timeSignature;
    const tsGroup = svgEl('g', {
      fill: 'hsl(215, 22%, 24%)',
      'font-family': 'Georgia, serif',
      'font-weight': '700',
      'font-size': '20',
      'text-anchor': 'middle',
    });
    const tTop1 = svgEl('text', { x: 76, y: TREBLE_C4_Y - 6 * HALF_SPACE + 3 });
    tTop1.textContent = String(tsTop);
    const tBot1 = svgEl('text', { x: 76, y: TREBLE_C4_Y - 2 * HALF_SPACE + 3.5 });
    tBot1.textContent = String(tsBottom);
    const tTop2 = svgEl('text', { x: 76, y: BASS_C4_Y + 6 * HALF_SPACE + 3 });
    tTop2.textContent = String(tsTop);
    const tBot2 = svgEl('text', { x: 76, y: BASS_C4_Y + 10 * HALF_SPACE + 3.5 });
    tBot2.textContent = String(tsBottom);
    tsGroup.append(tTop1, tBot1, tTop2, tBot2);

    this.svg.append(defs, clefMask, braceLine, trebleClef, bassClef, tsGroup);

    this.currentScrollX = this.getBaseOffsetForStep(this.currentStepIndex) + this.panOffsetPx;
    this.renderLoopOverlay();
    this.applyScrollTransform();
    this.syncVisibleWindow();
  }

  syncVisibleWindow() {
    if (!this.stepsLayer || this.steps.length === 0) return;

    const minWorldX = -this.currentScrollX - 240;
    const maxWorldX = -this.currentScrollX + this.viewBoxWidth + 320;

    // 1. Binary search visible step range [startIdx .. endIdx]
    let lo = 0;
    let hi = this.stepPositions.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.stepPositions[mid] < minWorldX) lo = mid + 1;
      else hi = mid;
    }
    const startIdx = Math.max(0, lo - 2);

    lo = startIdx;
    hi = this.stepPositions.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.stepPositions[mid] <= maxWorldX) lo = mid;
      else hi = mid - 1;
    }
    const endIdx = Math.min(this.steps.length - 1, lo + 2);

    for (const [idx, el] of this.mountedSteps) {
      if (idx < startIdx - 4 || idx > endIdx + 4) {
        el.remove();
        this.mountedSteps.delete(idx);
      }
    }

    for (let idx = startIdx; idx <= endIdx; idx++) {
      if (!this.mountedSteps.has(idx)) {
        const el = this.createStepElement(idx);
        this.stepsLayer.appendChild(el);
        this.mountedSteps.set(idx, el);
      }
    }

    // 2. Sync visible measure barlines
    for (let bIdx = 0; bIdx < this.measureBars.length; bIdx++) {
      const bar = this.measureBars[bIdx];
      const inView = bar.x >= minWorldX - 80 && bar.x <= maxWorldX + 80;
      const existing = this.mountedBars.get(bIdx);
      if (inView && !existing) {
        const el = this.createBarElement(bar);
        this.barsLayer.appendChild(el);
        this.mountedBars.set(bIdx, el);
      } else if (!inView && existing) {
        existing.remove();
        this.mountedBars.delete(bIdx);
      }
    }

    // 3. Sync visible beams
    for (let gIdx = 0; gIdx < this.allBeamSpecs.length; gIdx++) {
      const group = this.allBeamSpecs[gIdx];
      const inView = group.lastX >= minWorldX - 60 && group.firstX <= maxWorldX + 60;
      const existing = this.mountedBeams.get(gIdx);
      if (inView && !existing) {
        const el = this.createBeamElement(group);
        this.beamsLayer.appendChild(el);
        this.mountedBeams.set(gIdx, el);
      } else if (!inView && existing) {
        existing.remove();
        this.mountedBeams.delete(gIdx);
      }
    }

    // 4. Sync visible 8va / 15ma / 8vb / 15mb brackets
    for (let oIdx = 0; oIdx < this.octaveSpans.length; oIdx++) {
      const span = this.octaveSpans[oIdx];
      const inView = span.x2 >= minWorldX - 60 && span.x1 <= maxWorldX + 60;
      const existing = this.mountedOctaves.get(oIdx);
      if (inView && !existing) {
        const el = this.createOctaveSpanElement(span);
        this.octaveLayer.appendChild(el);
        this.mountedOctaves.set(oIdx, el);
      } else if (!inView && existing) {
        existing.remove();
        this.mountedOctaves.delete(oIdx);
      }
    }
  }

  applyOpacityToStepElement(el, idx) {
    const { enabled, startStep, endStep, picking } = this.loopState;
    let targetOpacity = '1';
    if (picking) {
      targetOpacity = '1';
    } else if (enabled && (idx < startStep || idx > endStep)) {
      targetOpacity = '0.25';
    } else if (idx < this.currentStepIndex) {
      targetOpacity = '0.38';
    }
    if (el.style.opacity !== targetOpacity) {
      el.style.opacity = targetOpacity;
    }
  }

  updateMountedOpacities() {
    for (const [idx, el] of this.mountedSteps) {
      this.applyOpacityToStepElement(el, idx);
    }
    this.lastOpacityStepIndex = this.currentStepIndex;
  }

  updateLoopState(loopState) {
    this.loopState = { ...this.loopState, ...loopState };
    this.renderLoopOverlay();
    this.updateMountedOpacities();
  }

  renderLoopFlag(x, letter, color) {
    const g = svgEl('g');
    g.appendChild(
      svgEl('line', {
        x1: x,
        y1: 31,
        x2: x,
        y2: VIEW_HEIGHT - 24,
        stroke: color,
        'stroke-width': 2.2,
      })
    );
    g.appendChild(
      svgEl('rect', {
        x: x - 10,
        y: 23,
        width: 20,
        height: 16,
        rx: 5,
        fill: color,
      })
    );
    const txt = svgEl('text', {
      x,
      y: 34.5,
      fill: '#ffffff',
      'text-anchor': 'middle',
      'font-size': '10',
      'font-weight': '800',
      'font-family': 'JetBrains Mono, monospace',
    });
    txt.textContent = letter;
    g.appendChild(txt);
    return g;
  }

  renderLoopOverlay() {
    if (!this.loopOverlayGroup) return;
    this.loopOverlayGroup.innerHTML = '';

    const { enabled, startStep, endStep, picking, tempA } = this.loopState;
    const accentColor = 'hsl(152, 68%, 35%)';

    if (picking === 'B' && tempA !== null && this.stepPositions[tempA] !== undefined) {
      const xA = this.stepPositions[tempA] - 28;
      this.loopOverlayGroup.appendChild(this.renderLoopFlag(xA, 'A', accentColor));
      return;
    }

    if (!enabled || startStep === null || endStep === null) {
      return;
    }

    const posA = this.stepPositions[startStep] ?? PLAYHEAD_X;
    const posB = this.stepPositions[endStep] ?? posA;
    const xStart = posA - 28;
    const xEnd = posB + 32;
    const boxWidth = Math.max(52, xEnd - xStart);

    this.loopOverlayGroup.appendChild(
      svgEl('rect', {
        x: xStart,
        y: 31,
        width: boxWidth,
        height: VIEW_HEIGHT - 55,
        rx: 8,
        fill: 'hsla(152, 68%, 40%, 0.09)',
      })
    );
    this.loopOverlayGroup.appendChild(
      svgEl('line', {
        x1: xStart,
        y1: 31,
        x2: xEnd,
        y2: 31,
        stroke: accentColor,
        'stroke-width': 2.2,
      })
    );
    this.loopOverlayGroup.appendChild(
      svgEl('line', {
        x1: xStart,
        y1: VIEW_HEIGHT - 24,
        x2: xEnd,
        y2: VIEW_HEIGHT - 24,
        stroke: accentColor,
        'stroke-width': 2.2,
      })
    );
    this.loopOverlayGroup.appendChild(this.renderLoopFlag(xStart, 'A', accentColor));
    this.loopOverlayGroup.appendChild(this.renderLoopFlag(xEnd, 'B', accentColor));
  }

  setCurrentStep(stepIndex, resetPan = true) {
    this.currentStepIndex = stepIndex;
    if (resetPan && !this.loopState.picking) {
      this.panOffsetPx = 0;
    }
    this.currentScrollX = this.getBaseOffsetForStep(stepIndex) + this.panOffsetPx;
    this.applyScrollTransform();
    this.syncVisibleWindow();
    if (this.lastOpacityStepIndex !== stepIndex) {
      this.updateMountedOpacities();
    }
  }

  setPlaybackScroll(stepIndex, fraction = 0) {
    this.currentStepIndex = stepIndex;
    this.panOffsetPx = 0;

    const posA = this.stepPositions[stepIndex] ?? PLAYHEAD_X;
    const posB =
      stepIndex + 1 < this.stepPositions.length
        ? this.stepPositions[stepIndex + 1]
        : posA + beatToHorizontalSpacing(this.steps[stepIndex]?.beats || 1);
    const clampedFrac = Math.max(0, Math.min(1, fraction));
    const worldX = posA + (posB - posA) * clampedFrac;

    this.currentScrollX = -(worldX - PLAYHEAD_X);
    this.applyScrollTransform();
    this.syncVisibleWindow();

    if (this.lastOpacityStepIndex !== stepIndex) {
      this.updateMountedOpacities();
    }
  }

  getBaseOffsetForStep(stepIndex) {
    const pos = this.stepPositions[stepIndex] ?? PLAYHEAD_X;
    return -(pos - PLAYHEAD_X);
  }

  applyScrollTransform() {
    if (!this.scrollLayer) return;
    this.scrollLayer.style.transform = `translate3d(${this.currentScrollX.toFixed(1)}px, 0, 0)`;
  }

  clampPan(candidatePan) {
    const lastIdx = Math.max(0, this.steps.length - 1);
    const baseOffset = this.getBaseOffsetForStep(this.currentStepIndex);
    const minTotalOffset = this.getBaseOffsetForStep(lastIdx);
    const maxTotalOffset = 40;
    const clampedTotal = Math.min(maxTotalOffset, Math.max(minTotalOffset, baseOffset + candidatePan));
    return clampedTotal - baseOffset;
  }

  bindPanEvents() {
    let dragging = false;
    let moved = false;
    let startClientX = 0;
    let startPan = 0;
    this.suppressNextClick = false;

    const clientDeltaToSvgUnits = (deltaPx) => {
      const rect = this.svg.getBoundingClientRect();
      if (!rect.width) return deltaPx;
      return (deltaPx / rect.width) * this.viewBoxWidth;
    };

    this.svg.addEventListener('pointerdown', (e) => {
      dragging = true;
      moved = false;
      this.suppressNextClick = false;
      startClientX = e.clientX;
      startPan = this.panOffsetPx;
    });

    this.svg.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dxPx = e.clientX - startClientX;
      if (Math.abs(dxPx) > 7) {
        moved = true;
        this.suppressNextClick = true;
        if (this.scrollLayer) {
          this.scrollLayer.style.transition = 'none';
        }
      }
      if (moved) {
        const dxSvg = clientDeltaToSvgUnits(dxPx);
        this.panOffsetPx = this.clampPan(startPan + dxSvg);
        this.currentScrollX = this.getBaseOffsetForStep(this.currentStepIndex) + this.panOffsetPx;
        this.applyScrollTransform();
        this.syncVisibleWindow();
      }
    });

    const finishPointer = () => {
      if (!dragging) return;
      dragging = false;
      if (this.scrollLayer && !this.continuousPlaybackMode) {
        this.scrollLayer.style.transition = '';
      }
      if (moved) {
        setTimeout(() => {
          this.suppressNextClick = false;
        }, 50);
      }
    };

    this.svg.addEventListener('pointerup', finishPointer);
    this.svg.addEventListener('pointercancel', finishPointer);

    this.svg.addEventListener(
      'wheel',
      (e) => {
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (delta === 0) return;
        e.preventDefault();
        const dxSvg = clientDeltaToSvgUnits(-delta * 0.9);
        this.panOffsetPx = this.clampPan(this.panOffsetPx + dxSvg);
        this.currentScrollX = this.getBaseOffsetForStep(this.currentStepIndex) + this.panOffsetPx;
        this.applyScrollTransform();
        this.syncVisibleWindow();
      },
      { passive: false }
    );
  }
}
