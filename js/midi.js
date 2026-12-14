/**
 * Bidirectional Web MIDI Engine tailored for Yamaha P-45 ("Digital Piano") & Chrome on Android.
 * - MIDI IN: Handles Note On, Note Off (including 0x90 velocity 0), hot-plugging, and filters 0xFE Active Sensing.
 * - MIDI OUT: Can send Play Mode demo notes back over the USB cable directly to Yamaha P-45's internal speakers!
 */
export class MidiController {
  constructor({ onNoteOn, onNoteOff, onStateChange }) {
    this.onNoteOn = onNoteOn;
    this.onNoteOff = onNoteOff;
    this.onStateChange = onStateChange;
    this.midiAccess = null;
    this.status = 'idle'; // 'idle' | 'connected' | 'waiting' | 'unsupported' | 'denied'
    this.devices = [];
    this.outputs = [];
    this.sendPlaybackToPiano = true;
    this.activeOutNotes = new Set();
  }

  async init() {
    if (!navigator.requestMIDIAccess) {
      this.status = 'unsupported';
      this.devices = [];
      this.outputs = [];
      this.notifyState();
      return;
    }

    try {
      this.midiAccess = await navigator.requestMIDIAccess({ sysex: false });
      this.midiAccess.onstatechange = () => this.refreshDevices();
      this.refreshDevices();
    } catch (err) {
      console.warn('Web MIDI access denied or unavailable:', err);
      this.status = 'denied';
      this.devices = [];
      this.outputs = [];
      this.notifyState();
    }
  }

  isVirtualThroughPort(name = '') {
    return /midi through/i.test(name);
  }

  refreshDevices() {
    if (!this.midiAccess) return;

    const connectedInputs = [];
    for (const input of this.midiAccess.inputs.values()) {
      if (input.state === 'connected' && !this.isVirtualThroughPort(input.name)) {
        input.onmidimessage = (event) => this.handleMidiMessage(event, input);
        connectedInputs.push({
          id: input.id,
          name: input.name || 'USB MIDI Piano',
          manufacturer: input.manufacturer || '',
        });
      } else {
        input.onmidimessage = null;
      }
    }

    const connectedOutputs = [];
    for (const output of this.midiAccess.outputs.values()) {
      if (output.state === 'connected' && !this.isVirtualThroughPort(output.name)) {
        connectedOutputs.push(output);
      }
    }

    this.devices = connectedInputs;
    this.outputs = connectedOutputs;
    this.status = connectedInputs.length > 0 ? 'connected' : 'waiting';
    this.notifyState();
  }

  hasActivePianoOutput() {
    return this.sendPlaybackToPiano && this.outputs.length > 0;
  }

  sendNoteOn(midi, velocity = 86, timestampMs = undefined) {
    if (!this.hasActivePianoOutput()) return false;
    const vel = Math.min(127, Math.max(1, Math.round(velocity)));
    for (const out of this.outputs) {
      try {
        if (typeof timestampMs === 'number') {
          out.send([0x90, midi, vel], timestampMs);
        } else {
          out.send([0x90, midi, vel]);
        }
      } catch {
        // Ignore transient disconnected port errors
      }
    }
    this.activeOutNotes.add(midi);
    return true;
  }

  sendNoteOff(midi, timestampMs = undefined) {
    if (this.outputs.length === 0) return;
    for (const out of this.outputs) {
      try {
        if (typeof timestampMs === 'number') {
          out.send([0x80, midi, 0], timestampMs);
        } else {
          out.send([0x80, midi, 0]);
        }
      } catch {
        // Ignore transient disconnected port errors
      }
    }
    this.activeOutNotes.delete(midi);
  }

  stopAllNotes() {
    if (this.outputs.length === 0) return;
    for (const midi of Array.from(this.activeOutNotes)) {
      this.sendNoteOff(midi);
    }
    for (const out of this.outputs) {
      try {
        // Standard MIDI CC 123: All Notes Off on Channel 1
        out.send([0xb0, 123, 0]);
      } catch {
        // Ignore
      }
    }
    this.activeOutNotes.clear();
  }

  handleMidiMessage(event, input) {
    const data = event.data;
    if (!data || data.length < 1) return;

    const statusByte = data[0];
    // Ignore System Real-Time messages such as Yamaha P-45 Active Sensing (0xFE) or Clock (0xF8)
    if (statusByte >= 0xf0) return;

    if (data.length < 3) return;
    const command = statusByte & 0xf0;
    const midiNote = data[1];
    const velocity = data[2];

    if (command === 0x90 && velocity > 0) {
      this.onNoteOn?.(midiNote, velocity, input?.name || 'USB MIDI');
    } else if (command === 0x80 || (command === 0x90 && velocity === 0)) {
      this.onNoteOff?.(midiNote, input?.name || 'USB MIDI');
    }
  }

  getFriendlyLabel() {
    if (this.status === 'unsupported') {
      return 'MIDI jen v Chrome';
    }
    if (this.status === 'denied') {
      return 'Povol MIDI';
    }
    if (this.status === 'connected' && this.devices.length > 0) {
      const primary = this.devices[0].name;
      if (/yamaha|p-45|digital piano/i.test(primary)) {
        return 'Yamaha P-45';
      }
      return primary;
    }
    return 'Piano (USB)';
  }

  notifyState() {
    this.onStateChange?.({
      status: this.status,
      devices: this.devices,
      hasOutput: this.outputs.length > 0,
      label: this.getFriendlyLabel(),
    });
  }
}
