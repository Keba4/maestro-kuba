import { DEMO_SONGS } from './songs.js?v=6';
import { computeKeyboardRange, midiToNoteInfo } from './music.js?v=6';
import { PianoAudio } from './audio.js?v=6';
import { MidiController } from './midi.js?v=6';
import { PianoKeyboard } from './piano.js?v=6';
import { StaffRenderer } from './staff.js?v=6';
import { parseMusicXmlFile } from './musicxml.js?v=6';
import {
  loadCustomSongs,
  saveCustomSong,
  deleteCustomSong,
  getLastSelectedSongId,
  setLastSelectedSongId,
} from './storage.js?v=6';

class MaestroKubaApp {
  constructor() {
    this.demoSongs = DEMO_SONGS;
    this.customSongs = [];
    this.songs = [...this.demoSongs];
    this.currentSong = this.songs[0];

    this.mode = 'wait'; // 'wait' | 'free'
    this.handFilter = 'both'; // 'both' | 'right' | 'left'
    this.full88Keys = false;
    this.showLabels = true;
    this.showNoteHints = true;

    // Hardware-Clocked Lookahead Playback + 60 FPS Visual Sync State
    this.isPlaying = false;
    this.tempoFactor = 1.0;
    this.schedulerTimer = null;
    this.visualRafId = null;
    this.schedulerNextStepIndex = 0;
    this.schedulerNextTime = 0;
    this.schedulerIteration = 0;
    this.schedulerFinished = false;
    this.playbackEndTime = null;
    this.scheduledSteps = []; // { stepIndex, startTime, endTime, iteration }
    this.visualActiveNotes = []; // { midi, startTime, endTime }
    this.playbackPressedMidis = new Set();
    this.lastVisualStepIndex = -1;
    this.isScrubbing = false;
    this.wasPlayingBeforeScrub = false;
    this.toastTimer = null;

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
      xmlFileInput: document.getElementById('xml-file-input'),
      btnUploadXml: document.getElementById('btn-upload-xml'),
      btnDeleteSong: document.getElementById('btn-delete-song'),
      dropOverlay: document.getElementById('drop-overlay'),
      appToast: document.getElementById('app-toast'),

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
      btnToggleNoteHints: document.getElementById('btn-toggle-note-hints'),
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

      // Slim Song Scrubber
      songScrubber: document.getElementById('song-scrubber'),
      scrubberCurrent: document.getElementById('scrubber-current'),
      scrubberTotal: document.getElementById('scrubber-total'),
      scrubberProgressFill: document.getElementById('scrubber-progress-fill'),
      scrubberLoopRange: document.getElementById('scrubber-loop-range'),

      staffSvg: document.getElementById('staff-svg'),
      pianoContainer: document.getElementById('piano-keys'),

      midiModal: document.getElementById('midi-modal'),
      btnCloseMidiModal: document.getElementById('btn-close-midi-modal'),
      btnDoneMidiModal: document.getElementById('btn-done-midi-modal'),
      btnRetryMidi: document.getElementById('btn-retry-midi'),
      btnToggleMidiOut: document.getElementById('btn-toggle-midi-out'),
      btnToggleMidiAudio: document.getElementById('btn-toggle-midi-audio'),
      midiDeviceList: document.getElementById('midi-device-list'),
      midiLastEvent: document.getElementById('midi-last-event'),
      pianoSampleStatus: document.getElementById('piano-sample-status'),
    };

    this.audio = new PianoAudio({
      onLoadChange: ({ loaded, total, ready }) => {
        if (this.dom.pianoSampleStatus) {
          this.dom.pianoSampleStatus.textContent =
            loaded >= total
              ? `Koncertní křídlo Yamaha C5 připraveno (${loaded}/${total} vzorků)`
              : ready
              ? `Koncertní křídlo Yamaha C5 aktivní (načítám okraje ${loaded}/${total}…)`
              : `Načítám křídlo Yamaha C5 (${loaded}/${total})…`;
        }
      },
    });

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

