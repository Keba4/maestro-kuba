import { midiToFrequency } from './music.js';

/**
 * Lightweight Web Audio API warm piano synthesizer.
 * Supports interactive touch/MIDI noteOn/noteOff as well as timed Play Mode playback.
 */
export class PianoAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.playOnMidiInput = false; // Yamaha P-45 plays through its own speakers by default
    this.activeVoices = new Map();
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  noteOn(midi, velocity = 90, source = 'screen') {
    // 'playback' (demo Play button) always plays sound unless user explicitly muted during playback,
    // while 'midi' respects playOnMidiInput so it doesn't double Yamaha P-45 speakers.
    if (source !== 'playback' && !this.enabled) return;
    if (source === 'midi' && !this.playOnMidiInput) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    // Stop previous voice on the same key cleanly
    this.noteOff(midi, true);

    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);
    const velNorm = Math.min(1, Math.max(0.18, velocity / 127));

    const masterGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(5800, freq * 6.5 * (0.6 + velNorm * 0.7)), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 1.9), now + 1.4);

    // Warm layered piano tone (triangle fundamental + soft 2nd & 3rd harmonics)
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.24 * velNorm, now);

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, now);

    const osc3Gain = ctx.createGain();
    osc3Gain.gain.setValueAtTime(0.07 * velNorm, now);

    const peakGain = 0.24 * velNorm;
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(peakGain, now + 0.008);
    masterGain.gain.exponentialRampToValueAtTime(peakGain * 0.42, now + 0.35);
    masterGain.gain.exponentialRampToValueAtTime(0.0008, now + 2.4);

    osc1.connect(filter);
    osc2.connect(osc2Gain).connect(filter);
    osc3.connect(osc3Gain).connect(filter);
    filter.connect(masterGain).connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);

    const stopAt = now + 2.5;
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    osc3.stop(stopAt);

    this.activeVoices.set(midi, {
      masterGain,
      oscillators: [osc1, osc2, osc3],
    });
  }

  noteOff(midi, quick = false) {
    const voice = this.activeVoices.get(midi);
    if (!voice || !this.ctx) return;

    const now = this.ctx.currentTime;
    const release = quick ? 0.03 : 0.16;
    try {
      voice.masterGain.gain.cancelScheduledValues(now);
      voice.masterGain.gain.setValueAtTime(Math.max(0.0001, voice.masterGain.gain.value), now);
      voice.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + release);
      for (const osc of voice.oscillators) {
        osc.stop(now + release + 0.02);
      }
    } catch {
      // Ignore already-stopped oscillators
    }
    this.activeVoices.delete(midi);
  }

  stopAll() {
    for (const midi of Array.from(this.activeVoices.keys())) {
      this.noteOff(midi, true);
    }
  }
}
