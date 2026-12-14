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
 * with A-B Loop brackets, touch/mouse horizontal panning, and clickable steps.
 */
export class StaffRenderer {
  constructor(svgElement, { onSelectStep }) {
    this.svg = svgElement;
    this.onSelectStep = onSelectStep;
    this.scrollLayer = null;
    this.loopOverlayGroup = null;
    this.stepGroups = [];
    this.steps = [];
    this.currentStepIndex = 0;
    this.panOffsetPx = 0;
    this.viewBoxWidth = 1100;

    this.loopState = {
      enabled: false,
      startStep: 0,
      endStep: 0,
      picking: null, // null | 'A' | 'B'
      tempA: null,
    };

    this.bindPanEvents();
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

  renderSong(steps, handFilter = 'both', loopState = null) {
    this.steps = steps;
    if (loopState) {
      this.loopState = { ...this.loopState, ...loopState };
    }
    this.stepGroups = [];
    this.svg.innerHTML = '';

    const rect = this.svg.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 5.5;
    const width = Math.max(760, Math.round(aspect * VIEW_HEIGHT));
    this.viewBoxWidth = width;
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
      y: 26,
      width: 56,
      height: VIEW_HEIGHT - 36,
      rx: 10,
      fill: 'rgba(16, 149, 184, 0.09)',
    });
    const playheadLine = svgEl('line', {
      x1: PLAYHEAD_X,
      y1: 24,
      x2: PLAYHEAD_X,
      y2: VIEW_HEIGHT - 12,
      stroke: 'hsl(193, 84%, 39%)',
      'stroke-width': 2.2,
      'stroke-dasharray': '4 3',
    });
    this.svg.append(playheadBand, playheadLine);

    // 3. Scrolling Layer (Loop Bracket + Measure Barlines + Notes)
    this.scrollLayer = svgEl('g', { class: 'staff-scroll-layer' });
    this.loopOverlayGroup = svgEl('g', { class: 'staff-loop-overlay' });
    this.scrollLayer.appendChild(this.loopOverlayGroup);

    let prevMeasure = null;