  async init() {
    this.bindUIEvents();
    this.bindDragAndDrop();

    this.rebuildSongDropdown();
    this.loadSong(this.songs[0].id, false);
    this.midi.init();

    const savedCustom = await loadCustomSongs();
    if (savedCustom.length > 0) {
      this.customSongs = savedCustom;
      this.rebuildSongDropdown();
    }

    const lastId = getLastSelectedSongId();
    if (lastId && this.songs.some((s) => s.id === lastId)) {
      this.loadSong(lastId, false);
    }

    window.addEventListener('resize', () => {
      this.staff.renderSong(
        this.currentSong.steps,
        this.handFilter,
        this.loop,
        this.currentSong.timeSignature
      );
      this.staff.setCurrentStep(this.currentStepIndex, false);
    });
  }

  rebuildSongDropdown(selectedId = this.currentSong?.id) {
    this.songs = [...this.customSongs, ...this.demoSongs];
    this.dom.songSelect.innerHTML = '';

    if (this.customSongs.length > 0) {
      const customGroup = document.createElement('optgroup');
      customGroup.label = 'Moje skladby (MusicXML)';
      for (const song of this.customSongs) {
        const opt = document.createElement('option');
        opt.value = song.id;
        opt.textContent = `★ ${song.title}`;
        if (song.id === selectedId) opt.selected = true;
        customGroup.appendChild(opt);
      }
      this.dom.songSelect.appendChild(customGroup);

      const demoGroup = document.createElement('optgroup');
      demoGroup.label = 'Ukázkové skladby';
      for (const song of this.demoSongs) {
        const opt = document.createElement('option');
        opt.value = song.id;
        opt.textContent = song.title;
        if (song.id === selectedId) opt.selected = true;
        demoGroup.appendChild(opt);
      }
      this.dom.songSelect.appendChild(demoGroup);
    } else {
      for (const song of this.demoSongs) {
        const opt = document.createElement('option');
        opt.value = song.id;
        opt.textContent = song.title;
        if (song.id === selectedId) opt.selected = true;
        this.dom.songSelect.appendChild(opt);
      }
    }
  }

  showToast(message, isError = false, durationMs = 4200) {
    if (!this.dom.appToast) return;
    clearTimeout(this.toastTimer);
    this.dom.appToast.textContent = message;
    this.dom.appToast.classList.toggle('is-error', isError);
    this.dom.appToast.hidden = false;
    this.toastTimer = setTimeout(() => {
      this.dom.appToast.hidden = true;
    }, durationMs);
  }

  async handleUploadedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    let lastImportedSong = null;
    let importedCount = 0;

    for (const file of files) {
      try {
        const parsedSong = await parseMusicXmlFile(file);
        const savedSong = await saveCustomSong(parsedSong);
        this.customSongs = [
          savedSong,
          ...this.customSongs.filter((s) => s.id !== savedSong.id),
        ];
        lastImportedSong = savedSong;
        importedCount += 1;
      } catch (err) {
        console.error('MusicXML import error:', err);
        this.showToast(`Chyba při nahrávání (${file.name}): ${err.message || err}`, true, 5600);
      }
    }

