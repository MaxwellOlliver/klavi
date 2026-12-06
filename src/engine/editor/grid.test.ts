import { describe, expect, it } from 'vitest';
import { MeterGrid, pickupTicks, stepTicks, type GridLineKind } from './grid';

const PPQ = 480;

function lines(grid: MeterGrid, from: number, to: number, sub: number): [number, GridLineKind][] {
  const out: [number, GridLineKind][] = [];
  grid.forEachLine(from, to, sub, (tick, kind) => out.push([tick, kind]));
  return out;
}

describe('stepTicks', () => {
  it('measures grid steps as fractions of a whole note', () => {
    expect(stepTicks(PPQ, 4)).toBe(480);
    expect(stepTicks(PPQ, 16)).toBe(120);
    expect(stepTicks(PPQ, 12)).toBe(160); // eighth-note triplets
    expect(stepTicks(PPQ, 0)).toBe(0);
  });
});

describe('MeterGrid', () => {
  it('lays out bars, beats and subdivisions in 4/4', () => {
    const grid = new MeterGrid([{ tick: 0, meter: [4, 4] }], PPQ);
    expect(lines(grid, 0, 1920, 240)).toEqual([
      [0, 'bar'],
      [240, 'sub'],
      [480, 'beat'],
      [720, 'sub'],
      [960, 'beat'],
      [1200, 'sub'],
      [1440, 'beat'],
      [1680, 'sub'],
      [1920, 'bar'],
    ]);
  });

  it('defaults to 4/4 and follows meter changes', () => {
    expect(new MeterGrid([], PPQ).barAt(1920)).toMatchObject({ index: 1, startTick: 1920, beats: 4 });

    // Two bars of 3/4, then 6/8.
    const grid = new MeterGrid(
      [
        { tick: 0, meter: [3, 4] },
        { tick: 2880, meter: [6, 8] },
      ],
      PPQ,
    );
    expect(grid.barAt(1500)).toMatchObject({ index: 1, startTick: 1440, endTick: 2880 });
    expect(grid.barAt(2880)).toMatchObject({ index: 2, startTick: 2880, beatTicks: 240, beats: 6 });
    expect(grid.barAt(2880 + 1440)).toMatchObject({ index: 3 });
    expect(lines(grid, 2880, 2880 + 1440, 0).filter(([, k]) => k === 'beat')).toHaveLength(5);
  });

  it('counts bars backwards before the song starts, for count-ins', () => {
    const grid = new MeterGrid([{ tick: 0, meter: [4, 4] }], PPQ);
    expect(grid.barAt(-1)).toMatchObject({ index: -1, startTick: -1920, endTick: 0 });
    expect(lines(grid, -1920, -1, 0).map(([t]) => t)).toEqual([-1920, -1440, -960, -480]);
  });

  it('snaps from the start of the bar', () => {
    const grid = new MeterGrid([{ tick: 0, meter: [3, 4] }], PPQ);
    const half = stepTicks(PPQ, 2); // 960: doesn't divide a 3/4 bar
    expect(grid.snap(1300, half)).toBe(1440); // bar 2 starts at 1440, nearer than 960
    expect(grid.snap(1500, half)).toBe(1440);
    expect(grid.snap(1300, half, 'floor')).toBe(960);
    expect(grid.snap(1000, half, 'ceil')).toBe(1440); // clamped to the bar line, not 1920
    expect(grid.snap(1234.4, 0)).toBe(1234);
  });

  it('gives bar and beat positions, 1-based', () => {
    const grid = new MeterGrid([{ tick: 0, meter: [4, 4] }], PPQ);
    expect(grid.position(0)).toEqual({ bar: 1, beat: 1, ticks: 0 });
    expect(grid.position(1920 + 480 + 100)).toEqual({ bar: 2, beat: 2, ticks: 100 });
  });
});

