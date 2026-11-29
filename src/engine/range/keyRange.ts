/** A span of MIDI notes, both ends included. */
export interface KeyRange {
  low: number;
  high: number;
}

/** Key counts keyboards are commonly sold with. */
export const STANDARD_KEY_COUNTS: readonly number[] = [25, 32, 37, 49, 61, 73, 76, 88];

export const keyCount = (range: KeyRange): number => range.high - range.low + 1;

export const inRange = (note: number, range: KeyRange): boolean => note >= range.low && note <= range.high;

/** The range a keyboard sends after `octaves` presses of its octave button (negative = down). */
export const shiftByOctaves = (range: KeyRange, octaves: number): KeyRange =>
  octaves === 0 ? range : { low: range.low + 12 * octaves, high: range.high + 12 * octaves };

export interface KeyboardSize {
  keys: number;
  /** A size keyboards are sold in. */
  standard: boolean;
  /**
   * When the count isn't standard: a standard size one or two keys larger,
   * i.e. the player probably didn't press the very last key at one end.
   */
  likely: number | null;
}

export function describeKeyboard(range: KeyRange): KeyboardSize {
  const keys = keyCount(range);
  if (STANDARD_KEY_COUNTS.includes(keys)) return { keys, standard: true, likely: null };
  const likely = STANDARD_KEY_COUNTS.find((n) => n > keys && n - keys <= 2) ?? null;
  return { keys, standard: false, likely };
}

export type RangeFit =
  | { kind: 'fits' }
  /** Fits once the keyboard is moved by whole octaves (octave or transpose buttons). Negative = down. */
  | { kind: 'shift'; octaves: number }
  /** The part needs more keys than the keyboard has. */
  | { kind: 'too-wide' }
  /** The keyboard is wide enough, but no whole-octave shift lines it up with the part. */
  | { kind: 'misaligned' };

/** Can a keyboard currently sending `keyboard` play every note in `needed`? */
export function fitRange(needed: KeyRange, keyboard: KeyRange): RangeFit {
  if (needed.low >= keyboard.low && needed.high <= keyboard.high) return { kind: 'fits' };
  if (keyCount(needed) > keyCount(keyboard)) return { kind: 'too-wide' };
  // Shifting by k octaves gives [low + 12k, high + 12k]; it has to cover `needed`.
  const minShift = Math.ceil((needed.high - keyboard.high) / 12);
  const maxShift = Math.floor((needed.low - keyboard.low) / 12);
  if (minShift > maxShift) return { kind: 'misaligned' };
  // Only one direction is needed (both would mean too-wide), so take the smallest move.
  return { kind: 'shift', octaves: minShift > 0 ? minShift : maxShift };
}

/**
 * The octave shift that explains a note the keyboard just sent. Keeps
 * `current` while the note is on the keyboard as currently shifted;
 * otherwise picks the shift nearest to none that puts the note on it.
 *
 * Measured ranges are at least an octave wide (RangeSetup enforces it), so
 * some shift always covers the note.
 */
export function followOctaveShift(measured: KeyRange, current: number, note: number): number {
  if (inRange(note, shiftByOctaves(measured, current))) return current;
  for (let distance = 0; distance <= 10; distance++) {
    if (inRange(note, shiftByOctaves(measured, distance))) return distance;
    if (inRange(note, shiftByOctaves(measured, -distance))) return -distance;
  }
  return current;
}
