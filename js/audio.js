import { midiToFrequency } from './music.js?v=5';

/**
 * High-Performance Multi-Sampled Acoustic Grand Piano Engine (Salamander Grand Piano — Yamaha C5).
 * Optimizations for dense two-hand pieces (e.g. Interstellar) on Android tablets & laptops:
 * - Decodes all 30 studio MP3 samples at the hardware AudioContext native sample rate (zero live resampling)
 * - Removes heavy stereo ConvolverNode & per-note BiquadFilterNode (Salamander C5 already carries real room tone)
 * - Hardware-clocked lookahead scheduling via scheduleNote(midi, vel, startTime, durationSec)
 * - Polyphony voice stealing (max 28 concurrent voices) so dense pedal/arpeggio passages never glitch or lag
 */

const SALAMANDER_SAMPLES = [
  // Prioritize middle register (C2..C6) first so playable octaves decode immediately
  { midi: 60, file: 'C4.mp3' },
  { midi: 63, file: 'Ds4.mp3' },
  { midi: 66, file: 'Fs4.mp3' },
  { midi: 69, file: 'A4.mp3' },
  { midi: 72, file: 'C5.mp3' },
  { midi: 75, file: 'Ds5.mp3' },
  { midi: 57, file: 'A3.mp3' },
  { midi: 54, file: 'Fs3.mp3' },
  { midi: 51, file: 'Ds3.mp3' },
  { midi: 48, file: 'C3.mp3' },
  { midi: 45, file: 'A2.mp3' },
  { midi: 42, file: 'Fs2.mp3' },
  { midi: 39, file: 'Ds2.mp3' },
  { midi: 36, file: 'C2.mp3' },
  { midi: 78, file: 'Fs5.mp3' },
  { midi: 81, file: 'A5.mp3' },
  { midi: 84, file: 'C6.mp3' },
  // Outer bass & treble octaves (A0..A1 and D#6..C8)
  { midi: 33, file: 'A1.mp3' },
  { midi: 30, file: 'Fs1.mp3' },
  { midi: 27, file: 'Ds1.mp3' },
  { midi: 24, file: 'C1.mp3' },
  { midi: 21, file: 'A0.mp3' },
  { midi: 87, file: 'Ds6.mp3' },
  { midi: 90, file: 'Fs6.mp3' },
  { midi: 93, file: 'A6.mp3' },
  { midi: 96, file: 'C7.mp3' },
  { midi: 99, file: 'Ds7.mp3' },
  { midi: 102, file: 'Fs7.mp3' },
  { midi: 105, file: 'A7.mp3' },
  { midi: 108, file: 'C8.mp3' },
];

const MAX_POLYPHONY = 28;

export class PianoAudio {
  constructor({ onLoadChange } = {}) {
    this.ctx = null;
    this.masterOutput = null;
    this.enabled = true;
    this.playOnMidiInput = false;
    this.buffers = new Map(); // sampleMidi -> AudioBuffer
    this.heldVoices = new Map(); // midi -> live interactive voice
    this.activeVoices = new Set(); // all live + scheduled voices for polyphony cap & instant stopAll()
    this.loadedCount = 0;
    this.totalSamples = SALAMANDER_SAMPLES.length;
    this.isReady = false;
    this.onLoadChange = onLoadChange;

    this.initContextSilent();
    this.preloadSamples();
  }

