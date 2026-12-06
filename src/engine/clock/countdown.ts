/**
 * The count a paused run gives before it goes on: 3, 2, 1, with a tick on
 * each, over the still playfield, so the player can put their hands back on
 * the keys and see what comes next before the notes move again.
 */

/** Numbers in the count. */
export const COUNT_BEATS = 3;
/** How long each number shows (wall-clock ms, whatever the run's speed). */
export const COUNT_BEAT_MS = 1000;
export const COUNT_MS = COUNT_BEATS * COUNT_BEAT_MS;

/** The number showing `leftMs` before the run goes on (3, 2, 1), or 0 once it has. */
export function countNumber(leftMs: number): number {
  if (!(leftMs > 0)) return 0;
  return Math.min(COUNT_BEATS, Math.ceil(leftMs / COUNT_BEAT_MS));
}

/** How far through its beat the number showing `leftMs` before the end is: 0 as it appears, 1 as the next takes over. */
export function countBeatProgress(leftMs: number): number {
  const number = countNumber(leftMs);
  if (number === 0) return 1;
  return Math.max(0, 1 - (leftMs - (number - 1) * COUNT_BEAT_MS) / COUNT_BEAT_MS);
}
