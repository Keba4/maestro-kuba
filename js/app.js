import { DEMO_SONGS } from './songs.js';
import { computeKeyboardRange, midiToNoteInfo } from './music.js';
import { PianoAudio } from './audio.js';
import { MidiController } from './midi.js';
import { PianoKeyboard } from './piano.js';
import { StaffRenderer } from './staff.js';

class MaestroKubaApp {
  constructor() {
    this.songs = DEMO_SONGS;
    this.currentSong = this.songs[0];

    this.mode = 'wait'; // 'wait' | 'free'
    this.handFilter = 'both'; // 'both' | 'right' | 'left'
    this.full88Keys = false;
    this.showLabels = true;

    // Automatic Demo Playback State
    this.isPlaying = false;
    this.tempoFactor = 1.0;
    this.playTimer = null;
    this.releaseTimers = [];
    this.playbackPressedMidis = new Set();

    // A-B Loop State
    this.loop = {
      enabled: false,
      startStep: 0,
      endStep: 3,
      picking: null, // null | 'A' | 'B'
      tempA: null,
      iterations: 0,
    };

    this.currentStepIndex = 0;
    this.satisfiedMidis = new Set();
    this.correctHits = 0;
    this.wrongHits = 0;
    this.isFinished = false;

    this.dom = {
      songSelect: document.getElementById('song-select'),
      btnPlay: document.getElementById('btn-play'),
      tempoSelect: document.getElementById('tempo-select'),
      btnRestart: document.getElementById('btn-restart'),
      btnPrevStep: document.getElementById('btn-prev-step'),
      btnNextStep: document.getElementById('btn-next-step'),
      modeWait: document.getElementById('mode-wait'),
      modeFree: document.getElementById('mode-free'),
      handBoth: document.getElementById('hand-both'),
      handRight: document.getElementById('hand-right'),
      handLeft: document.getElementById('hand-left'),
      btnToggleLabels: document.getElementById('btn-toggle-labels'),
      btnToggleRange: document.getElementById('btn-toggle-range'),
      btnToggleSound: document.getElementById('btn-toggle-sound'),
      btnMidiStatus: document.getElementById('btn-midi-status'),
      midiStatusText: document.getElementById('midi-status-text'),

      // Loop Controls
      btnLoopToggle: document.getElementById('btn-loop-toggle'),
      btnLoopPick: document.getElementById('btn-loop-pick'),
      loopFromMeasure: document.getElementById('loop-from-measure'),
      loopToMeasure: document.getElementById('loop-to-measure'),
      loopSummaryBadge: document.getElementById('loop-summary-badge'),

      // Stage HUD
      promptNowLabel: document.getElementById('prompt-now-label'),
      currentTargetChips: document.getElementById('current-target-chips'),
      nextPromptGroup: document.getElementById('next-prompt-group'),
      nextTargetChips: document.getElementById('next-target-chips'),
      metricMeasure: document.getElementById('metric-measure'),
      metricStep: document.getElementById('metric-step'),
      metricAccuracy: document.getElementById('metric-accuracy'),
      progressFill: document.getElementById('progress-fill'),
      completionBanner: document.getElementById('completion-banner'),
      completionTitle: document.getElementById('completion-title'),
      completionSummary: document.getElementById('completion-summary'),
      btnPlayAgain: document.getElementById('btn-play-again'),

      staffSvg: document.getElementById('staff-svg'),
      pianoContainer: document.getElementById('piano-keys'),

      midiModal: document.getElementById('midi-modal'),
      btnCloseMidiModal: document.getElementById('btn-close-midi-modal'),
      btnDoneMidiModal: document.getElementById('btn-done-midi-modal'),
      btnRetryMidi: document.getElementById('btn-retry-midi'),
      btnToggleMidiAudio: document.getElementById('btn-toggle-midi-audio'),
      midiDeviceList: document.getElementById('midi-device-list'),
      midiLastEvent: document.getElementById('midi-last-event'),
    };

    this.audio = new PianoAudio();

    this.keyboard = new PianoKeyboard(this.dom.pianoContainer, {
      onKeyPress: (midi, velocity, source) => this.handleNoteOn(midi, velocity, source),
      onKeyRelease: (midi) => this.handleNoteOff(midi),
    });

    this.staff = new StaffRenderer(this.dom.staffSvg, {
      onSelectStep: (idx) => this.handleStaffStepTap(idx),
    });

    this.midi = new MidiController({
      onNoteOn: (midi, velocity, deviceName) => this.handleNoteOn(midi, velocity, 'midi', deviceName),
      onNoteOff: (midi) => this.handleNoteOff(midi),
      onStateChange: (state) => this.renderMidiState(state),
    });

    this.init();
  }

