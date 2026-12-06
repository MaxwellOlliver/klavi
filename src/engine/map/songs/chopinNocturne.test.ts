import { describe, expect, it } from 'vitest';
import { MeterGrid } from '../../editor/grid';
import { compileMap } from '../compile';
import { chopinNocturneOp9No2 } from './chopinNocturne';

describe('bundled Chopin nocturne', () => {
  const map = chopinNocturneOp9No2();

  it('keeps its credit, difficulty and pedal through validation', () => {
    expect(map.meta.license).toBe('cc-by-sa');
    expect(map.meta.source).toContain('mutopiaproject.org');
    expect(map.meta.difficulty).toBe(4);
    expect(map.pedal?.length).toBeGreaterThan(100);
  });

  it('has both hands for the player', () => {
    const [right, left] = map.parts;
    expect(map.parts).toHaveLength(2);
    expect(right).toMatchObject({ hand: 'R', defaultRole: 'player' });
    expect(left).toMatchObject({ hand: 'L', defaultRole: 'player' });
    expect(right!.notes).toHaveLength(471);
    expect(left!.notes).toHaveLength(771);
  });

  it('starts with a one-eighth pickup bar before the 12/8 bars', () => {
    const grid = new MeterGrid(map.meters, map.ppq);
    expect(map.parts[0]!.notes[0]!.tick).toBe(0);
    expect(grid.position(map.ppq / 2)).toEqual({ bar: 2, beat: 1, ticks: 0 });
    expect(grid.barAt(map.ppq / 2).beats).toBe(12);
  });

  it('compiles to about three and a half minutes', () => {
    const chart = compileMap(map, 'both');
    expect(chart.player).toHaveLength(471 + 771);
    expect(chart.durationMs / 1000).toBeGreaterThan(190);
    expect(chart.durationMs / 1000).toBeLessThan(215);
  });
});
