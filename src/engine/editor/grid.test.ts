import { describe, expect, it } from 'vitest';
import { MeterGrid, stepTicks, type GridLineKind } from './grid';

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
