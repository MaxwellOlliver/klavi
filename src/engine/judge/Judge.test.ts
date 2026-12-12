import { describe, expect, it } from 'vitest';
import { compileMap } from '../map/compile';
import { bachPreludeDemo } from '../map/demo';
import { DEFAULT_WINDOWS } from './Judge';
import type { KlaviMap, MapEvent } from '../map/types';
import { gradeFor, Judge } from './Judge';

/** 120 bpm, ppq 1000 → 1 tick = 0.5 ms. Notes at 0, 500 ms, and a chord at 1000 ms. */
function chart(events?: MapEvent[]) {
  const map: KlaviMap = {
    formatVersion: 1,
    meta: { title: 'test', license: 'original' },
    ppq: 1000,
    tempo: [{ tick: 0, bpm: 120 }],
    meters: [],
    range: { low: 60, high: 67 },
    parts: [
      {
        id: 'rh',
        name: 'RH',
        defaultRole: 'player',
        hand: 'R',
        instrument: { kind: 'sampled-piano', id: 'p' },
        notes: [
          { tick: 0, note: 60, durationTicks: 500, velocity: 80 },
          { tick: 1000, note: 62, durationTicks: 500, velocity: 80 },
          { tick: 2000, note: 64, durationTicks: 500, velocity: 80 },
          { tick: 2020, note: 67, durationTicks: 500, velocity: 80 }, // 10 ms later: same chord
        ],
      },
    ],
  };
  if (events) map.events = events;
  const compiled = compileMap(map, 'both');
  return { compiled, judge: new Judge(compiled.player, compiled.chordStartMs, DEFAULT_WINDOWS, compiled.events) };
}

describe('Judge', () => {
  it('grades by distance from the note', () => {
    const { judge } = chart();
    expect(judge.press(60, 12)?.judgment).toBe('perfect');
    expect(judge.press(62, 500 - 75)?.judgment).toBe('good');
  });

  it('keeps the combo on early/late hits and breaks it on a miss', () => {
    const { judge } = chart();
    judge.press(60, 130); // meh, late
    judge.press(62, 520); // perfect
    expect(judge.stats.combo).toBe(2);
    const misses = judge.update(1200); // 1000-ms chord window closes at 1140
    expect(misses.map((m) => m.judgment)).toEqual(['miss', 'miss']);
    expect(judge.stats.combo).toBe(0);
    expect(judge.stats.maxCombo).toBe(2);
  });

  it('ignores presses outside every window (no penalty)', () => {
    const { judge } = chart();
    expect(judge.press(60, 400)).toBeNull();
    expect(judge.press(71, 0)).toBeNull();
    expect(judge.stats.extraNotes).toBe(2);
    expect(judge.stats.combo).toBe(0);
    expect(judge.stats.judged).toBe(0);
  });

  it('computes accuracy over judged notes', () => {
    const { judge } = chart();
    judge.press(60, 0); // 300
    judge.press(62, 600); // +100 ms → good, 100
    expect(judge.stats.accuracy).toBeCloseTo(400 / 600, 6);
  });

  it('tracks the pending chord for wait mode', () => {
    const { judge, compiled } = chart();
    expect(compiled.chordStartMs).toEqual([0, 500, 1000]);
    expect(judge.nextPendingChordStart()).toBe(0);
    judge.press(60, 0);
    expect(judge.nextPendingChordStart()).toBe(500);
    judge.press(62, 500);
    expect([...judge.pendingChordNotes(new Set())].sort()).toEqual([64, 67]);
    judge.press(67, 1000);
    expect(judge.nextPendingChordStart()).toBe(1000); // one note of the chord still to play
    judge.press(64, 1000);
    expect(judge.nextPendingChordStart()).toBe(Number.POSITIVE_INFINITY);
    expect(judge.finished).toBe(true);
  });

  it('in wait mode, accepts the pending chord played early, as meh', () => {
    const { judge } = chart();
    expect(judge.press(60, -500)).toBeNull(); // normal play: too early, ignored
    const event = judge.press(60, -500, { waitMode: true });
    expect(event?.judgment).toBe('meh');
    expect(judge.stats.combo).toBe(1);
    expect(judge.press(64, 0, { waitMode: true })).toBeNull(); // not in the pending chord
    expect(judge.nextPendingChordStart()).toBe(500);
  });

  it("with a playable range, doesn't wait for notes outside it and skips them instead of missing", () => {
    const { judge } = chart();
    judge.setPlayableRange({ low: 60, high: 65 }); // 67 (in the last chord) is out of reach
    judge.press(60, 0);
    judge.press(62, 500);
    expect([...judge.pendingChordNotes(new Set())]).toEqual([64]);
    judge.press(64, 1000);
    expect(judge.nextPendingChordStart()).toBe(Number.POSITIVE_INFINITY);

    expect(judge.update(1200)).toEqual([]); // no miss for 67
    expect(judge.stats).toMatchObject({ combo: 3, skipped: 1, total: 3, judged: 3, accuracy: 1 });
    expect(judge.stats.counts.miss).toBe(0);
    expect(judge.finished).toBe(true);
  });

  it('passes over a chord that is entirely out of reach', () => {
    const { judge } = chart();
    judge.setPlayableRange({ low: 62, high: 67 }); // the first note (60) is out of reach
    expect(judge.nextPendingChordStart()).toBe(500);
    expect(judge.update(200)).toEqual([]);
    expect(judge.stats.skipped).toBe(1);
    expect(judge.nextPendingChordStart()).toBe(500);
  });

  it('waits for a note again if it becomes playable before its time passes', () => {
    const { judge } = chart();
    judge.setPlayableRange({ low: 62, high: 67 });
    expect(judge.nextPendingChordStart()).toBe(500);
    judge.setPlayableRange(null); // e.g. octave shift back, or wait mode turned off
    expect(judge.nextPendingChordStart()).toBe(0);
    expect(judge.update(200).map((e) => e.judgment)).toEqual(['miss']); // without a range it's a miss as usual
  });

  it('handles the demo chart end to end with perfect play', () => {
    const compiled = compileMap(bachPreludeDemo(), 'both');
    const judge = new Judge(compiled.player, compiled.chordStartMs);
    for (const n of compiled.player) judge.press(n.note, n.timeMs);
    expect(judge.stats.counts.perfect).toBe(compiled.player.length);
    expect(gradeFor(judge.stats.accuracy, judge.stats.counts.miss)).toBe('SS');
  });
});

