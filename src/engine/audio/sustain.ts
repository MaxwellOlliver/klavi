import type { PedalMs } from '../map/pedal';
import type { TimedNote } from './AccompanimentScheduler';

/** Shortest time (song ms) a played-back note rings for, as if the sustain pedal were down. */
export const AUTO_PEDAL_MS = 1200;

/**
 * For maps without a recorded pedal: a note would stop when its key was let
 * go, which sounds choppy when Klavi plays a song back (song select's
 * preview, Studio). This lets each note ring for at least `ringMs`, like a
 * held pedal, but never past the next time the same key is struck. Only how
 * long notes sound changes: notes stay sorted, and a note written longer than
 * `ringMs` keeps its length. Pure, so it can be tested.
 */
export function withAutoPedal(notes: readonly TimedNote[], ringMs = AUTO_PEDAL_MS): TimedNote[] {
  const nextStrike = new Map<number, number>();
  const out: TimedNote[] = new Array<TimedNote>(notes.length);
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i]!;
    const untilNext = (nextStrike.get(n.note) ?? Number.POSITIVE_INFINITY) - n.timeMs;
    out[i] = { ...n, durationMs: Math.max(n.durationMs, Math.min(ringMs, untilNext)) };
    nextStrike.set(n.note, n.timeMs);
  }
  return out;
}

/**
 * The notes as they sound with a recorded pedal (sorted spans in song ms): a
 * key let go while the pedal is down rings on until the pedal comes up, but
 * never past the next strike of the same key, as on a piano. A key let go
 * the moment the pedal goes down isn't caught, so a pedal change on a beat
 * clears the chord that ends there. Only lengths change, and never shorter.
 */
export function withPedal(notes: readonly TimedNote[], pedal: readonly PedalMs[]): TimedNote[] {
  const nextStrike = new Map<number, number>();
  const out: TimedNote[] = new Array<TimedNote>(notes.length);
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i]!;
    const upMs = pedalUpAfter(pedal, n.timeMs + n.durationMs);
    const untilNext = (nextStrike.get(n.note) ?? Number.POSITIVE_INFINITY) - n.timeMs;
    out[i] = { ...n, durationMs: upMs === null ? n.durationMs : Math.max(n.durationMs, Math.min(upMs - n.timeMs, untilNext)) };
    nextStrike.set(n.note, n.timeMs);
  }
  return out;
}

/**
 * How Klavi plays a map back: with its recorded pedal, or with the automatic
 * one when it has none (null).
 */
export function withMapPedal(notes: readonly TimedNote[], pedal: readonly PedalMs[] | null): TimedNote[] {
  return pedal ? withPedal(notes, pedal) : withAutoPedal(notes);
}

/** When the pedal comes up if it's down at `ms` (strictly inside a span), else null. */
function pedalUpAfter(pedal: readonly PedalMs[], ms: number): number | null {
  // Last span starting before ms.
  let lo = 0;
  let hi = pedal.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pedal[mid]!.startMs < ms) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const span = found >= 0 ? pedal[found]! : null;
  return span && ms < span.endMs ? span.endMs : null;
}
