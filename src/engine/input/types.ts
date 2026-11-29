/**
 * Normalised input from any source. `perfMs` is in the performance.now()
 * timebase. `device` is the sending MIDI device's key (see deviceKey), set
 * for MIDI input only.
 */
export type InputEvent =
  | { kind: 'noteon'; note: number; velocity: number; perfMs: number; source: InputSource; device?: string }
  | { kind: 'noteoff'; note: number; perfMs: number; source: InputSource; device?: string }
  | { kind: 'sustain'; down: boolean; perfMs: number; source: InputSource; device?: string };

export type InputSource = 'midi' | 'keyboard';

export type InputListener = (event: InputEvent) => void;
