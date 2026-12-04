import { describe, expect, it } from 'vitest';
import { bachPreludeDemo } from './demo';
import { mapFingerprint } from './fingerprint';
import type { KlaviMap } from './types';

const clone = (map: KlaviMap): KlaviMap => structuredClone(map);

describe('mapFingerprint', () => {
  it('is the same for the same notes', () => {
    expect(mapFingerprint(bachPreludeDemo())).toBe(mapFingerprint(bachPreludeDemo()));
  });

  it("ignores what doesn't affect scoring", () => {
    const base = mapFingerprint(bachPreludeDemo());
    const map = clone(bachPreludeDemo());
    map.meta.title = 'Renamed';
    map.meta.composer = 'Someone else';
    map.parts[0]!.notes[0]!.velocity = 1;
    map.parts[0]!.notes[0]!.durationTicks *= 2;
    map.parts.reverse();
    map.pedal = [{ tick: 0, durationTicks: 960 }];
    expect(mapFingerprint(map)).toBe(base);
  });

  it('changes when a note moves or changes pitch', () => {
    const base = mapFingerprint(bachPreludeDemo());
    const moved = clone(bachPreludeDemo());
    moved.parts[0]!.notes[3]!.tick += 1;
    const pitched = clone(bachPreludeDemo());
    pitched.parts[0]!.notes[3]!.note += 1;
    expect(mapFingerprint(moved)).not.toBe(base);
    expect(mapFingerprint(pitched)).not.toBe(base);
  });

  it('changes with the tempo or a part changing hands', () => {
    const base = mapFingerprint(bachPreludeDemo());
    const faster = clone(bachPreludeDemo());
    faster.tempo[0]!.bpm = 80;
    const swapped = clone(bachPreludeDemo());
    swapped.parts[0]!.hand = 'L';
    swapped.parts[1]!.hand = 'R';
    expect(mapFingerprint(faster)).not.toBe(base);
    expect(mapFingerprint(swapped)).not.toBe(base);
  });
});