describe('pickup bars', () => {
  // Like Chopin's Op. 9 No. 2 (ppq 384): an eighth-note pickup bar, then 12/8.
  const NOCTURNE = [
    { tick: 0, meter: [1, 8] as const },
    { tick: 192, meter: [12, 8] as const },
  ];
  const meters = (...points: [tick: number, beats: number, unit: number][]) => points.map(([tick, b, u]) => ({ tick, meter: [b, u] as const }));

  it('finds a first bar shorter than the bars after it', () => {
    expect(pickupTicks(NOCTURNE, 384)).toBe(192);
    expect(pickupTicks(meters([0, 3, 4], [1440, 4, 4]), PPQ)).toBe(1440); // three beats into 4/4
    expect(pickupTicks(meters([0, 4, 4], [480, 4, 4]), PPQ)).toBe(480); // a 4/4 bar cut short
    expect(pickupTicks(meters([0, 4, 4]), PPQ)).toBe(0);
    expect(pickupTicks(meters([0, 4, 4], [1920, 3, 4]), PPQ)).toBe(0); // a full bar, then 3/4
    expect(pickupTicks(meters([0, 4, 4], [1920, 2, 4], [2880, 4, 4]), PPQ)).toBe(0); // one short bar later on
    expect(pickupTicks(meters([0, 3, 4], [1440, 3, 4]), PPQ)).toBe(0); // the same meter again
  });

  it('counts the song meter backwards before a pickup, from its first downbeat', () => {
    const grid = new MeterGrid(NOCTURNE, 384);
    expect(grid.pickupEnd).toBe(192);
    expect(grid.barAt(0)).toMatchObject({ index: 0, startTick: 0, endTick: 192, beats: 1 });
    expect(grid.barAt(192)).toMatchObject({ index: 1, startTick: 192, beats: 12, beatTicks: 192 });
    // Bar -1 and the pickup make one 12/8 bar.
    expect(grid.barAt(-1)).toMatchObject({ index: -1, startTick: 192 - 2304, endTick: 0, beats: 12, beatTicks: 192 });
    expect(grid.barAt(-2200)).toMatchObject({ index: -2, startTick: 192 - 2 * 2304, endTick: 192 - 2304 });
    const before = lines(grid, -2112, 192, 0);
    expect(before.filter(([, k]) => k === 'bar').map(([t]) => t)).toEqual([-2112, 0, 192]);
    expect(before.filter(([, k]) => k === 'beat')).toHaveLength(10);
  });

  it('keeps the beats before a pickup on the pulse when the pickup is part of a beat', () => {
    // An eighth-note pickup into 4/4.
    const grid = new MeterGrid(meters([0, 1, 8], [240, 4, 4]), PPQ);
    expect(lines(grid, -1680, 240, 0)).toEqual([
      [-1680, 'bar'],
      [-1200, 'beat'],
      [-720, 'beat'],
      [-240, 'beat'],
      [0, 'bar'],
      [240, 'bar'],
    ]);
  });

  it('counts in a full bar of the bar before, without a pickup', () => {
    const grid = new MeterGrid([{ tick: 0, meter: [4, 4] }], PPQ);
    expect(grid.countInStart(0)).toBe(-1920);
    expect(grid.countInStart(1920 * 2 + 480)).toBe(1920 + 480);
    const changes = new MeterGrid(meters([0, 3, 4], [2880, 4, 4]), PPQ);
    expect(changes.countInStart(2880)).toBe(1440); // a bar of the 3/4 before
  });

  it('counts a pickup in with a bar of the song meter, the pickup in its place', () => {
    const nocturne = new MeterGrid(NOCTURNE, 384);
    // Eleven eighths, then the pickup is the twelfth.
    expect(nocturne.countInStart(0)).toBe(192 - 2304);
    expect(nocturne.countInStart(192)).toBe(192 - 2304); // from the downbeat: a whole bar
    expect(nocturne.countInStart(192 + 2304)).toBe(192); // later on, as before

    // A long pickup gets a whole bar of count before its own: 1 2 3 4 | 1 (pickup on 2 3 4) | 1.
    const long = new MeterGrid(meters([0, 3, 4], [1440, 4, 4]), PPQ);
    expect(long.countInStart(0)).toBe(1440 - 2 * 1920);
  });
});
