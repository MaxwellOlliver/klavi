import { describe, expect, it } from 'vitest';
import { compileMap } from './compile';
import { bachPreludeDemo } from './demo';
import { eventIndexAt, eventKindAt, eventsToMs, normalizeEvents, parseEvents } from './events';
import { mapFingerprint } from './fingerprint';
import { TempoMap } from './tempo';
import type { MapEvent, MapEventKind } from './types';
import { parseKlaviMap } from './validate';

const ev = (kind: MapEventKind, tick: number, end: number): MapEvent => ({ tick, durationTicks: end - tick, kind });

describe('normalizeEvents', () => {
  it('sorts, rounds and drops empty events', () => {
    expect(normalizeEvents([ev('freestyle', 960, 1920), ev('spotlight', 0, 480.4), ev('spotlight', 300, 300)])).toEqual([
      ev('spotlight', 0, 480),
      ev('freestyle', 960, 1920),
    ]);
  });

  it('starts an overlapping event where the one before ends, and drops one with nothing left', () => {
    expect(normalizeEvents([ev('spotlight', 0, 960), ev('freestyle', 480, 1440), ev('freestyle', 100, 900)])).toEqual([
      ev('spotlight', 0, 960),
      ev('freestyle', 960, 1440),
    ]);
  });

  it('keeps events that only touch, and clips one that starts before the song', () => {
    expect(normalizeEvents([ev('spotlight', -100, 480), ev('freestyle', 480, 960)])).toEqual([ev('spotlight', 0, 480), ev('freestyle', 480, 960)]);
  });
});

describe('parseEvents', () => {
  it('keeps the valid events of known kinds', () => {
    expect(parseEvents([{ tick: 960, durationTicks: 480, kind: 'freestyle' }, { tick: 0, durationTicks: 240, kind: 'fever' }, { tick: 'x' }, ev('spotlight', 0, 240)])).toEqual([
      ev('spotlight', 0, 240),
      ev('freestyle', 960, 1440),
    ]);
  });

  it('means none for anything but a list, or a list with nothing usable', () => {
    expect(parseEvents('spotlight')).toBeUndefined();
    expect(parseEvents([])).toBeUndefined();
    expect(parseEvents([{ tick: 0, durationTicks: 0, kind: 'spotlight' }])).toBeUndefined();
  });

  it('is read by parseKlaviMap', () => {
    const withEvents = (events: unknown) => ({ ...bachPreludeDemo(), events });
    expect(parseKlaviMap(withEvents([ev('spotlight', 0, 960)])).events).toEqual([ev('spotlight', 0, 960)]);
    expect('events' in parseKlaviMap(withEvents([{ kind: 'nope' }]))).toBe(false);
    expect('events' in parseKlaviMap(bachPreludeDemo())).toBe(false);
  });
});

describe('events in song time', () => {
  // 120 bpm at ppq 480: a beat is 500 ms.
  const tempo = new TempoMap([{ tick: 0, bpm: 120 }], 480);
  const events = eventsToMs([ev('spotlight', 480, 960), ev('freestyle', 960, 1920)], tempo);

  it('converts ticks to ms', () => {
    expect(events).toEqual([
      { kind: 'spotlight', startMs: 500, endMs: 1000 },
      { kind: 'freestyle', startMs: 1000, endMs: 2000 },
    ]);
  });

  it('finds the event running at a time, start inclusive and end exclusive', () => {
    expect(eventKindAt(events, 499)).toBeNull();
    expect(eventKindAt(events, 500)).toBe('spotlight');
    expect(eventKindAt(events, 999)).toBe('spotlight');
    expect(eventKindAt(events, 1000)).toBe('freestyle');
    expect(eventIndexAt(events, 2000)).toBe(-1);
    expect(eventIndexAt([], 0)).toBe(-1);
  });

  it('tags each compiled note with the event it starts in', () => {
    const map = bachPreludeDemo();
    const beat = map.ppq;
    map.events = [ev('spotlight', beat * 4, beat * 8)];
    const chart = compileMap(map, 'both');
    const spotlightMs = chart.tempo.tickToMs(beat * 4);
    const endMs = chart.tempo.tickToMs(beat * 8);
    expect(chart.events).toEqual([{ kind: 'spotlight', startMs: spotlightMs, endMs }]);
    for (const n of chart.notes) expect(n.event).toBe(n.timeMs >= spotlightMs && n.timeMs < endMs ? 'spotlight' : null);
    expect(chart.notes.some((n) => n.event === 'spotlight')).toBe(true);
  });
});

describe('events and the fingerprint', () => {
  it('keeps the fingerprint of a map without events, and changes it with them', () => {
    const base = mapFingerprint(bachPreludeDemo());
    const empty = { ...bachPreludeDemo(), events: [] };
    expect(mapFingerprint(empty)).toBe(base);
    const spotlight = { ...bachPreludeDemo(), events: [ev('spotlight', 0, 960)] };
    const freestyle = { ...bachPreludeDemo(), events: [ev('freestyle', 0, 960)] };
    expect(mapFingerprint(spotlight)).not.toBe(base);
    expect(mapFingerprint(freestyle)).not.toBe(mapFingerprint(spotlight));
  });
});