    steps.forEach((step, idx) => {
      const x = PLAYHEAD_X + idx * STEP_SPACING;

      // Measure Barline & Label when entering a new measure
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
            x: barX + 16,
            y: 13,
            fill: 'rgba(42, 52, 68, 0.62)',
            'font-size': '10.5',
            'font-weight': '700',
            'font-family': 'Plus Jakarta Sans, sans-serif',
          });
          mLabel.textContent = `Takt ${step.measure}`;
          this.scrollLayer.appendChild(mLabel);
        } else {
          const mLabel = svgEl('text', {
            x: x - 16,
            y: 13,
            fill: 'rgba(42, 52, 68, 0.62)',
            'font-size': '10.5',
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

      // Tap target for jumping to step or picking Loop A/B point
      stepG.appendChild(
        svgEl('rect', {
          x: x - STEP_SPACING * 0.46,
          y: 22,
          width: STEP_SPACING * 0.92,
          height: VIEW_HEIGHT - 32,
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

      this.scrollLayer.appendChild(stepG);
      this.stepGroups.push(stepG);
    });

    this.svg.appendChild(this.scrollLayer);

    // 4. Fixed Left Clef Margin Cover with smooth fade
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

    this.renderLoopOverlay();
    this.applyScrollTransform();
    this.updateStepOpacities();
  }

  updateLoopState(loopState) {
    this.loopState = { ...this.loopState, ...loopState };
    this.renderLoopOverlay();
    this.updateStepOpacities();
  }

  renderLoopFlag(x, letter, color) {
    const g = svgEl('g');
    g.appendChild(
      svgEl('line', {
        x1: x,
        y1: 25,
        x2: x,
        y2: VIEW_HEIGHT - 12,
        stroke: color,
        'stroke-width': 2.2,
      })
    );
    g.appendChild(
      svgEl('rect', {
        x: x - 10,
        y: 17,
        width: 20,
        height: 16,
        rx: 5,
        fill: color,
      })
    );
    const txt = svgEl('text', {
      x,
      y: 28.5,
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

    // When user just tapped point A and is choosing point B
    if (picking === 'B' && tempA !== null) {
      const xA = PLAYHEAD_X + tempA * STEP_SPACING - 30;
      this.loopOverlayGroup.appendChild(this.renderLoopFlag(xA, 'A', accentColor));
      return;
    }

    if (!enabled || startStep === null || endStep === null) {
      return;
    }

    const xStart = PLAYHEAD_X + startStep * STEP_SPACING - 32;
    const xEnd = PLAYHEAD_X + endStep * STEP_SPACING + 32;
    const boxWidth = Math.max(54, xEnd - xStart);

    // Translucent A-B loop region highlight
    this.loopOverlayGroup.appendChild(
      svgEl('rect', {
        x: xStart,
        y: 24,
        width: boxWidth,
        height: VIEW_HEIGHT - 36,
        rx: 8,
        fill: 'hsla(152, 68%, 40%, 0.09)',
      })
    );

    // Top & bottom bracket rails
    this.loopOverlayGroup.appendChild(
      svgEl('line', {
        x1: xStart,
        y1: 24,
        x2: xEnd,
        y2: 24,
        stroke: accentColor,
        'stroke-width': 2.2,
      })
    );
    this.loopOverlayGroup.appendChild(
      svgEl('line', {
        x1: xStart,
        y1: VIEW_HEIGHT - 12,
        x2: xEnd,
        y2: VIEW_HEIGHT - 12,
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
    this.applyScrollTransform();
    this.updateStepOpacities();
  }

  applyScrollTransform() {
    if (!this.scrollLayer) return;
    const baseOffset = -this.currentStepIndex * STEP_SPACING;
    const totalOffset = baseOffset + this.panOffsetPx;
    this.scrollLayer.style.transform = `translateX(${totalOffset}px)`;
  }

  updateStepOpacities() {
    const { enabled, startStep, endStep, picking } = this.loopState;
    this.stepGroups.forEach((group, idx) => {
      if (picking) {
        group.style.opacity = '1';
      } else if (enabled && (idx < startStep || idx > endStep)) {
        group.style.opacity = '0.26';
      } else if (idx < this.currentStepIndex) {
        group.style.opacity = '0.38';
      } else {
        group.style.opacity = '1';
      }
    });
  }

  clampPan(candidatePan) {
    const maxStep = Math.max(0, this.steps.length - 1);
    const baseOffset = -this.currentStepIndex * STEP_SPACING;
    // Allow panning from step 0 all the way to the last step
    const minTotalOffset = -maxStep * STEP_SPACING;
    const maxTotalOffset = 40;
    const clampedTotal = Math.min(maxTotalOffset, Math.max(minTotalOffset, baseOffset + candidatePan));
    return clampedTotal - baseOffset;
  }

  bindPanEvents() {
    let dragging = false;
    let moved = false;
    let startClientX = 0;
    let startPan = 0;
    let downStepIdx = null;

    const clientDeltaToSvgUnits = (deltaPx) => {
      const rect = this.svg.getBoundingClientRect();
      if (!rect.width) return deltaPx;
      return (deltaPx / rect.width) * this.viewBoxWidth;
    };

    this.svg.addEventListener('pointerdown', (e) => {
      dragging = true;
      moved = false;
      startClientX = e.clientX;
      startPan = this.panOffsetPx;
      const stepEl = e.target.closest?.('.staff-step-hitarea');
      downStepIdx = stepEl ? Number(stepEl.getAttribute('data-step-index')) : null;
      this.svg.setPointerCapture?.(e.pointerId);
    });

    this.svg.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dxPx = e.clientX - startClientX;
      if (Math.abs(dxPx) > 7) {
        moved = true;
        if (this.scrollLayer) {
          this.scrollLayer.style.transition = 'none';
        }
      }
      if (moved) {
        const dxSvg = clientDeltaToSvgUnits(dxPx);
        this.panOffsetPx = this.clampPan(startPan + dxSvg);
        this.applyScrollTransform();
      }
    });

    const finishPointer = (e) => {
      if (!dragging) return;
      dragging = false;
      if (this.scrollLayer) {
        this.scrollLayer.style.transition = '';
      }
      if (!moved && downStepIdx !== null && !Number.isNaN(downStepIdx)) {
        this.onSelectStep?.(downStepIdx);
      }
      downStepIdx = null;
      this.svg.releasePointerCapture?.(e.pointerId);
    };

    this.svg.addEventListener('pointerup', finishPointer);
    this.svg.addEventListener('pointercancel', finishPointer);

    // Horizontal wheel / trackpad scrolling support for desktop
    this.svg.addEventListener(
      'wheel',
      (e) => {
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (delta === 0) return;
        e.preventDefault();
        const dxSvg = clientDeltaToSvgUnits(-delta * 0.9);
        this.panOffsetPx = this.clampPan(this.panOffsetPx + dxSvg);
        this.applyScrollTransform();
      },
      { passive: false }
    );
  }
}
