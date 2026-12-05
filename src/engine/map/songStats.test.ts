import { describe, expect, it } from 'vitest';
import { compileMap } from './compile';
import { estimateDifficulty, previewStartMs, songDifficulty } from './songStats';
import { computeRange, type KlaviMap, type MapPart } from './types';

/** A one-part map at 120 bpm (480 ppq, so 480 ticks = 500 ms) with notes `everyMs` apart. */
function steadyMap(count: number, everyMs: number, firstMs = 0): KlaviMap {
  const ticksPerMs = 480 / 500;
  const part: MapPart = {
    id: 'rh',
    name: 'Right hand',
    defaultRole: 'player',
    hand: 'R',
    instrument: { kind: 'sampled-piano', id: 'test' },
    notes: Array.from({ length: count }, (_, i) => ({ tick: Math.round((firstMs + i * everyMs) * ticksPerMs), note: 60 + (i % 5), durationTicks: 100, velocity: 80 })),
  };
  return {
    formatVersion: 1,
    meta: { title: 'Test', license: 'original' },
    ppq: 480,
    tempo: [{ tick: 0, bpm: 120 }],
    meters: [{ tick: 0, meter: [4, 4] }],
    range: computeRange([part]),
    parts: [part],
  };
}

describe('estimateDifficulty', () => {
  it('rates by notes per second of the player part', () => {
    expect(estimateDifficulty(compileMap(steadyMap(20, 1000), 'both'))).toBe(1); // 1 per second
    expect(estimateDifficulty(compileMap(steadyMap(40, 500), 'both'))).toBe(2); // 2 per second
    expect(estimateDifficulty(compileMap(steadyMap(60, 333), 'both'))).toBe(3); // 3 per second
    expect(estimateDifficulty(compileMap(steadyMap(100, 200), 'both'))).toBe(4); // 5 per second
    expect(estimateDifficulty(compileMap(steadyMap(160, 125), 'both'))).toBe(5); // 8 per second
  });

  it('calls a part with almost no notes the easiest', () => {
    expect(estimateDifficulty(compileMap(steadyMap(1, 500), 'both'))).toBe(1);
    expect(estimateDifficulty(compileMap(steadyMap(10, 500), 'L'))).toBe(1); // the left hand has nothing
  });
});

describe('songDifficulty', () => {
  it('shows the difficulty the map was given, for any hands', () => {
    const map = steadyMap(160, 125); // estimated 5
    const rated: KlaviMap = { ...map, meta: { ...map.meta, difficulty: 2 } };
    expect(songDifficulty(rated, compileMap(rated, 'both'))).toBe(2);
    expect(songDifficulty(rated, compileMap(rated, 'L'))).toBe(2);
  });

  it('estimates one for a map without', () => {
    const map = steadyMap(160, 125);
    expect(songDifficulty(map, compileMap(map, 'both'))).toBe(5);
    expect(songDifficulty(map, compileMap(map, 'L'))).toBe(1);
  });
});

describe('previewStartMs', () => {
  it('starts just before the first note', () => {
    expect(previewStartMs(compileMap(steadyMap(4, 500, 2000), 'both'))).toBe(1750);
  });

  it('never starts before the song', () => {
    expect(previewStartMs(compileMap(steadyMap(4, 500, 100), 'both'))).toBe(0);
  });
});
