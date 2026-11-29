import { describe, expect, it } from 'vitest';
import { TempoMap } from './tempo';

describe('TempoMap', () => {
  it('converts at a constant tempo', () => {
    const map = new TempoMap([{ tick: 0, bpm: 120 }], 480);
    expect(map.tickToMs(480)).toBe(500);
    expect(map.msToTick(1500)).toBe(1440);
  });

  it('handles tempo changes piecewise', () => {
    // 4 beats at 120 bpm (2000 ms), then 60 bpm (1000 ms per beat).
    const map = new TempoMap(
      [
        { tick: 0, bpm: 120 },
        { tick: 4 * 960, bpm: 60 },
      ],
      960,
    );
    expect(map.tickToMs(4 * 960)).toBe(2000);
    expect(map.tickToMs(5 * 960)).toBe(3000);
    expect(map.msToTick(2500)).toBe(4.5 * 960);
  });

  it('defaults to 120 bpm and fills a missing tick-0 tempo with the first declared one', () => {
    expect(new TempoMap([], 480).tickToMs(480)).toBe(500);
    expect(new TempoMap([{ tick: 960, bpm: 60 }], 960).tickToMs(960)).toBe(1000);
  });

  it('round-trips', () => {
    const map = new TempoMap(
      [
        { tick: 0, bpm: 90 },
        { tick: 1000, bpm: 140 },
        { tick: 3000, bpm: 72 },
      ],
      480,
    );
    for (const tick of [0, 500, 1000, 2222, 3000, 9999]) expect(map.msToTick(map.tickToMs(tick))).toBeCloseTo(tick, 6);
  });

  it('rejects invalid input', () => {
    expect(() => new TempoMap([], 0)).toThrow(RangeError);
    expect(() => new TempoMap([{ tick: 0, bpm: 0 }], 480)).toThrow(RangeError);
  });
});
