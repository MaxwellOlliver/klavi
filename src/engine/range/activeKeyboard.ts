import type { KlaviState } from '../../state/store';
import { shiftByOctaves, type KeyRange } from './keyRange';

export interface ActiveKeyboard {
  /** deviceKey() of the keyboard. */
  key: string;
  /** Measured range, or null if it was skipped or never measured. */
  measured: KeyRange | null;
  /** Octave shift inferred this session. */
  shift: number;
  /** What the keyboard sends right now (measured range plus shift), or null if unknown. */
  range: KeyRange | null;
}

/**
 * The connected keyboard the game is set up for: the one that played last,
 * or the first connected one. Null when no MIDI keyboard is connected.
 */
export function activeKeyboard(state: Pick<KlaviState, 'midi' | 'keyboards' | 'octaveShift'>): ActiveKeyboard | null {
  const key = state.midi.active;
  if (key === null || !state.midi.devices.some((d) => d.key === key)) return null;
  const measured = state.keyboards[key]?.range ?? null;
  const shift = state.octaveShift[key] ?? 0;
  return { key, measured, shift, range: measured ? shiftByOctaves(measured, shift) : null };
}
