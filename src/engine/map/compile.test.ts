import { describe, expect, it } from 'vitest';
import { compileMap } from './compile';
import type { KlaviMap, MapPart } from './types';

const part = (id: string, hand: 'L' | 'R' | undefined, role: MapPart['defaultRole'], notes: number[]): MapPart => ({
  id,
  name: id,
  defaultRole: role,
  hand,
  instrument: { kind: 'sampled-piano', id: 'splendid-grand' },
  notes: notes.map((note, i) => ({ tick: i * 480, note, durationTicks: 480, velocity: 80 })),
});

const map: KlaviMap = {
  formatVersion: 1,
  meta: { title: 'Test', license: 'original' },
  ppq: 480,
  tempo: [{ tick: 0, bpm: 120 }],
  meters: [],
  range: { low: 24, high: 96 },
  parts: [part('rh', 'R', 'player', [60, 72, 67]), part('lh', 'L', 'player', [43, 36, 48]), part('acc', undefined, 'accompaniment', [24, 96])],
};

describe('compileMap', () => {
  it("gives the range of the player's notes only, for the chosen hands", () => {
    expect(compileMap(map, 'R').playerRange).toEqual({ low: 60, high: 72 });
    expect(compileMap(map, 'L').playerRange).toEqual({ low: 36, high: 48 });
    expect(compileMap(map, 'both').playerRange).toEqual({ low: 36, high: 72 });
  });

  it('has no player range when the chosen hand has no notes', () => {
    const rightOnly = { ...map, parts: [map.parts[0]!] };
    expect(compileMap(rightOnly, 'L').playerRange).toBeNull();
  });
});

describe('compileMap pedal', () => {
  it('gives the recorded pedal in ms, and null without one', () => {
    expect(compileMap(map, 'both').pedal).toBeNull();
    const pedalled = { ...map, pedal: [{ tick: 480, durationTicks: 960 }] };
    expect(compileMap(pedalled, 'both').pedal).toEqual([{ startMs: 500, endMs: 1500 }]);
  });
});
