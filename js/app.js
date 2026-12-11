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

    this.currentStepIndex = 0;
    this.satisfiedMidis = new Set();
    this.correctHits = 0;
    this.wrongHits = 0;
    this.isFinished = false;

    this.dom = {
      songSelect: document.getElementById('song-select'),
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

      promptNowLabel: document.getElementById('prompt-now-label'),
      currentTargetChips: document.getElementById('current-target-chips'),
      nextPromptGroup: document.getElementById('next-prompt-group'),
      nextTargetChips: document.getElementById('next-target-chips'),
      metricMeasure: document.getElementById('metric-measure'),
      metricStep: document.getElementById('metric-step'),
      metricAccuracy: document.getElementById('metric-accuracy'),
      progressFill: document.getElementById('progress-fill'),
      completionBanner: document.getElementById('completion-banner'),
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
      onSelectStep: (idx) => this.jumpToStep(idx),
    });

    this.midi = new MidiController({
      onNoteOn: (midi, velocity, deviceName) => this.handleNoteOn(midi, velocity, 'midi', deviceName),
      onNoteOff: (midi) => this.handleNoteOff(midi),
      onStateChange: (state) => this.renderMidiState(state),
    });

    this.init();
  }

  init() {
    // Populate song selector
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
      this.staff.renderSong(this.currentSong.steps, this.handFilter);
      this.staff.setCurrentStep(this.currentStepIndex);
    });
  }

  bindUIEvents() {
    this.dom.songSelect.addEventListener('change', (e) => {
      this.loadSong(e.target.value);
    });

    this.dom.btnRestart.addEventListener('click', () => this.restartLesson());
    this.dom.btnPlayAgain.addEventListener('click', () => this.restartLesson());

    this.dom.btnPrevStep.addEventListener('click', () => this.stepRelative(-1));
    this.dom.btnNextStep.addEventListener('click', () => this.stepRelative(1));

    this.dom.modeWait.addEventListener('click', () => this.setMode('wait'));
    this.dom.modeFree.addEventListener('click', () => this.setMode('free'));

    this.dom.handBoth.addEventListener('click', () => this.setHandFilter('both'));
    this.dom.handRight.addEventListener('click', () => this.setHandFilter('right'));
    this.dom.handLeft.addEventListener('click', () => this.setHandFilter('left'));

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
      this.dom.btnToggleSound.textContent = this.audio.enabled ? '🔊 Zvuk' : '🔇 Zvuk';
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
    this.currentSong = found;
    this.refreshKeyboardRange();
    this.staff.renderSong(this.currentSong.steps, this.handFilter);
    this.restartLesson();
  }

  refreshKeyboardRange() {
    const allMidis = this.currentSong.steps.flatMap((s) => s.notes.map((n) => n.midi));
    const { minMidi, maxMidi } = computeKeyboardRange(allMidis);
    this.keyboard.setRange(minMidi, maxMidi, this.full88Keys);
  }

  setMode(mode) {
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
    this.staff.renderSong(this.currentSong.steps, this.handFilter);

    // Ensure current step actually contains at least one note for the selected hand
    const validIdx = this.findNextPlayableStepIndex(this.currentStepIndex, 1);
    this.currentStepIndex = validIdx !== -1 ? validIdx : this.findNextPlayableStepIndex(0, 1);
    if (this.currentStepIndex === -1) this.currentStepIndex = 0;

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

  findNextPlayableStepIndex(fromIndex, direction = 1) {
    const total = this.currentSong.steps.length;
    for (let i = fromIndex; i >= 0 && i < total; i += direction) {
      if (this.getActiveNotesForStep(i).length > 0) {
        return i;
      }
    }
    return -1;
  }

  restartLesson() {
    const firstIdx = this.findNextPlayableStepIndex(0, 1);
    this.currentStepIndex = firstIdx !== -1 ? firstIdx : 0;
    this.satisfiedMidis.clear();
    this.correctHits = 0;
    this.wrongHits = 0;
    this.isFinished = false;
    this.dom.completionBanner.hidden = true;
    this.syncLessonUI();
  }

  jumpToStep(stepIndex) {
    const playable = this.findNextPlayableStepIndex(stepIndex, 1);
    if (playable === -1) return;
    this.currentStepIndex = playable;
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
    const nextIdx = this.findNextPlayableStepIndex(this.currentStepIndex + delta, delta >= 0 ? 1 : -1);
    if (nextIdx !== -1) {
      this.currentStepIndex = nextIdx;
      this.satisfiedMidis.clear();
      this.isFinished = false;
      this.dom.completionBanner.hidden = true;
      this.syncLessonUI();
    }
  }

  handleNoteOn(midi, velocity = 90, source = 'screen', deviceName = 'Obrazovka') {
    this.keyboard.setKeyPressed(midi, true);
    this.audio.noteOn(midi, velocity, source);

    const info = midiToNoteInfo(midi);
    const srcLabel = source === 'midi' ? deviceName : 'Dotyk / myš';
    this.dom.midiLastEvent.textContent = `${info.name} (MIDI ${midi}) • síla úhozu ${velocity} • zdroj: ${srcLabel}`;

    if (this.mode !== 'wait' || this.isFinished) {
      return;
    }

    const targets = this.getActiveNotesForStep(this.currentStepIndex);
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
    const nextIdx = this.findNextPlayableStepIndex(this.currentStepIndex + 1, 1);
    this.satisfiedMidis.clear();

    if (nextIdx === -1) {
      // Lesson finished!
      this.isFinished = true;
      this.keyboard.updateLessonHighlights({
        currentTargets: [],
        nextTargets: [],
        satisfiedMidis: this.satisfiedMidis,
      });
      this.updateMetricsUI(true);
      const accuracy = this.computeAccuracy();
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

    const pct = completed
      ? 100
      : Math.round((this.currentStepIndex / Math.max(1, steps.length)) * 100);
    this.dom.progressFill.style.width = `${pct}%`;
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

  syncLessonUI() {
    this.staff.setCurrentStep(this.currentStepIndex);
    this.updateMetricsUI(this.isFinished);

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

    this.dom.promptNowLabel.textContent = 'Teď zmáčkni:';
    this.dom.nextPromptGroup.hidden = false;

    const currentTargets = this.isFinished ? [] : this.getActiveNotesForStep(this.currentStepIndex);
    const nextPlayableIdx = this.findNextPlayableStepIndex(this.currentStepIndex + 1, 1);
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