  init() {
    this.songs.forEach((song) => {
      const opt = document.createElement('option');
      opt.value = song.id;
      opt.textContent = song.title;
      this.dom.songSelect.appendChild(opt);
    });

    this.bindUIEvents();
    this.loadSong(this.songs[0].id);
    this.midi.init();

    window.addEventListener('resize', () => {
      this.staff.renderSong(this.currentSong.steps, this.handFilter, this.loop);
      this.staff.setCurrentStep(this.currentStepIndex, false);
    });
  }

  bindUIEvents() {
    this.dom.songSelect.addEventListener('change', (e) => {
      this.loadSong(e.target.value);
    });

    // Play / Pause & Tempo
    this.dom.btnPlay.addEventListener('click', () => this.togglePlayback());
    this.dom.tempoSelect.addEventListener('change', (e) => {
      this.tempoFactor = Number(e.target.value) || 1.0;
    });

    this.dom.btnRestart.addEventListener('click', () => this.restartLesson());
    this.dom.btnPlayAgain.addEventListener('click', () => this.restartLesson());

    this.dom.btnPrevStep.addEventListener('click', () => {
      this.stopPlayback();
      this.stepRelative(-1);
    });
    this.dom.btnNextStep.addEventListener('click', () => {
      this.stopPlayback();
      this.stepRelative(1);
    });

    this.dom.modeWait.addEventListener('click', () => this.setMode('wait'));
    this.dom.modeFree.addEventListener('click', () => this.setMode('free'));

    this.dom.handBoth.addEventListener('click', () => this.setHandFilter('both'));
    this.dom.handRight.addEventListener('click', () => this.setHandFilter('right'));
    this.dom.handLeft.addEventListener('click', () => this.setHandFilter('left'));

    // Loop A-B Events
    this.dom.btnLoopToggle.addEventListener('click', () => this.toggleLoop());
    this.dom.btnLoopPick.addEventListener('click', () => this.toggleLoopPickMode());
    this.dom.loopFromMeasure.addEventListener('change', () => this.applyMeasureLoopSelection('from'));
    this.dom.loopToMeasure.addEventListener('change', () => this.applyMeasureLoopSelection('to'));

    this.dom.btnToggleLabels.addEventListener('click', () => {
      this.showLabels = !this.showLabels;
      this.dom.btnToggleLabels.classList.toggle('is-active', this.showLabels);
      this.keyboard.setShowLabels(this.showLabels);
    });

    this.dom.btnToggleRange.addEventListener('click', () => {
      this.full88Keys = !this.full88Keys;
      this.dom.btnToggleRange.classList.toggle('is-active', this.full88Keys);
      this.dom.btnToggleRange.textContent = this.full88Keys ? 'Rozsah skladby' : '88 kláves';
      this.refreshKeyboardRange();
      this.syncLessonUI();
    });

    this.dom.btnToggleSound.addEventListener('click', () => {
      this.audio.enabled = !this.audio.enabled;
      this.dom.btnToggleSound.classList.toggle('is-active', this.audio.enabled);
      this.dom.btnToggleSound.textContent = this.audio.enabled ? '🔊' : '🔇';
    });

    // MIDI Diagnostic Modal
    this.dom.btnMidiStatus.addEventListener('click', () => {
      this.dom.midiModal.hidden = false;
      if (this.midi.status === 'idle' || this.midi.status === 'denied') {
        this.midi.init();
      }
    });

    const closeModal = () => {
      this.dom.midiModal.hidden = true;
    };
    this.dom.btnCloseMidiModal.addEventListener('click', closeModal);
    this.dom.btnDoneMidiModal.addEventListener('click', closeModal);
    this.dom.midiModal.addEventListener('click', (e) => {
      if (e.target === this.dom.midiModal) closeModal();
    });

    this.dom.btnRetryMidi.addEventListener('click', () => {
      this.midi.init();
    });

    this.dom.btnToggleMidiAudio.addEventListener('click', () => {
      this.audio.playOnMidiInput = !this.audio.playOnMidiInput;
      this.dom.btnToggleMidiAudio.classList.toggle('is-active', this.audio.playOnMidiInput);
      this.dom.btnToggleMidiAudio.textContent = `Zvuk z tabletu i pro USB MIDI: ${
        this.audio.playOnMidiInput ? 'ZAP' : 'VYP'
      }`;
    });
  }

