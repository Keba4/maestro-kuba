import { midiToNoteInfo } from './music.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_HEIGHT = 224;
const HALF_SPACE = 6.5;
const TREBLE_C4_Y = 104;
const BASS_C4_Y = 128;
const PLAYHEAD_X = 158;
const STEP_SPACING = 78;

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Renders an interactive Flowkey-style scrolling Grand Staff (Treble + Bass)
 * where every note sits on its true staff line/space AND shows its pitch & finger number.
 */
export class StaffRenderer {
  constructor(svgElement, { onSelectStep }) {
    this.svg = svgElement;
    this.onSelectStep = onSelectStep;
    this.scrollLayer = null;
    this.stepGroups = [];
    this.steps = [];
  }

  noteY(midi, hand) {
    const { stepFromC4 } = midiToNoteInfo(midi);
    const refY = hand === 'left' ? BASS_C4_Y : TREBLE_C4_Y;
    return refY - stepFromC4 * HALF_SPACE;
  }

  getLedgerSteps(stepFromC4, hand) {
    const ledgers = [];
    if (hand === 'right') {
      if (stepFromC4 <= 0) {
        for (let s = 0; s >= stepFromC4; s -= 2) ledgers.push(s);
      } else if (stepFromC4 >= 12) {
        for (let s = 12; s <= stepFromC4; s += 2) ledgers.push(s);
      }
    } else {
      if (stepFromC4 >= 0) {
        for (let s = 0; s <= stepFromC4; s += 2) ledgers.push(s);
      } else if (stepFromC4 <= -12) {
        for (let s = -12; s >= stepFromC4; s -= 2) ledgers.push(s);
      }
    }
    return ledgers;
  }

