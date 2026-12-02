import { describe, expect, it } from 'vitest';
import { bpmFromTaps, TapTempo } from './tapTempo';

describe('tap tempo', () => {
  it('needs three taps', () => {
    const tapper = new TapTempo();
    expect(tapper.tap(0)).toBeNull();
    expect(tapper.tap(500)).toBeNull();
    expect(tapper.tap(1000)).toBeCloseTo(120);
  });

  it('forgives a sloppy tap', () => {
    expect(bpmFromTaps([0, 500, 1040, 1500, 2000])).toBeCloseTo(120, 0);
  });

  it('starts over after a pause', () => {
    const tapper = new TapTempo();
    tapper.tap(0);
    tapper.tap(1000);
    tapper.tap(2000);
    tapper.tap(10_000);
    expect(tapper.count).toBe(1);
    tapper.tap(10_400);
    expect(tapper.tap(10_800)).toBeCloseTo(150);
  });
});
