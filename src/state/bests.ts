import { createStore } from 'zustand/vanilla';
import { applyRun, type RunRecord, type SongRecord } from '../engine/judge/bests';
import type { HandSelection } from '../engine/map/compile';
import { klaviStore } from './store';

/**
 * Personal bests and play counts, per song fingerprint and hand choice
 * (rules in engine/judge/bests.ts). Kept in localStorage: it's small.
 * Every finished run is recorded here as it happens, so the engine never
 * has to know about bests.
 */

export interface BestsState {
  records: Record<string, SongRecord>;
  /** The run that just finished, for the results screen. */
  lastRun: { key: string; newBest: boolean; previousBest: RunRecord | null } | null;
}

const BESTS_KEY = 'klavi.bests.v1';

export const recordKey = (fingerprint: string, hands: HandSelection): string => `${fingerprint}:${hands}`;

function loadRecords(): Record<string, SongRecord> {
  try {
    const raw = globalThis.localStorage?.getItem(BESTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (typeof parsed !== 'object' || parsed === null) return {};
    const records: Record<string, SongRecord> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const r = value as Partial<SongRecord> | null;
      if (r && typeof r.plays === 'number') records[key] = { plays: r.plays, best: r.best ?? null, lastPractice: r.lastPractice ?? null };
    }
    return records;
  } catch {
    return {};
  }
}

export const bestsStore = createStore<BestsState>()(() => ({ records: loadRecords(), lastRun: null }));

// A run that reaches the results screen is recorded once (results is a new object per run).
// Auto play isn't the player's run, so it isn't recorded at all.
klaviStore.subscribe((state, prev) => {
  const { results, song } = state;
  if (state.status !== 'finished' || !results || results === prev.results || !song || results.total === 0) return;
  if (results.mode === 'auto') {
    bestsStore.setState({ lastRun: null });
    return;
  }
  const key = recordKey(song.fingerprint, results.hands);
  const run: RunRecord = {
    accuracy: results.accuracy,
    points: results.points,
    grade: results.grade,
    maxCombo: results.maxCombo,
    total: results.total,
    rate: results.rate,
    practice: results.practice,
    ...(results.failed ? { failed: true } : {}),
    at: Date.now(),
  };
  const previous = bestsStore.getState().records[key];
  const { record, newBest } = applyRun(previous, run);
  bestsStore.setState((s) => ({ records: { ...s.records, [key]: record }, lastRun: { key, newBest, previousBest: previous?.best ?? null } }));
});

bestsStore.subscribe((state, prev) => {
  if (state.records === prev.records) return;
  try {
    globalThis.localStorage?.setItem(BESTS_KEY, JSON.stringify(state.records));
  } catch {
    // Storage full or unavailable: bests last for this session.
  }
});