  loadSong(songId) {
    const found = this.songs.find((s) => s.id === songId);
    if (!found) return;
    this.stopPlayback();
    this.currentSong = found;

    // Reset Loop to a natural default range (Takt 1–2) disabled initially
    const measures = this.getUniqueMeasures();
    const defaultToMeasure = measures.length >= 2 ? measures[1] : measures[0];
    const bounds = this.measureRangeToStepBounds(measures[0], defaultToMeasure);
    this.loop = {
      enabled: false,
      startStep: bounds.startStep,
      endStep: bounds.endStep,
      picking: null,
      tempA: null,
      iterations: 0,
    };

    this.populateMeasureSelects(measures, measures[0], defaultToMeasure);
    this.refreshKeyboardRange();
    this.staff.renderSong(this.currentSong.steps, this.handFilter, this.loop);
    this.restartLesson();
  }

  getUniqueMeasures() {
    const set = new Set(this.currentSong.steps.map((s) => s.measure));
    return Array.from(set).sort((a, b) => a - b);
  }

  populateMeasureSelects(measures, fromM, toM) {
    this.dom.loopFromMeasure.innerHTML = '';
    this.dom.loopToMeasure.innerHTML = '';

    for (const m of measures) {
      const opt1 = document.createElement('option');
      opt1.value = String(m);
      opt1.textContent = `Takt ${m}`;
      if (m === fromM) opt1.selected = true;
      this.dom.loopFromMeasure.appendChild(opt1);

      const opt2 = document.createElement('option');
      opt2.value = String(m);
      opt2.textContent = `Takt ${m}`;
      if (m === toM) opt2.selected = true;
      this.dom.loopToMeasure.appendChild(opt2);
    }
  }

