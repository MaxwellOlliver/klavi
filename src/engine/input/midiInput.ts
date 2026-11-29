import type { InputEvent, InputListener } from './types';

export interface MidiDeviceInfo {
  /** Stable identity for remembering things about the device (see deviceKey). */
  key: string;
  id: string;
  name: string;
  manufacturer: string;
}

/**
 * Identifies a device across sessions. Port ids aren't guaranteed to stay the
 * same between sessions on every system, so this uses manufacturer and name.
 * Two identical keyboards share a key, which is fine: they have the same range.
 */
export const deviceKey = (name: string, manufacturer: string): string => `${manufacturer}|${name}`;

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const CONTROL_CHANGE = 0xb0;
const SUSTAIN_CC = 64;

/** Parses one MIDI message; ignores channel, system and real-time messages (clock, active sensing). */
export function parseMidiMessage(data: Uint8Array, perfMs: number, device?: string): InputEvent | null {
  if (data.length < 3) return null;
  const status = data[0]!;
  if (status >= 0xf0) return null;
  const command = status & 0xf0;
  const d1 = data[1]!;
  const d2 = data[2]!;

  if (command === NOTE_ON && d2 > 0) return { kind: 'noteon', note: d1, velocity: d2, perfMs, source: 'midi', device };
  // Note-on with velocity 0 is a note-off (running-status keyboards send it).
  if (command === NOTE_OFF || (command === NOTE_ON && d2 === 0)) return { kind: 'noteoff', note: d1, perfMs, source: 'midi', device };
  if (command === CONTROL_CHANGE && d1 === SUSTAIN_CC) return { kind: 'sustain', down: d2 >= 64, perfMs, source: 'midi', device };
  return null;
}

export type MidiStatus = 'unsupported' | 'idle' | 'requesting' | 'ready' | 'denied';

/**
 * Listens to every connected MIDI input and keeps the device list current
 * (hot-plug via statechange).
 */
export class MidiInput {
  private access: MIDIAccess | null = null;

  constructor(
    private readonly onEvent: InputListener,
    private readonly onDevices: (devices: MidiDeviceInfo[]) => void,
  ) {}

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  }

  /** Must run in a secure context (https or localhost). Firefox shows its site-permission prompt here. */
  async connect(): Promise<void> {
    if (!MidiInput.isSupported()) throw new Error('Web MIDI is not supported in this browser.');
    this.access = await navigator.requestMIDIAccess({ sysex: false });
    this.access.addEventListener('statechange', this.bind);
    this.bind();
  }

  dispose(): void {
    if (!this.access) return;
    this.access.removeEventListener('statechange', this.bind);
    this.access.inputs.forEach((input) => {
      input.onmidimessage = null;
    });
    this.access = null;
  }

  private readonly bind = (): void => {
    if (!this.access) return;
    const devices: MidiDeviceInfo[] = [];
    this.access.inputs.forEach((input) => {
      const name = input.name ?? 'MIDI input';
      const manufacturer = input.manufacturer ?? '';
      const key = deviceKey(name, manufacturer);
      input.onmidimessage = (e) => this.handle(e, key); // assigning opens the port
      if (input.state === 'connected') devices.push({ key, id: input.id, name, manufacturer });
    });
    this.onDevices(devices);
  };

  private handle(e: MIDIMessageEvent, device: string): void {
    if (!e.data) return;
    // Judge on the event's own timestamp, never on when we got round to handling it.
    const event = parseMidiMessage(e.data, e.timeStamp, device);
    if (event) this.onEvent(event);
  }
}
