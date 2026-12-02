import type { TimedNote } from './AccompanimentScheduler';

/** Shortest time (song ms) a played-back note rings for, as if the sustain pedal were down. */
export const AUTO_PEDAL_MS = 1200;

/**
 * Maps don't keep the sustain pedal (it doesn't matter for play), so a note
 * stops when its key was let go, which sounds choppy when Klavi plays a song
 * back (song select's preview, Studio). This lets each note ring for at least
 * `ringMs`, like a held pedal, but never past the next time the same key is
 * struck. Only how long notes sound changes: notes stay sorted, and a note
 * written longer than `ringMs` keeps its length. Pure, so it can be tested.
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
