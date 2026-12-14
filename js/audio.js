import { midiToFrequency } from './music.js';

/**
 * Multi-sampled Acoustic Grand Piano Audio Engine (Salamander Grand Piano — Yamaha C5).
 * Preloads and decodes 30 studio MP3 samples across all 88 keys (every minor third,
 * max ±1 semitone pitch shift) with subtle concert-room ambience, natural felt-damper
 * release, polyphonic chord headroom, and instant fallback if clicked during the first ms.
 */

const SALAMANDER_SAMPLES = [
  // Prioritize middle register (C2..C6) first so playable octaves decode in <300ms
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

export class PianoAudio {
  constructor({ onLoadChange } = {}) {
    this.ctx = null;
    this.masterOutput = null;
    this.enabled = true;
    this.playOnMidiInput = false; // Physical Yamaha P-45 uses its own speakers when pressed
    this.buffers = new Map(); // sampleMidi -> AudioBuffer
    this.heldVoices = new Map(); // midi -> voice
    this.loadedCount = 0;
    this.totalSamples = SALAMANDER_SAMPLES.length;
    this.isReady = false;
    this.onLoadChange = onLoadChange;

    this.preloadSamples();
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.setupMasterChain();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  setupMasterChain() {
    const ctx = this.ctx;
    if (!ctx) return;

    // Gentle limiter/compressor so big two-hand chords stay crystal clear without clipping
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-10, ctx.currentTime);
    compressor.knee.setValueAtTime(16, ctx.currentTime);
    compressor.ratio.setValueAtTime(3.5, ctx.currentTime);
    compressor.attack.setValueAtTime(0.004, ctx.currentTime);
    compressor.release.setValueAtTime(0.22, ctx.currentTime);
    compressor.connect(ctx.destination);

    // Dry bus + subtle 13% concert room stereo ambience
    const dryBus = ctx.createGain();
    dryBus.gain.setValueAtTime(0.9, ctx.currentTime);
    dryBus.connect(compressor);

    const mixInput = ctx.createGain();
    mixInput.connect(dryBus);

    try {
      const convolver = ctx.createConvolver();
      convolver.buffer = this.createRoomImpulse(ctx, 1.35, 2.8);
      const wetGain = ctx.createGain();
      wetGain.gain.setValueAtTime(0.14, ctx.currentTime);
      mixInput.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(compressor);
    } catch {
      // Fallback to pure dry bus if convolver creation fails
    }

    this.masterOutput = mixInput;
  }

  createRoomImpulse(ctx, durationSec = 1.3, decay = 2.8) {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const impulse = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        // Early pre-delay of ~12ms + smooth exponential room tail
        const t = i / length;
        const env = i < rate * 0.012 ? (i / (rate * 0.012)) * 0.4 : Math.pow(1 - t, decay);
        data[i] = (Math.random() * 2 - 1) * env * 0.55;
      }
    }
    return impulse;
  }

  async preloadSamples() {
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const decodeCtx = OfflineCtx ? new OfflineCtx(2, 44100, 44100) : null;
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

    // Load prioritized middle register first in parallel, then outer octaves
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

  noteOn(midi, velocity = 90, source = 'screen') {
    if (source !== 'playback' && !this.enabled) return;
    if (source === 'midi' && !this.playOnMidiInput) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    // Smoothly damp any currently held note on the exact same key (75ms re-strike)
    this.noteOff(midi, true);

    const closest = this.findClosestSample(midi);
    if (!closest) {
      this.playFallbackSynth(ctx, midi, velocity);
      return;
    }

    const now = ctx.currentTime;
    const velClamped = Math.min(127, Math.max(20, velocity)) / 127;
    const velGain = 0.2 + Math.pow(velClamped, 1.3) * 0.68;

    const srcNode = ctx.createBufferSource();
    srcNode.buffer = closest.buffer;
    srcNode.playbackRate.setValueAtTime(Math.pow(2, closest.semitoneShift / 12), now);

    // Subtle hammer brightness filter responding to velocity
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cutoff = 3200 + Math.pow(velClamped, 0.9) * 13500;
    filter.frequency.setValueAtTime(Math.min(18000, cutoff), now);

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.001, now);
    envGain.gain.linearRampToValueAtTime(velGain, now + 0.004);

    srcNode.connect(filter);
    filter.connect(envGain);
    envGain.connect(this.masterOutput || ctx.destination);

    srcNode.start(now);

    const voice = { envGain, srcNode };
    this.heldVoices.set(midi, voice);

    srcNode.onended = () => {
      if (this.heldVoices.get(midi) === voice) {
        this.heldVoices.delete(midi);
      }
    };
  }

  playFallbackSynth(ctx, midi, velocity) {
    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const velNorm = Math.min(1, Math.max(0.2, velocity / 127));
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.001, now);
    envGain.gain.linearRampToValueAtTime(0.2 * velNorm, now + 0.008);
    envGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);

    osc.connect(envGain).connect(this.masterOutput || ctx.destination);
    osc.start(now);
    osc.stop(now + 1.45);
    this.heldVoices.set(midi, { envGain, srcNode: osc });
  }

  noteOff(midi, restrike = false) {
    const voice = this.heldVoices.get(midi);
    if (!voice || !this.ctx) return;

    // Realistic acoustic felt-damper release (~260ms normal, ~70ms on rapid repeated key strike)
    const now = this.ctx.currentTime;
    const releaseSec = restrike ? 0.07 : 0.26;
    try {
      voice.envGain.gain.cancelScheduledValues(now);
      voice.envGain.gain.setValueAtTime(Math.max(0.0005, voice.envGain.gain.value), now);
      voice.envGain.gain.exponentialRampToValueAtTime(0.0004, now + releaseSec);
      voice.srcNode.stop(now + releaseSec + 0.03);
    } catch {
      // Ignore if already ended
    }
    this.heldVoices.delete(midi);
  }

  stopAll() {
    for (const midi of Array.from(this.heldVoices.keys())) {
      this.noteOff(midi, true);
    }
  }
}
