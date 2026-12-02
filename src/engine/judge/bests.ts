import type { Grade } from './Judge';

/**
 * Personal bests (decided with the user): only real runs set one, meaning
 * 100% speed or faster with wait mode off the whole run. Each song keeps a
 * best per hand choice. Slower and wait-mode runs still count as plays and
 * are remembered as the last practice run.
 */

/** What's kept of a finished run. */
export interface RunRecord {
  accuracy: number;
  points: number;
  grade: Grade;
  maxCombo: number;
  total: number;
  /** Speed it was played at (1 = 100%). */
  rate: number;
  /** Wait mode was on at some point. */
  practice: boolean;
  /** A survival run that ran out of health. */
  failed?: boolean;
  /** When it finished (ms since epoch). */
  at: number;
}

/** A song's history for one hand choice. */
export interface SongRecord {
  /** Finished runs of any kind. */
  plays: number;
  best: RunRecord | null;
  lastPractice: RunRecord | null;
}

/** Speeds are steps of 5%, so allow for floating-point error just below 100%. */
const FULL_SPEED = 1 - 1e-6;

export function countsAsBest(run: Pick<RunRecord, 'rate' | 'practice' | 'failed'>): boolean {
  return !run.practice && !run.failed && run.rate >= FULL_SPEED;
}

/** Higher accuracy wins, then more points, then a longer combo. A tie isn't a new best. */
export function isBetterRun(run: RunRecord, than: RunRecord | null): boolean {
  if (!than) return true;
  if (run.accuracy !== than.accuracy) return run.accuracy > than.accuracy;
  if (run.points !== than.points) return run.points > than.points;
  return run.maxCombo > than.maxCombo;
}

/**
 * The record after one more finished run, and whether that run is a new
 * personal best. A failed survival run counts as a play only: it's neither a
 * best nor the "last practice" run.
 */
export function applyRun(previous: SongRecord | undefined, run: RunRecord): { record: SongRecord; newBest: boolean } {
  const base: SongRecord = previous ?? { plays: 0, best: null, lastPractice: null };
  if (run.failed) return { record: { ...base, plays: base.plays + 1 }, newBest: false };
  if (!countsAsBest(run)) return { record: { ...base, plays: base.plays + 1, lastPractice: run }, newBest: false };
  const newBest = isBetterRun(run, base.best);
  return { record: { ...base, plays: base.plays + 1, best: newBest ? run : base.best }, newBest };
}
