import { STANDARD_KEY_COUNTS } from '../engine/range/keyRange';

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/** 60 → "C4" (scientific pitch notation, middle C = C4). */
export function noteName(midi: number): string {
  return `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/** "C2–C7" */
export const rangeName = (range: { low: number; high: number }): string => `${noteName(range.low)}–${noteName(range.high)}`;

/** Smallest common keyboard that covers `span` keys (ignoring where its range starts). */
export function smallestKeyboardFor(span: number): number | null {
  return STANDARD_KEY_COUNTS.find((size) => size >= span) ?? null;
}

/** "down 1 octave", "up 2 octaves" */
export function octaveShiftName(octaves: number): string {
  const n = Math.abs(octaves);
  return `${octaves < 0 ? 'down' : 'up'} ${n} octave${n === 1 ? '' : 's'}`;
}