  initContextSilent() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    } catch {
      this.ctx = new AudioCtx();
    }
    this.setupMasterChain();
    return this.ctx;
  }

  ensureContext() {
    this.initContextSilent();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  getCurrentTime() {
    const ctx = this.ensureContext();
    return ctx ? ctx.currentTime : performance.now() / 1000;
  }

  setupMasterChain() {
    const ctx = this.ctx;
    if (!ctx) return;

    // Clean, ultra-low-CPU studio limiter/compressor for rich two-hand chords without clipping
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-9, ctx.currentTime);
    compressor.knee.setValueAtTime(14, ctx.currentTime);
    compressor.ratio.setValueAtTime(3.2, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.18, ctx.currentTime);
    compressor.connect(ctx.destination);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.92, ctx.currentTime);
    masterGain.connect(compressor);

    this.masterOutput = masterGain;
  }

  async preloadSamples() {
    const decodeCtx = this.ctx || this.initContextSilent();
    if (!decodeCtx) return;

    const loadOne = async ({ midi, file }) => {
      try {
        const res = await fetch(`./audio/salamander/${file}`);
        if (!res.ok) return;
        const arrayBuf = await res.arrayBuffer();
        const audioBuf = await decodeCtx.decodeAudioData(arrayBuf);
        this.buffers.set(midi, audioBuf);
        this.loadedCount += 1;
        if (!this.isReady && this.loadedCount >= 10) {
          this.isReady = true;
        }
        this.onLoadChange?.({
          loaded: this.loadedCount,
          total: this.totalSamples,
          ready: this.isReady,
        });
      } catch (err) {
        console.warn(`Failed to load piano sample ${file}:`, err);
      }
    };

    const primaryBatch = SALAMANDER_SAMPLES.slice(0, 17);
    const outerBatch = SALAMANDER_SAMPLES.slice(17);

    await Promise.all(primaryBatch.map(loadOne));
    this.isReady = this.buffers.size > 0;
    this.onLoadChange?.({
      loaded: this.loadedCount,
      total: this.totalSamples,
      ready: this.isReady,
    });

    await Promise.all(outerBatch.map(loadOne));
  }

  findClosestSample(targetMidi) {
    let bestMidi = null;
    let bestDist = Infinity;
    for (const sampleMidi of this.buffers.keys()) {
      const dist = Math.abs(targetMidi - sampleMidi);
      if (dist < bestDist) {
        bestDist = dist;
        bestMidi = sampleMidi;
      }
    }
    if (bestMidi === null) return null;
    return {
      sampleMidi: bestMidi,
      buffer: this.buffers.get(bestMidi),
      semitoneShift: targetMidi - bestMidi,
    };
  }

  enforcePolyphonyCap(now) {
    if (this.activeVoices.size < MAX_POLYPHONY) return;
    // Gently steal the oldest active voice so dense arpeggios never saturate CPU
    const oldest = this.activeVoices.values().next().value;
    if (oldest) {
      this.fadeOutVoice(oldest, now, 0.045);
    }
  }

  fadeOutVoice(voice, atTime, releaseSec = 0.22) {
    if (!voice || !this.ctx) return;
    const now = this.ctx.currentTime;
    const t = Math.max(now, atTime);
    try {
      if (voice.startTime > t + 0.002) {
        // Voice hasn't even started yet — cancel it completely before it ever plays!
        voice.envGain.gain.cancelScheduledValues(now);
        voice.envGain.gain.setValueAtTime(0.0001, now);
        voice.srcNode.stop(now);
        this.activeVoices.delete(voice);
      } else {
        const startVal =
          t > now + 0.01
            ? Math.max(0.0005, voice.velGain || 0.35)
            : Math.max(0.0005, voice.envGain.gain.value || voice.velGain || 0.25);
        voice.envGain.gain.cancelScheduledValues(t);
        voice.envGain.gain.setValueAtTime(startVal, t);
        voice.envGain.gain.exponentialRampToValueAtTime(0.0004, t + releaseSec);
        voice.srcNode.stop(t + releaseSec + 0.025);
        if (t <= now + 0.01) {
          this.activeVoices.delete(voice);
        }
      }
    } catch {
      this.activeVoices.delete(voice);
    }
    if (this.heldVoices.get(voice.midi) === voice) {
      this.heldVoices.delete(voice.midi);
    }
  }

  /**
   * Hardware-clocked playback note scheduling (used by the Lookahead Scheduler in Play Mode).
   * Schedules both attack and acoustic damper release directly on the audio thread — zero setTimeout jitter!
   */
  scheduleNote(midi, velocity = 86, startTime, durationSec = 0.5) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const when = Math.max(ctx.currentTime, startTime);
    this.enforcePolyphonyCap(when);

    // If the same pitch is already held, gently damp it right as the new hammer strikes
    const prevVoice = this.heldVoices.get(midi);
    if (prevVoice && prevVoice.startTime < when - 0.005) {
      this.fadeOutVoice(prevVoice, when, 0.055);
    }

    const closest = this.findClosestSample(midi);
    const velClamped = Math.min(127, Math.max(20, velocity)) / 127;
    const velGain = 0.18 + Math.pow(velClamped, 1.35) * 0.64;
    const holdEnd = when + Math.max(0.06, durationSec);
    const releaseSec = 0.24;

    if (!closest) {
      this.scheduleFallbackSynth(ctx, midi, velGain, when, holdEnd);
      return;
    }

    const srcNode = ctx.createBufferSource();
    srcNode.buffer = closest.buffer;
    srcNode.playbackRate.setValueAtTime(Math.pow(2, closest.semitoneShift / 12), when);

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.0008, when);
    envGain.gain.linearRampToValueAtTime(velGain, when + 0.004);
    envGain.gain.setValueAtTime(velGain, holdEnd);
    envGain.gain.exponentialRampToValueAtTime(0.0004, holdEnd + releaseSec);

    srcNode.connect(envGain);
    envGain.connect(this.masterOutput || ctx.destination);

    srcNode.start(when);
    srcNode.stop(holdEnd + releaseSec + 0.03);

    const voice = { midi, envGain, srcNode, velGain, startTime: when };
    this.activeVoices.add(voice);
    this.heldVoices.set(midi, voice);

    srcNode.onended = () => {
      this.activeVoices.delete(voice);
      if (this.heldVoices.get(midi) === voice) {
        this.heldVoices.delete(midi);
      }
      try {
        srcNode.disconnect();
        envGain.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  scheduleFallbackSynth(ctx, midi, velGain, when, holdEnd) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiToFrequency(midi), when);

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.0008, when);
    envGain.gain.linearRampToValueAtTime(velGain * 0.35, when + 0.008);
    envGain.gain.setValueAtTime(velGain * 0.25, holdEnd);
    envGain.gain.exponentialRampToValueAtTime(0.0005, holdEnd + 0.22);

    osc.connect(envGain).connect(this.masterOutput || ctx.destination);
    osc.start(when);
    osc.stop(holdEnd + 0.25);

    const voice = { midi, envGain, srcNode: osc, startTime: when, stopped: false };
    this.activeVoices.add(voice);
    osc.onended = () => {
      voice.stopped = true;
      this.activeVoices.delete(voice);
    };
  }

  /**
   * Immediate interactive noteOn for touch, mouse, or optional USB MIDI monitor.
   */
  noteOn(midi, velocity = 90, source = 'screen') {
    if (source !== 'playback' && !this.enabled) return;
    if (source === 'midi' && !this.playOnMidiInput) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    this.enforcePolyphonyCap(now);
    this.noteOff(midi, true);

    const closest = this.findClosestSample(midi);
    const velClamped = Math.min(127, Math.max(20, velocity)) / 127;
    const velGain = 0.2 + Math.pow(velClamped, 1.35) * 0.66;

    if (!closest) {
      this.scheduleFallbackSynth(ctx, midi, velGain, now, now + 1.2);
      return;
    }

    const srcNode = ctx.createBufferSource();
    srcNode.buffer = closest.buffer;
    srcNode.playbackRate.setValueAtTime(Math.pow(2, closest.semitoneShift / 12), now);

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.0008, now);
    envGain.gain.linearRampToValueAtTime(velGain, now + 0.004);

    srcNode.connect(envGain);
    envGain.connect(this.masterOutput || ctx.destination);

    srcNode.start(now);

    const voice = { midi, envGain, srcNode, startTime: now, stopped: false };
    this.activeVoices.add(voice);
    this.heldVoices.set(midi, voice);

    srcNode.onended = () => {
      voice.stopped = true;
      this.activeVoices.delete(voice);
      if (this.heldVoices.get(midi) === voice) {
        this.heldVoices.delete(midi);
      }
      try {
        srcNode.disconnect();
        envGain.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  noteOff(midi, restrike = false) {
    const voice = this.heldVoices.get(midi);
    if (!voice || !this.ctx) return;
    this.fadeOutVoice(voice, this.ctx.currentTime, restrike ? 0.06 : 0.24);
  }

  stopAll() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const voice of Array.from(this.activeVoices)) {
      this.fadeOutVoice(voice, now, 0.045);
    }
    this.activeVoices.clear();
    this.heldVoices.clear();
  }
}