describe('Judge with run events', () => {
  // Ticks are half milliseconds: notes at 0 and 500 ms, and the chord at 1000 ms.
  const spotlight: MapEvent = { kind: 'spotlight', tick: 900, durationTicks: 300 }; // 450–600 ms: the note at 500 ms
  const freestyle: MapEvent = { kind: 'freestyle', tick: 1900, durationTicks: 1200 }; // 950–1550 ms: the chord

  it('doubles the score of Spotlight notes, but not the points accuracy comes from', () => {
    const { judge } = chart([spotlight]);
    judge.press(60, 0); // perfect, 300
    judge.press(62, 500); // perfect in the Spotlight, 300 × 2
    expect(judge.stats).toMatchObject({ points: 600, score: 900, accuracy: 1 });
    judge.press(64, 1000 + 75); // good, 100
    expect(judge.stats).toMatchObject({ points: 700, score: 1000 });
  });

  it("doesn't judge Freestyle notes: a press plays one as written, and one never played just passes", () => {
    const { judge } = chart([freestyle]);
    judge.press(60, 0);
    judge.press(62, 500);
    const free = judge.press(64, 1010);
    expect(free).toEqual({ playerIndex: 2, note: 64, judgment: null });
    expect(judge.update(1300)).toEqual([]); // 67 was never played: no miss
    expect(judge.stats).toMatchObject({ judged: 2, total: 2, combo: 2, skipped: 0, freestyleNotes: 1, accuracy: 1 });
    expect(judge.stats.counts.miss).toBe(0);
    expect(judge.finished).toBe(true);
  });

  it("counts the player's own Freestyle notes apart from extra notes", () => {
    const { judge } = chart([freestyle]);
    expect(judge.press(71, 1200)).toBeNull(); // during the Freestyle
    expect(judge.press(71, 1600)).toBeNull(); // after it
    expect(judge.stats).toMatchObject({ freestyleNotes: 1, extraNotes: 1 });
  });

  it("doesn't wait for a Freestyle chord in wait mode", () => {
    const { judge } = chart([freestyle]);
    judge.press(60, 0);
    expect(judge.nextPendingChordStart()).toBe(500);
    judge.press(62, 500);
    expect(judge.nextPendingChordStart()).toBe(Number.POSITIVE_INFINITY);
    expect([...judge.pendingChordNotes(new Set())]).toEqual([]);
    expect(judge.press(64, 400, { waitMode: true })).toBeNull(); // nothing pending: not taken early as meh
  });

  it('still judges a note just after a Freestyle that a press there matches', () => {
    // A Freestyle from 450 to 960 ms covers the note at 500 only. A press at 940, still in it, scores the chord after it.
    const { judge } = chart([{ kind: 'freestyle', tick: 900, durationTicks: 1020 }]);
    expect(judge.press(62, 520)?.judgment).toBeNull();
    expect(judge.press(64, 940)?.judgment).toBe('great');
    expect(judge.stats).toMatchObject({ freestyleNotes: 1, judged: 1 });
  });
});

describe('gradeFor', () => {
  it('needs no misses for S', () => {
    expect(gradeFor(0.97, 0)).toBe('S');
    expect(gradeFor(0.97, 1)).toBe('A');
    expect(gradeFor(0.5, 3)).toBe('D');
  });
});
