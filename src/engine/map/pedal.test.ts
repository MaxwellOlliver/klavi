import { describe, expect, it } from 'vitest';
import { normalizePedal, parsePedal, pedalFromEvents, pedalToMs, replacePedal } from './pedal';
import { TempoMap } from './tempo';

const spans = (...list: [number, number][]) => list.map(([tick, end]) => ({ tick, durationTicks: end - tick }));

describe('normalizePedal', () => {
  it('sorts, rounds, drops empty spans and merges overlapping ones', () => {
    expect(normalizePedal([...spans([500, 700], [0, 100.4], [50, 200], [300, 300])])).toEqual(spans([0, 200], [500, 700]));
  });

  it('keeps presses that only touch apart', () => {
    expect(normalizePedal(spans([0, 480], [480, 960]))).toEqual(spans([0, 480], [480, 960]));
  });

  it('clips spans that start before the song', () => {
    expect(normalizePedal(spans([-100, 100]))).toEqual(spans([0, 100]));
  });
});

describe('pedalFromEvents', () => {
  it('pairs presses with releases and ignores repeats', () => {
    const events = [
      { tick: 0, down: true },
      { tick: 10, down: true },
      { tick: 480, down: false },
      { tick: 500, down: false },
      { tick: 960, down: true },
    ];
    expect(pedalFromEvents(events, 1200)).toEqual(spans([0, 480], [960, 1200]));
  });

  it('keeps an up-and-down on one tick as two presses', () => {
    const events = [
      { tick: 0, down: true },
      { tick: 480, down: false },
      { tick: 480, down: true },
      { tick: 960, down: false },
    ];
    expect(pedalFromEvents(events, 960)).toEqual(spans([0, 480], [480, 960]));
  });
});

describe('replacePedal', () => {
  it('replaces what was there between the two ticks', () => {
    const before = spans([0, 100], [200, 300], [400, 600], [900, 1000]);
    expect(replacePedal(before, 250, 500, spans([260, 280]))).toEqual(spans([0, 100], [200, 250], [260, 280], [500, 600], [900, 1000]));
  });

  it('clears the pedal there when the take has none', () => {
    expect(replacePedal(spans([0, 1000]), 200, 800, [])).toEqual(spans([0, 200], [800, 1000]));
  });

  it('joins a press held across either edge of the take', () => {
    expect(replacePedal(spans([0, 1000]), 200, 800, spans([200, 300], [700, 800]))).toEqual(spans([0, 300], [700, 1000]));
  });
});

describe('parsePedal', () => {
  it('reads a list of spans and drops the invalid ones', () => {
    expect(parsePedal([{ tick: 480, durationTicks: 240 }, { tick: 'x' }, null, { tick: 0, durationTicks: 120 }])).toEqual(spans([0, 120], [480, 720]));
  });

  it('means no recorded pedal for anything but a list', () => {
    expect(parsePedal(undefined)).toBeUndefined();
    expect(parsePedal({ tick: 0 })).toBeUndefined();
    expect(parsePedal([])).toEqual([]);
  });
});

describe('pedalToMs', () => {
  it('converts over the tempo map', () => {
    const tempo = new TempoMap([{ tick: 0, bpm: 120 }], 480);
    expect(pedalToMs(spans([480, 960]), tempo)).toEqual([{ startMs: 500, endMs: 1000 }]);
  });
});