    if (lastImportedSong) {
      this.rebuildSongDropdown(lastImportedSong.id);
      this.loadSong(lastImportedSong.id);
      const totalMeasures =
        lastImportedSong.steps[lastImportedSong.steps.length - 1]?.measure || 1;
      if (importedCount === 1) {
        this.showToast(
          `✓ Nahrána skladba: ${lastImportedSong.title} (${totalMeasures} taktů, ${lastImportedSong.steps.length} kroků)`
        );
      } else {
        this.showToast(`✓ Nahráno ${importedCount} skladeb do tvé knihovny.`);
      }
    }
  }

  async handleDeleteCurrentSong() {
    if (!this.currentSong?.isCustom) return;
    const removedTitle = this.currentSong.title;
    const removedId = this.currentSong.id;

    await deleteCustomSong(removedId);
    this.customSongs = this.customSongs.filter((s) => s.id !== removedId);
    const nextSong = this.customSongs[0] || this.demoSongs[0];
    this.rebuildSongDropdown(nextSong.id);
    this.loadSong(nextSong.id);
    this.showToast(`Skladba „${removedTitle}“ byla odebrána z knihovny.`);
  }

  bindDragAndDrop() {
    let dragDepth = 0;

    window.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      dragDepth += 1;
      if (this.dom.dropOverlay) this.dom.dropOverlay.hidden = false;
    });

    window.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
    });

    window.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0 && this.dom.dropOverlay) {
        this.dom.dropOverlay.hidden = true;
      }
    });

    window.addEventListener('drop', (e) => {
      dragDepth = 0;
      if (this.dom.dropOverlay) this.dom.dropOverlay.hidden = true;
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      this.handleUploadedFiles(e.dataTransfer.files);
    });
  }

  bindUIEvents() {
    this.dom.songSelect.addEventListener('change', (e) => {
      this.loadSong(e.target.value);
    });

    this.dom.btnUploadXml.addEventListener('click', () => {
      this.dom.xmlFileInput.value = '';
      this.dom.xmlFileInput.click();
    });

    this.dom.xmlFileInput.addEventListener('change', (e) => {
      if (e.target.files?.length) {
        this.handleUploadedFiles(e.target.files);
      }
    });

    if (this.dom.btnDeleteSong) {
      this.dom.btnDeleteSong.addEventListener('click', () => {
        this.handleDeleteCurrentSong();
      });
    }

    this.dom.btnPlay.addEventListener('click', () => this.togglePlayback());
    this.dom.tempoSelect.addEventListener('change', (e) => {
      this.tempoFactor = Number(e.target.value) || 1.0;
      if (this.isPlaying) {
        const resumeStep = this.currentStepIndex;
        this.stopPlayback();
        this.currentStepIndex = resumeStep;
        this.startPlayback();
      }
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

    // Slim Song Scrubber Events
    if (this.dom.songScrubber) {
      const beginScrub = () => {
        if (this.isScrubbing) return;
        this.isScrubbing = true;
        this.wasPlayingBeforeScrub = this.isPlaying;
        if (this.isPlaying) {
          this.stopPlayback();
        }
        this.staff.setContinuousPlaybackMode(true);
      };

      const commitScrub = () => {
        if (!this.isScrubbing) return;
        this.isScrubbing = false;
        this.staff.setContinuousPlaybackMode(false);

        const resume = this.wasPlayingBeforeScrub;
        this.wasPlayingBeforeScrub = false;

        if (!resume) {
          const { maxStep } = this.getActiveBounds();
          const forward = this.findNextPlayableStepIndex(this.currentStepIndex, 1, maxStep);
          const backward = this.findNextPlayableStepIndex(this.currentStepIndex, -1, maxStep);
          if (forward !== -1) this.currentStepIndex = forward;
          else if (backward !== -1) this.currentStepIndex = backward;
          this.syncLessonUI(true);
        } else {
          this.startPlayback();
        }
      };

      this.dom.songScrubber.addEventListener('pointerdown', beginScrub);
      this.dom.songScrubber.addEventListener('input', (e) => {
        if (!this.isScrubbing && this.isPlaying) {
          beginScrub();
        }
        const maxIdx = Math.max(0, this.currentSong.steps.length - 1);
        const targetIdx = Math.min(maxIdx, Math.max(0, Number(e.target.value) || 0));

        if (
          this.loop.enabled &&
          (targetIdx < this.loop.startStep || targetIdx > this.loop.endStep)
        ) {
          this.loop.enabled = false;
          this.staff.updateLoopState(this.loop);
        }

        this.currentStepIndex = targetIdx;
        this.satisfiedMidis.clear();
        this.isFinished = false;
        this.dom.completionBanner.hidden = true;
        this.syncLessonUI(true);
      });
      this.dom.songScrubber.addEventListener('change', commitScrub);
      this.dom.songScrubber.addEventListener('pointerup', commitScrub);
      this.dom.songScrubber.addEventListener('pointercancel', commitScrub);
    }

    if (this.dom.btnToggleNoteHints) {
      this.dom.btnToggleNoteHints.addEventListener('click', () => {
        this.showNoteHints = !this.showNoteHints;
        this.dom.btnToggleNoteHints.classList.toggle('is-active', this.showNoteHints);
        this.staff.setShowNoteHints(this.showNoteHints);
      });
    }

    this.dom.btnToggleLabels.addEventListener('click', () => {
      this.showLabels = !this.showLabels;
      this.dom.btnToggleLabels.classList.toggle('is-active', this.showLabels);
      this.keyboard.setShowLabels(this.showLabels);
    });

    this.dom.btnToggleRange.addEventListener('click', () => {
      this.full88Keys = !this.full88Keys;
      this.dom.btnToggleRange.classList.toggle('is-active', this.full88Keys);
      this.dom.btnToggleRange.textContent = this.full88Keys ? 'Rozsah' : '88 kl.';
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

    if (this.dom.btnToggleMidiOut) {
      this.dom.btnToggleMidiOut.addEventListener('click', () => {
        this.midi.sendPlaybackToPiano = !this.midi.sendPlaybackToPiano;
        this.dom.btnToggleMidiOut.classList.toggle('is-active', this.midi.sendPlaybackToPiano);
        this.dom.btnToggleMidiOut.textContent = `Přehrávat ukázku do piana přes USB: ${
          this.midi.sendPlaybackToPiano ? 'ZAP' : 'VYP'
        }`;
      });
    }

    this.dom.btnToggleMidiAudio.addEventListener('click', () => {
      this.audio.playOnMidiInput = !this.audio.playOnMidiInput;
      this.dom.btnToggleMidiAudio.classList.toggle('is-active', this.audio.playOnMidiInput);
      this.dom.btnToggleMidiAudio.textContent = `Zvuk z tabletu i při mačkání USB MIDI: ${
        this.audio.playOnMidiInput ? 'ZAP' : 'VYP'
      }`;
    });
  }

  loadSong(songId, persistSelection = true) {
    const found = this.songs.find((s) => s.id === songId);
    if (!found) return;
    this.stopPlayback();
    this.currentSong = found;
    this.dom.songSelect.value = found.id;

    if (this.dom.btnDeleteSong) {
      this.dom.btnDeleteSong.hidden = !found.isCustom;
    }

    if (persistSelection) {
      setLastSelectedSongId(found.id);
    }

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

    if (this.dom.songScrubber) {
      const maxIdx = Math.max(1, this.currentSong.steps.length - 1);
      this.dom.songScrubber.max = String(maxIdx);
      this.dom.songScrubber.value = '0';
      const totalM = measures[measures.length - 1] || 1;
      if (this.dom.scrubberTotal) {
        const suffix = totalM === 1 ? 'takt' : totalM <= 4 ? 'takty' : 'taktů';
        this.dom.scrubberTotal.textContent = `${totalM} ${suffix}`;
      }
    }

    this.populateMeasureSelects(measures, measures[0], defaultToMeasure);
    this.refreshKeyboardRange();
    this.staff.renderSong(
      this.currentSong.steps,
      this.handFilter,
      this.loop,
      this.currentSong.timeSignature
    );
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
  // Hardware-Clocked Lookahead Playback + 60 FPS Audio-Locked Visual Sync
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

    const now = this.audio.getCurrentTime();
    this.isPlaying = true;
    this.schedulerNextStepIndex = this.currentStepIndex;
    this.schedulerNextTime = now + 0.045;
    this.schedulerIteration = this.loop.iterations;
    this.schedulerFinished = false;
    this.playbackEndTime = null;
    this.scheduledSteps = [];
    this.visualActiveNotes = [];
    this.lastVisualStepIndex = -1;

    this.staff.setContinuousPlaybackMode(true);
    this.updatePlayButtonUI();

    // Schedule first batch immediately, then look ahead every 25ms
    this.runAudioLookahead();
    this.schedulerTimer = setInterval(() => this.runAudioLookahead(), 25);

    // Start 60 FPS visual loop locked directly to AudioContext.currentTime
    const loopFrame = () => {
      if (!this.isPlaying) return;
      this.runVisualSyncFrame();
      if (this.isPlaying) {
        this.visualRafId = requestAnimationFrame(loopFrame);
      }
    };
    this.visualRafId = requestAnimationFrame(loopFrame);
  }

  runAudioLookahead() {
    if (!this.isPlaying || this.schedulerFinished) return;

    const now = this.audio.getCurrentTime();
    const lookaheadSec = 0.14;
    const { minStep, maxStep } = this.getActiveBounds();
    const bpm = this.currentSong.bpm || 96;
    const secPerBeat = 60 / (bpm * this.tempoFactor);
    const routeToHardwarePiano = Boolean(this.midi.hasActivePianoOutput?.());

    // Guard against long background tab suspension: catch clock up instead of scheduling a burst
    if (this.schedulerNextTime < now - 0.25) {
      this.schedulerNextTime = now + 0.03;
    }

    while (this.schedulerNextTime < now + lookaheadSec) {
      if (this.schedulerNextStepIndex > maxStep) {
        if (this.loop.enabled) {
          this.schedulerIteration += 1;
          this.schedulerNextStepIndex = minStep;
        } else {
          this.playbackEndTime = this.schedulerNextTime;
          this.schedulerFinished = true;
          break;
        }
      }

      const stepIdx = this.schedulerNextStepIndex;
      const step = this.currentSong.steps[stepIdx];
      if (!step) {
        this.playbackEndTime = this.schedulerNextTime;
        this.schedulerFinished = true;
        break;
      }

      const stepBeats = step.beats || 1;
      const stepDurSec = Math.max(0.045, stepBeats * secPerBeat);
      const startTime = this.schedulerNextTime;
      const endTime = startTime + stepDurSec;

      this.scheduledSteps.push({
        stepIndex: stepIdx,
        startTime,
        endTime,
        iteration: this.schedulerIteration,
      });

      const activeNotes = this.getActiveNotesForStep(stepIdx);
      const perfNow = routeToHardwarePiano ? performance.now() : 0;

      for (const note of activeNotes) {
        const noteBeats = note.beats ?? stepBeats;
        const noteDurSec = Math.max(0.055, noteBeats * secPerBeat * 0.9);
        const velocity = note.hand === 'left' ? 74 : 92;

        if (routeToHardwarePiano) {
          const perfStart = perfNow + Math.max(0, (startTime - now) * 1000);
          this.midi.sendNoteOn?.(note.midi, velocity, perfStart);
          this.midi.sendNoteOff?.(note.midi, perfStart + noteDurSec * 1000);
        } else {
          this.audio.scheduleNote(note.midi, velocity, startTime, noteDurSec);
        }

        this.visualActiveNotes.push({
          midi: note.midi,
          startTime,
          endTime: startTime + noteDurSec,
        });
      }

      this.schedulerNextTime = endTime;
      this.schedulerNextStepIndex += 1;
    }
  }

  runVisualSyncFrame() {
    if (!this.isPlaying) return;

    const now = this.audio.getCurrentTime();

    // Check natural completion of non-looped song
    if (this.schedulerFinished && this.playbackEndTime !== null && now >= this.playbackEndTime) {
      const { minStep } = this.getActiveBounds();
      this.stopPlayback();
      this.dom.completionTitle.textContent = 'Ukázka přehrána!';
      this.dom.completionSummary.textContent = 'Teď to zkus zahrát sám v režimu Čekat.';
      this.dom.completionBanner.hidden = false;
      this.currentStepIndex = minStep;
      this.syncLessonUI();
      return;
    }

    // Prune past step windows while keeping current/latest
    while (this.scheduledSteps.length > 1 && this.scheduledSteps[0].endTime <= now) {
      this.scheduledSteps.shift();
    }

    const activeWin = this.scheduledSteps[0];
    if (activeWin) {
      const dur = Math.max(0.01, activeWin.endTime - activeWin.startTime);
      const fraction = now <= activeWin.startTime ? 0 : Math.min(1, (now - activeWin.startTime) / dur);

      // Smooth 60 FPS continuous scroll locked directly to AudioContext.currentTime
      this.staff.setPlaybackScroll(activeWin.stepIndex, fraction);

      // Only update HUD chips, metrics & target highlights when step actually transitions!
      if (activeWin.stepIndex !== this.lastVisualStepIndex) {
        this.currentStepIndex = activeWin.stepIndex;
        this.loop.iterations = activeWin.iteration;
        this.lastVisualStepIndex = activeWin.stepIndex;
        this.syncPlaybackStepHUD();
      }
    }

    // Sync visually depressed piano keys to currently sounding notes at exact audio clock time
    const desiredPressed = new Set();
    let writeIdx = 0;
    for (let i = 0; i < this.visualActiveNotes.length; i++) {
      const n = this.visualActiveNotes[i];
      if (n.endTime > now) {
        this.visualActiveNotes[writeIdx++] = n;
        if (n.startTime <= now) {
          desiredPressed.add(n.midi);
        }
      }
    }
    this.visualActiveNotes.length = writeIdx;

    for (const midi of this.playbackPressedMidis) {
      if (!desiredPressed.has(midi)) {
        this.keyboard.setKeyPressed(midi, false);
        this.playbackPressedMidis.delete(midi);
      }
    }
    for (const midi of desiredPressed) {
      if (!this.playbackPressedMidis.has(midi)) {
        this.keyboard.setKeyPressed(midi, true);
        this.playbackPressedMidis.add(midi);
      }
    }
  }

  syncPlaybackStepHUD() {
    this.updateMetricsUI(false);
    this.updateLoopToolbarUI();

    const { minStep, maxStep } = this.getActiveBounds();
    const currentTargets = this.getActiveNotesForStep(this.currentStepIndex);

    let nextPlayableIdx = this.findNextPlayableStepIndex(this.currentStepIndex + 1, 1, maxStep);
    if (nextPlayableIdx === -1 && this.loop.enabled) {
      nextPlayableIdx = this.findNextPlayableStepIndex(minStep, 1, maxStep);
    }
    const nextTargets = nextPlayableIdx !== -1 ? this.getActiveNotesForStep(nextPlayableIdx) : [];

    this.dom.promptNowLabel.textContent = 'Přehrávám:';
    this.dom.nextPromptGroup.hidden = false;
    this.renderChips(this.dom.currentTargetChips, currentTargets, false);
    this.renderChips(this.dom.nextTargetChips, nextTargets, true);

    this.keyboard.updateLessonHighlights({
      currentTargets,
      nextTargets,
      satisfiedMidis: this.satisfiedMidis,
    });
  }

  stopPlayback() {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.visualRafId) {
      cancelAnimationFrame(this.visualRafId);
      this.visualRafId = null;
    }

    this.scheduledSteps = [];
    this.visualActiveNotes = [];
    this.schedulerFinished = false;
    this.playbackEndTime = null;
    this.lastVisualStepIndex = -1;

    for (const midi of this.playbackPressedMidis) {
      this.keyboard.setKeyPressed(midi, false);
    }
    this.playbackPressedMidis.clear();
    this.audio.stopAll?.();
    this.midi.stopAllNotes?.();
    this.staff.setContinuousPlaybackMode(false);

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
    const wasPlaying = this.isPlaying;
    if (wasPlaying) this.stopPlayback();

    this.loop.picking = null;
    this.loop.tempA = null;
    this.loop.enabled = !this.loop.enabled;
    this.loop.iterations = 0;

    if (this.loop.enabled) {
      this.jumpIntoActiveBounds();
    }

    this.staff.updateLoopState(this.loop);
    this.syncLessonUI();

    if (wasPlaying) {
      this.startPlayback();
    }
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
    const wasPlaying = this.isPlaying;
    if (wasPlaying) this.stopPlayback();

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

    if (wasPlaying) {
      this.startPlayback();
    }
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
    const wasPlaying = this.isPlaying;
    const resumeStep = this.currentStepIndex;
    if (wasPlaying) this.stopPlayback();

    this.handFilter = hand;
    this.dom.handBoth.classList.toggle('is-active', hand === 'both');
    this.dom.handRight.classList.toggle('is-active', hand === 'right');
    this.dom.handLeft.classList.toggle('is-active', hand === 'left');

    this.satisfiedMidis.clear();
    this.staff.renderSong(
      this.currentSong.steps,
      this.handFilter,
      this.loop,
      this.currentSong.timeSignature
    );

    const { minStep, maxStep } = this.getActiveBounds();
    const clampedStart = Math.min(maxStep, Math.max(minStep, resumeStep));
    if (wasPlaying) {
      this.currentStepIndex = clampedStart;
    } else {
      const validIdx = this.findNextPlayableStepIndex(clampedStart, 1, maxStep);
      const fallbackIdx = this.findNextPlayableStepIndex(minStep, 1, maxStep);
      this.currentStepIndex = validIdx !== -1 ? validIdx : fallbackIdx !== -1 ? fallbackIdx : minStep;
    }

    this.isFinished = false;
    this.dom.completionBanner.hidden = true;
    this.syncLessonUI();

    if (wasPlaying) {
      this.startPlayback();
    }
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
      if (this.loop.enabled) {
        const loopFirst = this.findNextPlayableStepIndex(minStep, 1, maxStep);
        if (loopFirst !== -1) {
          this.loop.iterations += 1;
          this.currentStepIndex = loopFirst;
          this.syncLessonUI();
          return;
        }
      }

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

    // Sync slim song scrubber
    if (this.dom.songScrubber) {
      const maxIdx = Math.max(1, steps.length - 1);
      if (!this.isScrubbing) {
        this.dom.songScrubber.value = String(this.currentStepIndex);
      }
      if (this.dom.scrubberCurrent) {
        this.dom.scrubberCurrent.textContent = `Takt ${currentMeasure}`;
      }
      if (this.dom.scrubberProgressFill) {
        const globalPct = completed
          ? 100
          : Math.min(100, Math.max(0, (this.currentStepIndex / maxIdx) * 100));
        this.dom.scrubberProgressFill.style.width = `${globalPct.toFixed(2)}%`;
      }
    }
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

      if (this.dom.scrubberLoopRange) {
        const maxIdx = Math.max(1, this.currentSong.steps.length - 1);
        const leftPct = (this.loop.startStep / maxIdx) * 100;
        const widthPct = Math.max(1.5, ((this.loop.endStep - this.loop.startStep) / maxIdx) * 100);
        this.dom.scrubberLoopRange.style.left = `${leftPct.toFixed(2)}%`;
        this.dom.scrubberLoopRange.style.width = `${Math.min(100 - leftPct, widthPct).toFixed(2)}%`;
        this.dom.scrubberLoopRange.hidden = false;
      }
    } else {
      this.dom.loopSummaryBadge.hidden = true;
      if (this.dom.scrubberLoopRange) {
        this.dom.scrubberLoopRange.hidden = true;
      }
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

  renderMidiState({ status, devices, hasOutput, label }) {
    this.dom.btnMidiStatus.dataset.status = status;
    this.dom.midiStatusText.textContent = label;

    this.dom.midiDeviceList.innerHTML = '';
    if (devices.length === 0) {
      const li = document.createElement('li');
      li.className = 'device-item';
      li.innerHTML =
        '<span>Žádné USB MIDI piano není připojeno</span><span style="color: var(--text-muted);">Hraje křídlo Yamaha C5 z tabletu/PC</span>';
      this.dom.midiDeviceList.appendChild(li);
    } else {
      for (const dev of devices) {
        const outBadge = hasOutput ? 'Vstup + Výstup (přehrávání do piana)' : 'Připojeno';
        const li = document.createElement('li');
        li.className = 'device-item';
        li.innerHTML = `<span>🎹 ${dev.name}</span><span style="color: hsl(152, 68%, 55%);">${outBadge}</span>`;
        this.dom.midiDeviceList.appendChild(li);
      }
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new MaestroKubaApp();
});
