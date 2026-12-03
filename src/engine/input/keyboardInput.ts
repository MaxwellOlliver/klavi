import type { InputListener } from './types';

/**
 * Computer-keyboard fallback, by physical key position (KeyboardEvent.code),
 * so it works on any layout:
 *
 *   W E   T Y U   O P        black keys
 *  A S D F G H J K L ; '     white keys, from C
 *
 * Z / X shift an octave down / up. Space holds the sustain pedal.
 */
const CODE_TO_SEMITONE: Readonly<Record<string, number>> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11,
  KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17,
};

const VELOCITY = 90;
const MIN_BASE = 24;
const MAX_BASE = 96;

export class KeyboardInput {
  /** MIDI note of the A key. */
  octaveBase = 60;
  private readonly down = new Map<string, number>();
  private target: Window | null = null;

  constructor(
    private readonly onEvent: InputListener,
    private readonly onOctaveChange: (base: number) => void = () => {},
    /** Space holds the sustain pedal. The editor turns this off: there, Space is play/pause. */
    private readonly spaceSustains = true,
  ) {}

  attach(target: Window): void {
    this.target = target;
    target.addEventListener('keydown', this.handleDown);
    target.addEventListener('keyup', this.handleUp);
    target.addEventListener('blur', this.releaseAll);
  }

  dispose(): void {
    if (!this.target) return;
    this.releaseAll();
    this.target.removeEventListener('keydown', this.handleDown);
    this.target.removeEventListener('keyup', this.handleUp);
    this.target.removeEventListener('blur', this.releaseAll);
    this.target = null;
  }

  private readonly handleDown = (e: KeyboardEvent): void => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;

    if (e.code === 'KeyZ' || e.code === 'KeyX') {
      this.octaveBase = clamp(this.octaveBase + (e.code === 'KeyZ' ? -12 : 12), MIN_BASE, MAX_BASE);
      this.onOctaveChange(this.octaveBase);
      return;
    }
    if (e.code === 'Space') {
      if (!this.spaceSustains) return;
      e.preventDefault();
      this.onEvent({ kind: 'sustain', down: true, perfMs: e.timeStamp, source: 'keyboard' });
      return;
    }
    const semitone = CODE_TO_SEMITONE[e.code];
    if (semitone === undefined || this.down.has(e.code)) return;
    const note = this.octaveBase + semitone;
    this.down.set(e.code, note);
    this.onEvent({ kind: 'noteon', note, velocity: VELOCITY, perfMs: e.timeStamp, source: 'keyboard' });
  };

  private readonly handleUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      if (!this.spaceSustains || isTyping(e.target)) return;
      e.preventDefault(); // keep Space from clicking a focused button
      this.onEvent({ kind: 'sustain', down: false, perfMs: e.timeStamp, source: 'keyboard' });
      return;
    }
    const note = this.down.get(e.code);
    if (note === undefined) return;
    this.down.delete(e.code);
    this.onEvent({ kind: 'noteoff', note, perfMs: e.timeStamp, source: 'keyboard' });
  };

  private readonly releaseAll = (): void => {
    const now = performance.now();
    for (const note of this.down.values()) this.onEvent({ kind: 'noteoff', note, perfMs: now, source: 'keyboard' });
    this.down.clear();
  };
}

const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color']);

/**
 * True when keys should go to a form field instead of the piano and the
 * editor's shortcuts (sliders and checkboxes don't count). A custom select
 * (its trigger, role combobox, or its open list) counts like a native one:
 * Space and letters pick and search its options.
 */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  if (target.closest('[role="combobox"], [role="listbox"]')) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