  renderSong(steps, handFilter = 'both') {
    this.steps = steps;
    this.stepGroups = [];
    this.svg.innerHTML = '';

    const rect = this.svg.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 5.5;
    const width = Math.max(760, Math.round(aspect * VIEW_HEIGHT));
    this.svg.setAttribute('viewBox', `0 0 ${width} ${VIEW_HEIGHT}`);

    // 1. Background Staff Lines (Treble: steps 2,4,6,8,10 | Bass: steps -2,-4,-6,-8,-10)
    const staticBg = svgEl('g');
    for (const s of [2, 4, 6, 8, 10]) {
      const y = TREBLE_C4_Y - s * HALF_SPACE;
      staticBg.appendChild(
        svgEl('line', {
          x1: 20,
          y1: y,
          x2: width + 800,
          y2: y,
          stroke: 'rgba(28, 36, 48, 0.24)',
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
          x2: width + 800,
          y2: y,
          stroke: 'rgba(28, 36, 48, 0.24)',
          'stroke-width': 1.2,
        })
      );
    }
    this.svg.appendChild(staticBg);

    // 2. Playhead Vertical Cursor ("TEĎ")
    const playheadBand = svgEl('rect', {
      x: PLAYHEAD_X - 28,
      y: 24,
      width: 56,
      height: VIEW_HEIGHT - 34,
      rx: 10,
      fill: 'rgba(16, 149, 184, 0.09)',
    });
    const playheadLine = svgEl('line', {
      x1: PLAYHEAD_X,
      y1: 22,
      x2: PLAYHEAD_X,
      y2: VIEW_HEIGHT - 12,
      stroke: 'hsl(193, 84%, 39%)',
      'stroke-width': 2.2,
      'stroke-dasharray': '4 3',
    });
    this.svg.append(playheadBand, playheadLine);

    // 3. Scrolling Notes & Measure Barlines Layer
    this.scrollLayer = svgEl('g', { class: 'staff-scroll-layer' });
    let prevMeasure = null;

    steps.forEach((step, idx) => {
      const x = PLAYHEAD_X + idx * STEP_SPACING;

      // Draw Measure Barline & Label when entering a new measure
      if (step.measure !== prevMeasure) {
        if (prevMeasure !== null) {
          const barX = x - STEP_SPACING * 0.5;
          this.scrollLayer.appendChild(
            svgEl('line', {
              x1: barX,
              y1: TREBLE_C4_Y - 10 * HALF_SPACE,
              x2: barX,
              y2: BASS_C4_Y + 10 * HALF_SPACE,
              stroke: 'rgba(28, 36, 48, 0.22)',
              'stroke-width': 1.4,
            })
          );
          const mLabel = svgEl('text', {
            x: barX + 6,
            y: 21,
            fill: 'rgba(42, 52, 68, 0.62)',
            'font-size': '11',
            'font-weight': '700',
            'font-family': 'Plus Jakarta Sans, sans-serif',
          });
          mLabel.textContent = `Takt ${step.measure}`;
          this.scrollLayer.appendChild(mLabel);
        } else {
          const mLabel = svgEl('text', {
            x: x - 20,
            y: 21,
            fill: 'rgba(42, 52, 68, 0.62)',
            'font-size': '11',
            'font-weight': '700',
            'font-family': 'Plus Jakarta Sans, sans-serif',
          });
          mLabel.textContent = `Takt ${step.measure}`;
          this.scrollLayer.appendChild(mLabel);
        }
        prevMeasure = step.measure;
      }

      const stepG = svgEl('g', {
        class: 'staff-step-hitarea',
        'data-step-index': idx,
      });

      // Invisible tap target so tapping a step on tablet jumps directly to it
      stepG.appendChild(
        svgEl('rect', {
          x: x - STEP_SPACING * 0.45,
          y: 24,
          width: STEP_SPACING * 0.9,
          height: VIEW_HEIGHT - 34,
          fill: 'transparent',
        })
      );

      for (const note of step.notes) {
        const info = midiToNoteInfo(note.midi);
        const y = this.noteY(note.midi, note.hand);
        const isMutedHand = handFilter !== 'both' && note.hand !== handFilter;
        const fill = note.hand === 'left' ? 'hsl(25, 86%, 48%)' : 'hsl(193, 84%, 39%)';

        // Ledger lines (e.g. Middle C4)
        const ledgers = this.getLedgerSteps(info.stepFromC4, note.hand);
        const refY = note.hand === 'left' ? BASS_C4_Y : TREBLE_C4_Y;
        for (const lStep of ledgers) {
          const ly = refY - lStep * HALF_SPACE;
          stepG.appendChild(
            svgEl('line', {
              x1: x - 24,
              y1: ly,
              x2: x + 24,
              y2: ly,
              stroke: 'rgba(28, 36, 48, 0.42)',
              'stroke-width': 1.5,
            })
          );
        }

        const pillG = svgEl('g', {
          class: 'staff-note-pill',
          opacity: isMutedHand ? '0.25' : '1',
        });

        const pillW = info.isSharp ? 50 : 44;
        pillG.appendChild(
          svgEl('rect', {
            x: x - pillW / 2,
            y: y - 9,
            width: pillW,
            height: 18,
            rx: 9,
            fill,
          })
        );

        const labelText = svgEl('text', {
          x,
          y: y + 3.8,
          fill: '#ffffff',
          'text-anchor': 'middle',
          'font-size': '10.5',
          'font-weight': '700',
          'font-family': 'JetBrains Mono, monospace',
        });
        labelText.textContent = note.finger ? `${info.pitchName}·${note.finger}` : info.pitchName;
        pillG.appendChild(labelText);

        stepG.appendChild(pillG);
      }

      stepG.addEventListener('click', () => {
        this.onSelectStep?.(idx);
      });

      this.scrollLayer.appendChild(stepG);
      this.stepGroups.push(stepG);
    });

    this.svg.appendChild(this.scrollLayer);

    // 4. Fixed Left Clef Margin Cover with smooth fade so scrolled notes & Takt labels dissolve cleanly
    const defs = svgEl('defs');
    const fadeGrad = svgEl('linearGradient', {
      id: 'clef-fade-grad',
      x1: '0%',
      y1: '0%',
      x2: '100%',
      y2: '0%',
    });
    fadeGrad.append(
      svgEl('stop', { offset: '0%', 'stop-color': 'hsl(39, 32%, 95%)', 'stop-opacity': '1' }),
      svgEl('stop', { offset: '76%', 'stop-color': 'hsl(39, 32%, 95%)', 'stop-opacity': '1' }),
      svgEl('stop', { offset: '100%', 'stop-color': 'hsl(39, 32%, 95%)', 'stop-opacity': '0' })
    );
    defs.appendChild(fadeGrad);

    const clefMask = svgEl('rect', {
      x: 0,
      y: 0,
      width: 102,
      height: VIEW_HEIGHT,
      fill: 'url(#clef-fade-grad)',
    });
    const braceLine = svgEl('line', {
      x1: 20,
      y1: TREBLE_C4_Y - 10 * HALF_SPACE,
      x2: 20,
      y2: BASS_C4_Y + 10 * HALF_SPACE,
      stroke: 'hsl(215, 24%, 18%)',
      'stroke-width': 2.5,
    });
    const trebleClef = svgEl('text', {
      x: 30,
      y: 84,
      fill: 'hsl(193, 84%, 34%)',
      'font-size': '52',
      'font-family': 'serif',
    });
    trebleClef.textContent = '𝄞';

    const bassClef = svgEl('text', {
      x: 30,
      y: 178,
      fill: 'hsl(25, 86%, 44%)',
      'font-size': '40',
      'font-family': 'serif',
    });
    bassClef.textContent = '𝄢';

    this.svg.append(defs, clefMask, braceLine, trebleClef, bassClef);
  }

  setCurrentStep(stepIndex) {
    if (!this.scrollLayer) return;
    const offsetX = -stepIndex * STEP_SPACING;
    this.scrollLayer.style.transform = `translateX(${offsetX}px)`;

    this.stepGroups.forEach((group, idx) => {
      if (idx < stepIndex) {
        group.style.opacity = '0.35';
      } else {
        group.style.opacity = '1';
      }
    });
  }
}
