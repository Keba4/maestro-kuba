/**
 * Web MIDI Engine tailored for Yamaha P-45 ("Digital Piano") & Chrome on Android.
 * Handles Note On, Note Off (including 0x90 velocity 0), hot-plugging, and ignores
 * Yamaha 0xFE Active Sensing messages.
 */
export class MidiController {
  constructor({ onNoteOn, onNoteOff, onStateChange }) {
    this.onNoteOn = onNoteOn;
    this.onNoteOff = onNoteOff;
    this.onStateChange = onStateChange;
    this.midiAccess = null;
    this.status = 'idle'; // 'idle' | 'connected' | 'waiting' | 'unsupported' | 'denied'
    this.devices = [];
  }

  async init() {
    if (!navigator.requestMIDIAccess) {
      this.status = 'unsupported';
      this.devices = [];
      this.notifyState();
      return;
    }

    try {
      this.midiAccess = await navigator.requestMIDIAccess({ sysex: false });
      this.midiAccess.onstatechange = () => this.refreshInputs();
      this.refreshInputs();
    } catch (err) {
      console.warn('Web MIDI access denied or unavailable:', err);
      this.status = 'denied';
      this.devices = [];
      this.notifyState();
    }
  }

  refreshInputs() {
    if (!this.midiAccess) return;

    const connectedDevices = [];
    for (const input of this.midiAccess.inputs.values()) {
      if (input.state === 'connected') {
        input.onmidimessage = (event) => this.handleMidiMessage(event, input);
        connectedDevices.push({
          id: input.id,
          name: input.name || 'USB MIDI Piano',
          manufacturer: input.manufacturer || '',
        });
      } else {
        input.onmidimessage = null;
      }
    }

    this.devices = connectedDevices;
    this.status = connectedDevices.length > 0 ? 'connected' : 'waiting';
    this.notifyState();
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
      return 'MIDI nepodporováno (použij Chrome)';
    }
    if (this.status === 'denied') {
      return 'Povol přístup k MIDI';
    }
    if (this.status === 'connected' && this.devices.length > 0) {
      const primary = this.devices[0].name;
      if (/yamaha|p-45|digital piano/i.test(primary)) {
        return `Yamaha P-45 připojeno`;
      }
      return `${primary} připojeno`;
    }
    return 'Čekám na USB piano…';
  }

  notifyState() {
    this.onStateChange?.({
      status: this.status,
      devices: this.devices,
      label: this.getFriendlyLabel(),
    });
  }
}
