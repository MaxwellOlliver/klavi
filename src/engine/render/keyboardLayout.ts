const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

export const isBlackKey = (note: number) => BLACK_PITCH_CLASSES.has(((note % 12) + 12) % 12);

export interface KeyRect {
  note: number;
  x: number;
  width: number;
  black: boolean;
}

export interface KeyboardLayout {
  low: number;
  high: number;
  whiteWidth: number;
  keys: Map<number, KeyRect>;
}

/** Lowest supported piano key (A0) and highest (C8). */
export const PIANO_LOW = 21;
export const PIANO_HIGH = 108;

/**
 * The keys to draw when the player's keyboard is known: exactly its keys, so
 * every key on screen sits where the physical key is. If the part has notes
 * beyond the keyboard, the display widens to show them too (the renderer
 * marks those keys as not on the keyboard).
 */
export function keyboardDisplayRange(
  keyboard: { low: number; high: number },
  part: { low: number; high: number } | null,
): { low: number; high: number } {
  let low = Math.max(0, Math.min(keyboard.low, part?.low ?? keyboard.low));
  let high = Math.min(127, Math.max(keyboard.high, part?.high ?? keyboard.high));
  // Real keyboards start and end on white keys; a transposed one may not, so round out.
  if (isBlackKey(low)) low--;
  if (isBlackKey(high)) high++;
  return { low, high };
}

/**
 * The keys to draw for a chart: its range widened to whole octaves (C…B) so
 * the keyboard starts and ends on white keys, at least two octaves wide,
 * clamped to a real 88-key piano.
 */
export function displayRange(range: { low: number; high: number }): { low: number; high: number } {
  let low = range.low - (((range.low % 12) + 12) % 12); // down to C
  let high = range.high + (11 - (((range.high % 12) + 12) % 12)); // up to B
  while (high - low + 1 < 24) {
    if (low - 12 >= PIANO_LOW) low -= 12;
    else high += 12;
  }
  low = Math.max(PIANO_LOW, low);
  high = Math.min(PIANO_HIGH, high);
  if (isBlackKey(low)) low--;
  if (isBlackKey(high)) high++;
  return { low, high };
}

/** Geometry for keys low…high (both white) across `width` pixels starting at `x0`. */
export function layoutKeyboard(low: number, high: number, width: number, x0 = 0): KeyboardLayout {
  let whiteCount = 0;
  for (let n = low; n <= high; n++) if (!isBlackKey(n)) whiteCount++;
  const whiteWidth = width / Math.max(1, whiteCount);
  const blackWidth = whiteWidth * 0.6;

  const keys = new Map<number, KeyRect>();
  let whiteIndex = 0;
  for (let n = low; n <= high; n++) {
    if (isBlackKey(n)) {
      // Centred on the boundary between its two white neighbours.
      const boundary = x0 + whiteIndex * whiteWidth;
      keys.set(n, { note: n, x: boundary - blackWidth / 2, width: blackWidth, black: true });
    } else {
      keys.set(n, { note: n, x: x0 + whiteIndex * whiteWidth, width: whiteWidth, black: false });
      whiteIndex++;
    }
  }
  return { low, high, whiteWidth, keys };
}
