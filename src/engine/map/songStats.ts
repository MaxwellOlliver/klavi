import type { CompiledChart } from './compile';

/** Difficulty shown in song select, 1 (easiest) … 5. */
export type Difficulty = 1 | 2 | 3 | 4 | 5;

/** Notes per second (of the part the player plays) where each difficulty step starts. */
const DIFFICULTY_STEPS = [1.5, 2.5, 4, 6] as const;

/**
 * A rough difficulty for the player's part: how many notes per second it asks
 * for, between its first and last note, at 100% speed. Chords count every
 * note. It's an estimate for browsing, not a game rule.
 */
export function estimateDifficulty(chart: CompiledChart): Difficulty {
  const notes = chart.player;
  if (notes.length < 2) return 1;
  const spanS = Math.max(1, (notes[notes.length - 1]!.timeMs - notes[0]!.timeMs) / 1000);
  const perSecond = notes.length / spanS;
  let level = 1;
  for (const step of DIFFICULTY_STEPS) if (perSecond >= step) level++;
  return level as Difficulty;
}

/** Where a song preview starts (song ms): just before the first note, so it doesn't open with silence. */
export function previewStartMs(chart: CompiledChart): number {
  const first = chart.notes[0];
  return first ? Math.max(0, first.timeMs - 250) : 0;
}
