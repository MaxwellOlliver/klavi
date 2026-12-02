import { describe, expect, it } from 'vitest';
import { applyRun, countsAsBest, isBetterRun, type RunRecord } from './bests';

const run = (patch: Partial<RunRecord> = {}): RunRecord => ({
  accuracy: 0.9,
  points: 27000,
  grade: 'A',
  maxCombo: 50,
  total: 100,
  rate: 1,
  practice: false,
  at: 1,
  ...patch,
});

describe('countsAsBest', () => {
  it('takes only full-speed runs without wait mode', () => {
    expect(countsAsBest({ rate: 1, practice: false })).toBe(true);
    expect(countsAsBest({ rate: 1.25, practice: false })).toBe(true);
    expect(countsAsBest({ rate: 0.95, practice: false })).toBe(false);
    expect(countsAsBest({ rate: 1, practice: true })).toBe(false);
  });

  it('accepts 100% reached in 5% steps despite floating-point error', () => {
    let rate = 0.75;
    for (let i = 0; i < 5; i++) rate += 0.05;
    expect(countsAsBest({ rate, practice: false })).toBe(true);
  });
});

describe('isBetterRun', () => {
  it('ranks by accuracy, then points, then combo', () => {
    expect(isBetterRun(run({ accuracy: 0.91 }), run())).toBe(true);
    expect(isBetterRun(run({ accuracy: 0.89, points: 99999 }), run())).toBe(false);
    expect(isBetterRun(run({ points: 27100 }), run())).toBe(true);
    expect(isBetterRun(run({ maxCombo: 51 }), run())).toBe(true);
  });

  it("doesn't call a tie a new best", () => {
    expect(isBetterRun(run(), run())).toBe(false);
  });

  it('beats having no best', () => {
    expect(isBetterRun(run({ accuracy: 0 }), null)).toBe(true);
  });
});

describe('applyRun', () => {
  it('sets the first best and counts the play', () => {
    const { record, newBest } = applyRun(undefined, run());
    expect(newBest).toBe(true);
    expect(record).toEqual({ plays: 1, best: run(), lastPractice: null });
  });

  it('keeps the better best', () => {
    const first = applyRun(undefined, run({ accuracy: 0.95 })).record;
    const worse = applyRun(first, run({ accuracy: 0.8 }));
    expect(worse.newBest).toBe(false);
    expect(worse.record.best?.accuracy).toBe(0.95);
    expect(worse.record.plays).toBe(2);
    const better = applyRun(worse.record, run({ accuracy: 0.97 }));
    expect(better.newBest).toBe(true);
    expect(better.record.best?.accuracy).toBe(0.97);
  });

  it('counts a failed survival run as a play, nothing more', () => {
    const first = applyRun(undefined, run({ accuracy: 0.85 })).record;
    const failed = applyRun(first, run({ accuracy: 0.99, failed: true }));
    expect(failed.newBest).toBe(false);
    expect(failed.record).toEqual({ plays: 2, best: first.best, lastPractice: null });
    expect(countsAsBest({ rate: 1, practice: false, failed: true })).toBe(false);
  });

  it('remembers practice runs without letting them set a best', () => {
    const first = applyRun(undefined, run({ accuracy: 0.85 })).record;
    const practice = applyRun(first, run({ accuracy: 1, rate: 0.75, practice: true }));
    expect(practice.newBest).toBe(false);
    expect(practice.record.best?.accuracy).toBe(0.85);
    expect(practice.record.lastPractice?.rate).toBe(0.75);
    expect(practice.record.plays).toBe(2);
  });
});