  measureRangeToStepBounds(fromMeasure, toMeasure) {
    const steps = this.currentSong.steps;
    let startStep = steps.findIndex((s) => s.measure >= fromMeasure);
    if (startStep === -1) startStep = 0;

    let endStep = -1;
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i].measure <= toMeasure) {
        endStep = i;
        break;
      }
    }
    if (endStep < startStep) endStep = startStep;
    return { startStep, endStep };
  }

  refreshKeyboardRange() {
    const allMidis = this.currentSong.steps.flatMap((s) => s.notes.map((n) => n.midi));
    const { minMidi, maxMidi } = computeKeyboardRange(allMidis);
    this.keyboard.setRange(minMidi, maxMidi, this.full88Keys);
  }

  // ==========================================================================
  // Automatic Song Playback (Play / Pause + Tempo)
  // ==========================================================================

  togglePlayback() {
    if (this.isPlaying) {
      this.stopPlayback();
      this.syncLessonUI();
    } else {
      this.startPlayback();
    }
  }

  startPlayback() {
    this.audio.ensureContext();
    if (!this.audio.enabled) {
      this.audio.enabled = true;
      this.dom.btnToggleSound.classList.add('is-active');
      this.dom.btnToggleSound.textContent = '🔊';
    }

    if (this.loop.picking) {
      this.loop.picking = null;
      this.loop.tempA = null;
      this.staff.updateLoopState(this.loop);
    }

    if (this.mode === 'free') {
      this.mode = 'wait';
      this.dom.modeWait.classList.add('is-active');
      this.dom.modeFree.classList.remove('is-active');
    }

    const { minStep, maxStep } = this.getActiveBounds();

    // Verify selected hand actually has notes in active range
    if (this.findNextPlayableStepIndex(minStep, 1, maxStep) === -1) {
      this.syncLessonUI();
      return;
    }

    if (this.isFinished || this.currentStepIndex < minStep || this.currentStepIndex > maxStep) {
      this.currentStepIndex = minStep;
      this.isFinished = false;
    }

    this.dom.completionBanner.hidden = true;
    this.satisfiedMidis.clear();
    this.isPlaying = true;
    this.updatePlayButtonUI();
    this.playStepTick();
  }

  stopPlayback() {
    if (this.playTimer) {
      clearTimeout(this.playTimer);
      this.playTimer = null;
    }
    for (const t of this.releaseTimers) {
      clearTimeout(t);
    }
    this.releaseTimers = [];

    for (const midi of this.playbackPressedMidis) {
      this.keyboard.setKeyPressed(midi, false);
    }
    this.playbackPressedMidis.clear();
    this.audio.stopAll();

    if (this.isPlaying) {
      this.isPlaying = false;
      this.updatePlayButtonUI();
      if (this.mode === 'wait' && this.getActiveNotesForStep(this.currentStepIndex).length === 0) {
        const { minStep, maxStep } = this.getActiveBounds();
        const nextPlayable = this.findNextPlayableStepIndex(this.currentStepIndex, 1, maxStep);
        const fallback = this.findNextPlayableStepIndex(minStep, 1, maxStep);
        if (nextPlayable !== -1) this.currentStepIndex = nextPlayable;
        else if (fallback !== -1) this.currentStepIndex = fallback;
      }
    }
  }

  updatePlayButtonUI() {
    this.dom.btnPlay.classList.toggle('is-playing', this.isPlaying);
    this.dom.btnPlay.innerHTML = this.isPlaying ? '⏸ Pauza' : '▶ Přehrát';
  }

  playStepTick() {
    if (!this.isPlaying) return;

    const step = this.currentSong.steps[this.currentStepIndex];
    if (!step) {
      this.stopPlayback();
      return;
    }

    this.syncLessonUI();

    const activeNotes = this.getActiveNotesForStep(this.currentStepIndex);
    const beats = step.beats || 1;
    const bpm = this.currentSong.bpm || 96;
    const stepMs = Math.max(120, Math.round(((beats * 60) / (bpm * this.tempoFactor)) * 1000));
    const gateMs = Math.max(75, Math.round(stepMs * 0.84));

    for (const note of activeNotes) {
      this.keyboard.setKeyPressed(note.midi, true);
      this.playbackPressedMidis.add(note.midi);
      this.audio.noteOn(note.midi, 90, 'playback');

      const relTimer = setTimeout(() => {
        this.keyboard.setKeyPressed(note.midi, false);
        this.playbackPressedMidis.delete(note.midi);
        this.audio.noteOff(note.midi);
      }, gateMs);
      this.releaseTimers.push(relTimer);
    }

    this.playTimer = setTimeout(() => {
      if (!this.isPlaying) return;
      const { minStep, maxStep } = this.getActiveBounds();
      const nextIdx = this.currentStepIndex + 1;

      if (nextIdx > maxStep) {
        if (this.loop.enabled) {
          this.loop.iterations += 1;
          this.currentStepIndex = minStep;
          this.playStepTick();
        } else {
          this.stopPlayback();
          this.dom.completionTitle.textContent = 'Ukázka přehrána!';
          this.dom.completionSummary.textContent = 'Teď to zkus zahrát sám v režimu Čekat na mě.';
          this.dom.completionBanner.hidden = false;
          this.currentStepIndex = minStep;
          this.syncLessonUI();
        }
      } else {
        this.currentStepIndex = nextIdx;
        this.playStepTick();
      }
    }, stepMs);
  }

  // ==========================================================================
  // Loop A-B Logic
  // ==========================================================================

  getActiveBounds() {
    if (this.loop.enabled) {
      return {
        minStep: this.loop.startStep,
        maxStep: Math.min(this.currentSong.steps.length - 1, this.loop.endStep),
      };
    }
    return {
      minStep: 0,
      maxStep: this.currentSong.steps.length - 1,
    };
  }

  toggleLoop() {
    this.loop.picking = null;
    this.loop.tempA = null;
    this.loop.enabled = !this.loop.enabled;
    this.loop.iterations = 0;

    if (this.loop.enabled) {
      this.jumpIntoActiveBounds();
    }

    this.staff.updateLoopState(this.loop);
    this.syncLessonUI();
  }

  toggleLoopPickMode() {
    this.stopPlayback();
    if (this.loop.picking) {
      this.loop.picking = null;
      this.loop.tempA = null;
    } else {
      this.loop.picking = 'A';
      this.loop.tempA = null;
    }
    this.staff.updateLoopState(this.loop);
    this.syncLessonUI();
  }

  applyMeasureLoopSelection(changedSide) {
    let fromM = Number(this.dom.loopFromMeasure.value);
    let toM = Number(this.dom.loopToMeasure.value);

    if (changedSide === 'from' && fromM > toM) {
      toM = fromM;
      this.dom.loopToMeasure.value = String(toM);
    } else if (changedSide === 'to' && toM < fromM) {
      fromM = toM;
      this.dom.loopFromMeasure.value = String(fromM);
    }

    const { startStep, endStep } = this.measureRangeToStepBounds(fromM, toM);
    this.loop.startStep = startStep;
    this.loop.endStep = endStep;
    this.loop.enabled = true;
    this.loop.picking = null;
    this.loop.tempA = null;
    this.loop.iterations = 0;

    this.jumpIntoActiveBounds();
    this.staff.updateLoopState(this.loop);
    this.syncLessonUI();
  }

  handleStaffStepTap(stepIndex) {
    if (this.loop.picking === 'A') {
      this.loop.tempA = stepIndex;
      this.loop.picking = 'B';
      this.staff.updateLoopState(this.loop);
      this.syncLessonUI(false);
      return;
    }

    if (this.loop.picking === 'B') {
      const a = this.loop.tempA ?? stepIndex;
      this.loop.startStep = Math.min(a, stepIndex);
      this.loop.endStep = Math.max(a, stepIndex);
      this.loop.enabled = true;
      this.loop.picking = null;
      this.loop.tempA = null;
      this.loop.iterations = 0;

      // Sync measure selects to enclosing measures
      const mStart = this.currentSong.steps[this.loop.startStep]?.measure;
      const mEnd = this.currentSong.steps[this.loop.endStep]?.measure;
      if (mStart) this.dom.loopFromMeasure.value = String(mStart);
      if (mEnd) this.dom.loopToMeasure.value = String(mEnd);

      this.jumpIntoActiveBounds();
      this.staff.updateLoopState(this.loop);
      this.syncLessonUI(true);
      return;
    }

    this.stopPlayback();
    this.jumpToStep(stepIndex);
  }

  jumpIntoActiveBounds() {
    const { minStep, maxStep } = this.getActiveBounds();
    const firstPlayable = this.findNextPlayableStepIndex(minStep, 1, maxStep);
    this.currentStepIndex = firstPlayable !== -1 ? firstPlayable : minStep;
    this.satisfiedMidis.clear();
    this.isFinished = false;
    this.dom.completionBanner.hidden = true;
  }

  // ==========================================================================
  // Wait Mode & Hand Selection
  // ==========================================================================

  setMode(mode) {
    this.stopPlayback();
    this.mode = mode;
    this.dom.modeWait.classList.toggle('is-active', mode === 'wait');
    this.dom.modeFree.classList.toggle('is-active', mode === 'free');
    this.satisfiedMidis.clear();
    this.syncLessonUI();
  }

  setHandFilter(hand) {
    this.handFilter = hand;
    this.dom.handBoth.classList.toggle('is-active', hand === 'both');
    this.dom.handRight.classList.toggle('is-active', hand === 'right');
    this.dom.handLeft.classList.toggle('is-active', hand === 'left');

    this.satisfiedMidis.clear();
    this.staff.renderSong(this.currentSong.steps, this.handFilter, this.loop);

    if (!this.isPlaying) {
      const { minStep, maxStep } = this.getActiveBounds();
      const clampedStart = Math.min(maxStep, Math.max(minStep, this.currentStepIndex));
      const validIdx = this.findNextPlayableStepIndex(clampedStart, 1, maxStep);
      const fallbackIdx = this.findNextPlayableStepIndex(minStep, 1, maxStep);
      this.currentStepIndex = validIdx !== -1 ? validIdx : fallbackIdx !== -1 ? fallbackIdx : minStep;
    }

    this.isFinished = false;
    this.dom.completionBanner.hidden = true;
    this.syncLessonUI();
  }

  getActiveNotesForStep(stepIndex) {
    const step = this.currentSong.steps[stepIndex];
    if (!step) return [];
    if (this.handFilter === 'both') return step.notes;
    return step.notes.filter((n) => n.hand === this.handFilter);
  }

  findNextPlayableStepIndex(fromIndex, direction = 1, maxBound = null) {
    const steps = this.currentSong.steps;
    const upper = maxBound !== null ? Math.min(steps.length - 1, maxBound) : steps.length - 1;
    const lower = this.loop.enabled ? this.loop.startStep : 0;

    for (let i = fromIndex; i >= lower && i <= upper; i += direction) {
      if (this.getActiveNotesForStep(i).length > 0) {
        return i;
      }
    }
    return -1;
  }

  restartLesson() {
    this.stopPlayback();
    const { minStep, maxStep } = this.getActiveBounds();
    const firstIdx = this.findNextPlayableStepIndex(minStep, 1, maxStep);
    this.currentStepIndex = firstIdx !== -1 ? firstIdx : minStep;
    this.satisfiedMidis.clear();
    this.correctHits = 0;
    this.wrongHits = 0;
    this.loop.iterations = 0;
    this.isFinished = false;
    this.dom.completionBanner.hidden = true;
    this.syncLessonUI();
  }

  jumpToStep(stepIndex) {
    // If tapped outside active loop, expand/disable loop only if user wants to play outside;
    // better: if outside active loop, disable loop so jumping anywhere always works immediately!
    if (this.loop.enabled && (stepIndex < this.loop.startStep || stepIndex > this.loop.endStep)) {
      this.loop.enabled = false;
      this.staff.updateLoopState(this.loop);
    }

    const { maxStep } = this.getActiveBounds();
    const playable = this.findNextPlayableStepIndex(stepIndex, 1, maxStep);
    this.currentStepIndex = playable !== -1 ? playable : stepIndex;
    this.satisfiedMidis.clear();
    this.isFinished = false;
    this.dom.completionBanner.hidden = true;
    if (this.mode === 'free') {
      this.setMode('wait');
      return;
    }
    this.syncLessonUI();
  }

  stepRelative(delta) {
    const { maxStep } = this.getActiveBounds();
    const nextIdx = this.findNextPlayableStepIndex(
      this.currentStepIndex + delta,
      delta >= 0 ? 1 : -1,
      maxStep
    );
    if (nextIdx !== -1) {
      this.currentStepIndex = nextIdx;
      this.satisfiedMidis.clear();
      this.isFinished = false;
      this.dom.completionBanner.hidden = true;
      this.syncLessonUI();
    }
  }

  handleNoteOn(midi, velocity = 90, source = 'screen', deviceName = 'Obrazovka') {
    // If automatic demo playback is running and the user presses a key on piano/screen,
    // pause automatic playback so they can immediately play in Wait Mode!
    if (this.isPlaying) {
      this.stopPlayback();
    }

    this.keyboard.setKeyPressed(midi, true);
    this.audio.noteOn(midi, velocity, source);

    const info = midiToNoteInfo(midi);
    const srcLabel = source === 'midi' ? deviceName : 'Dotyk / myš';
    this.dom.midiLastEvent.textContent = `${info.name} (MIDI ${midi}) • síla úhozu ${velocity} • zdroj: ${srcLabel}`;

    if (this.mode !== 'wait' || this.isFinished) {
      return;
    }

    const targets = this.getActiveNotesForStep(this.currentStepIndex);
    if (targets.length === 0) return;

    const matchingTarget = targets.find((t) => t.midi === midi);

    if (matchingTarget) {
      if (!this.satisfiedMidis.has(midi)) {
        this.satisfiedMidis.add(midi);
        this.correctHits += 1;
      }

      const allSatisfied = targets.every((t) => this.satisfiedMidis.has(t.midi));
      if (allSatisfied) {
        this.advanceStep();
      } else {
        this.syncLessonUI();
      }
    } else {
      this.wrongHits += 1;
      this.keyboard.flashWrongKey(midi);
      this.updateMetricsUI();
    }
  }

  handleNoteOff(midi) {
    this.keyboard.setKeyPressed(midi, false);
    this.audio.noteOff(midi);
  }

  advanceStep() {
    const { minStep, maxStep } = this.getActiveBounds();
    const nextIdx = this.findNextPlayableStepIndex(this.currentStepIndex + 1, 1, maxStep);
    this.satisfiedMidis.clear();

    if (nextIdx === -1) {
      // If Loop A-B is active, wrap seamlessly back to point A!
      if (this.loop.enabled) {
        const loopFirst = this.findNextPlayableStepIndex(minStep, 1, maxStep);
        if (loopFirst !== -1) {
          this.loop.iterations += 1;
          this.currentStepIndex = loopFirst;
          this.syncLessonUI();
          return;
        }
      }

      // Otherwise full song finished!
      this.isFinished = true;
      this.keyboard.updateLessonHighlights({
        currentTargets: [],
        nextTargets: [],
        satisfiedMidis: this.satisfiedMidis,
      });
      this.updateMetricsUI(true);
      const accuracy = this.computeAccuracy();
      this.dom.completionTitle.textContent = 'Skvělá práce! Skladba dohrána.';
      this.dom.completionSummary.textContent = `Přesnost: ${accuracy} %`;
      this.dom.completionBanner.hidden = false;
      return;
    }

    this.currentStepIndex = nextIdx;
    this.syncLessonUI();
  }

  computeAccuracy() {
    const total = this.correctHits + this.wrongHits;
    if (total === 0) return 100;
    return Math.round((this.correctHits / total) * 100);
  }

  updateMetricsUI(completed = false) {
    const steps = this.currentSong.steps;
    const totalMeasures = steps[steps.length - 1]?.measure || 1;
    const currentMeasure = steps[this.currentStepIndex]?.measure || 1;

    this.dom.metricMeasure.textContent = `${currentMeasure} / ${totalMeasures}`;
    this.dom.metricStep.textContent = `${Math.min(steps.length, this.currentStepIndex + 1)} / ${steps.length}`;
    this.dom.metricAccuracy.textContent = `${this.computeAccuracy()} %`;

    const { minStep, maxStep } = this.getActiveBounds();
    const span = Math.max(1, maxStep - minStep + 1);
    const pct = completed
      ? 100
      : Math.round(((this.currentStepIndex - minStep) / span) * 100);
    this.dom.progressFill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
  }

  updateLoopToolbarUI() {
    this.dom.btnLoopToggle.classList.toggle('is-loop-active', this.loop.enabled);
    this.dom.btnLoopToggle.textContent = this.loop.enabled ? '🔁 Loop: ZAP' : '🔁 Loop: VYP';

    this.dom.btnLoopPick.classList.toggle('is-picking', Boolean(this.loop.picking));
    if (this.loop.picking === 'A') {
      this.dom.btnLoopPick.textContent = '1/2: Ťukni na bod A…';
    } else if (this.loop.picking === 'B') {
      this.dom.btnLoopPick.textContent = '2/2: Ťukni na bod B…';
    } else {
      this.dom.btnLoopPick.textContent = 'Vybrat A–B v notách';
    }

    if (this.loop.enabled) {
      const sA = this.loop.startStep + 1;
      const sB = this.loop.endStep + 1;
      const repText = this.loop.iterations > 0 ? ` • ${this.loop.iterations}×` : '';
      this.dom.loopSummaryBadge.hidden = false;
      this.dom.loopSummaryBadge.textContent = `Krok ${sA}–${sB}${repText}`;
    } else {
      this.dom.loopSummaryBadge.hidden = true;
    }
  }

  renderChips(container, notes, isNext = false) {
    container.innerHTML = '';
    if (notes.length === 0) {
      const span = document.createElement('span');
      span.className = 'note-chip note-chip--next';
      span.textContent = '—';
      container.appendChild(span);
      return;
    }

    for (const note of notes) {
      const chip = document.createElement('span');
      const isDone = !isNext && this.satisfiedMidis.has(note.midi);
      if (isNext) {
        chip.className = 'note-chip note-chip--next';
      } else if (isDone) {
        chip.className = 'note-chip note-chip--done';
      } else {
        chip.className = `note-chip ${note.hand === 'left' ? 'note-chip--lh' : 'note-chip--rh'}`;
      }

      const handText = note.hand === 'left' ? 'Levá' : 'Pravá';
      const label = document.createElement('span');
      label.textContent = `${handText} ${note.name}`;
      chip.appendChild(label);

      if (note.finger) {
        const fingerBadge = document.createElement('span');
        fingerBadge.className = 'note-chip-finger';
        fingerBadge.title = `Prst ${note.finger}`;
        fingerBadge.textContent = isDone ? '✓' : String(note.finger);
        chip.appendChild(fingerBadge);
      }

      container.appendChild(chip);
    }
  }

  syncLessonUI(resetStaffPan = true) {
    this.staff.setCurrentStep(this.currentStepIndex, resetStaffPan);
    this.updateMetricsUI(this.isFinished);
    this.updateLoopToolbarUI();

    if (this.loop.picking) {
      this.dom.promptNowLabel.textContent = 'Výběr Loopu:';
      const msg =
        this.loop.picking === 'A'
          ? 'Ťukni v notové osnově na začátek úseku (bod A). Osnovu můžeš posouvat tažením.'
          : 'Teď ťukni v notové osnově na konec úseku (bod B).';
      this.dom.currentTargetChips.innerHTML = `<span class="note-chip note-chip--done">${msg}</span>`;
      this.dom.nextPromptGroup.hidden = true;
      return;
    }

    if (this.mode === 'free') {
      this.dom.promptNowLabel.textContent = 'Volná hra:';
      this.dom.currentTargetChips.innerHTML =
        '<span class="note-chip note-chip--next">Hraj libovolné klávesy na pianu nebo na obrazovce</span>';
      this.dom.nextPromptGroup.hidden = true;
      this.keyboard.updateLessonHighlights({
        currentTargets: [],
        nextTargets: [],
        satisfiedMidis: new Set(),
      });
      return;
    }

    const { minStep, maxStep } = this.getActiveBounds();
    const anyPlayableInBounds = this.findNextPlayableStepIndex(minStep, 1, maxStep) !== -1;

    if (!anyPlayableInBounds) {
      const handCz = this.handFilter === 'left' ? 'levá ruka' : 'pravá ruka';
      this.dom.promptNowLabel.textContent = 'Info:';
      this.dom.currentTargetChips.innerHTML = `<span class="note-chip note-chip--lh">V úseku A–B nemá ${handCz} žádné noty — uprav Loop nebo přepni ruku</span>`;
      this.dom.nextPromptGroup.hidden = true;
      this.keyboard.updateLessonHighlights({
        currentTargets: [],
        nextTargets: [],
        satisfiedMidis: new Set(),
      });
      return;
    }

    this.dom.promptNowLabel.textContent = this.isPlaying ? 'Přehrávám:' : 'Teď zmáčkni:';
    this.dom.nextPromptGroup.hidden = false;

    const currentTargets = this.isFinished ? [] : this.getActiveNotesForStep(this.currentStepIndex);

    let nextPlayableIdx = this.findNextPlayableStepIndex(this.currentStepIndex + 1, 1, maxStep);
    if (nextPlayableIdx === -1 && this.loop.enabled) {
      nextPlayableIdx = this.findNextPlayableStepIndex(minStep, 1, maxStep);
    }

    const nextTargets =
      !this.isFinished && nextPlayableIdx !== -1 ? this.getActiveNotesForStep(nextPlayableIdx) : [];

    this.renderChips(this.dom.currentTargetChips, currentTargets, false);
    this.renderChips(this.dom.nextTargetChips, nextTargets, true);

    this.keyboard.updateLessonHighlights({
      currentTargets,
      nextTargets,
      satisfiedMidis: this.satisfiedMidis,
    });
  }

  renderMidiState({ status, devices, label }) {
    this.dom.btnMidiStatus.dataset.status = status;
    this.dom.midiStatusText.textContent = label;

    this.dom.midiDeviceList.innerHTML = '';
    if (devices.length === 0) {
      const li = document.createElement('li');
      li.className = 'device-item';
      li.innerHTML =
        '<span>Žádné USB MIDI piano zatím není detekováno</span><span style="color: var(--text-muted);">Hraj dotykem / myší</span>';
      this.dom.midiDeviceList.appendChild(li);
    } else {
      for (const dev of devices) {
        const li = document.createElement('li');
        li.className = 'device-item';
        li.innerHTML = `<span>🎹 ${dev.name}</span><span style="color: hsl(152, 68%, 55%);">Připojeno</span>`;
        this.dom.midiDeviceList.appendChild(li);
      }
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new MaestroKubaApp();
});
