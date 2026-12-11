import { describe, expect, it } from 'vitest';
import { bachPreludeDemo } from '../map/demo';
import type { MapEvent, MapEventKind } from '../map/types';
import {
  addEvent,
  addNotes,
  addPress,
  clearEvents,
  deleteEvent,
  moveEvent,
  setEventEdge,
  setEventKind,
  clearPedal,
  clipDurationMs,
  clipEndMs,
  deletePress,
  docFromMap,
  emptyDoc,
  mapFromDoc,
  meterOf,
  moveClip,
  moveNotes,
  movePress,
  partForHand,
  pickupMeterOf,
  quantizeNotes,
  recordPedal,
  resizeNotes,
  setAudioSource,
  setColors,
  setCover,
  setDifficulty,
  setMeter,
  setPressEdge,
  setTempo,
  splitClip,
  stretchClip,
  trimClipEnd,
  trimClipStart,
  type EditorDoc,
} from './doc';
import { MeterGrid } from './grid';

function withNotes(notes: [tick: number, note: number][]): { doc: EditorDoc; ids: number[] } {
  const doc = emptyDoc();
  return addNotes(
    doc,
    notes.map(([tick, note]) => ({ tick, note, durationTicks: 240, velocity: 80, partId: 'rh' })),
  );
}

describe('editor doc', () => {
  it('round-trips a map, leaving empty hand parts out', () => {
    const map = bachPreludeDemo();
    const back = mapFromDoc(docFromMap(map));
    expect(back.parts.map((p) => p.notes.length)).toEqual(map.parts.map((p) => p.notes.length));
    expect(back.parts[0]!.notes.slice(0, 3)).toEqual(map.parts[0]!.notes.slice(0, 3));
    expect(back.range).toEqual(map.range);

    expect(mapFromDoc(emptyDoc()).parts).toEqual([]);
  });

  it('always has a part for each hand', () => {
    const map = bachPreludeDemo();
    const doc = docFromMap({ ...map, parts: [map.parts[0]!] });
    expect(partForHand(doc, 'L').hand).toBe('L');
    expect(partForHand(doc, 'R').id).toBe('rh');
  });

  it('keeps notes sorted by time then pitch', () => {
    const { doc } = withNotes([
      [480, 64],
      [0, 67],
      [0, 60],
    ]);
    expect(doc.notes.map((n) => [n.tick, n.note])).toEqual([
      [0, 60],
      [0, 67],
      [480, 64],
    ]);
  });

  it('moves a chord as a group, stopping at the piano edges and the song start', () => {
    const { doc, ids } = withNotes([
      [100, 105],
      [100, 60],
    ]);
    const moved = moveNotes(doc, new Set(ids), -500, 12);
    // Only 3 semitones of room above A7 (105) to C8, and 100 ticks before the start.
    expect(moved.notes.map((n) => [n.tick, n.note])).toEqual([
      [0, 63],
      [0, 108],
    ]);
  });

  it('resizes without going below the minimum length', () => {
    const { doc, ids } = withNotes([[0, 60]]);
    expect(resizeNotes(doc, new Set(ids), -1000, 60).notes[0]!.durationTicks).toBe(60);
    expect(resizeNotes(doc, new Set(ids), 120, 60).notes[0]!.durationTicks).toBe(360);
  });

  it("doesn't lengthen a note that's already shorter than the minimum", () => {
    const short = addNotes(emptyDoc(), [{ tick: 0, note: 60, durationTicks: 60, velocity: 80, partId: 'rh' }]);
    const ids = new Set(short.ids);
    expect(resizeNotes(short.doc, ids, 20, 240).notes[0]!.durationTicks).toBe(80); // a small drag, not a jump to 240
    expect(resizeNotes(short.doc, ids, -1000, 240).notes[0]!.durationTicks).toBe(60); // its own length is the floor
    expect(resizeNotes(short.doc, ids, -40, 15).notes[0]!.durationTicks).toBe(20); // a lower minimum (Alt) lets it shrink
  });

  it('quantizes starts and ends to the grid', () => {
    const grid = new MeterGrid([], 960);
    const { doc, ids } = addNotes(emptyDoc(), [
      { tick: 250, note: 60, durationTicks: 200, velocity: 80, partId: 'rh' },
      { tick: 1190, note: 62, durationTicks: 10, velocity: 80, partId: 'rh' },
    ]);
    const q = quantizeNotes(doc, new Set(ids), (t) => grid.snap(t, 240), 240);
    expect(q.notes.map((n) => [n.tick, n.durationTicks])).toEqual([
      [240, 240],
      [1200, 240], // a grain-of-sand note keeps one grid step
    ]);
  });

  it('changing the tempo keeps notes on their ticks', () => {
    const { doc } = withNotes([[960, 60]]);
    const faster = setTempo(doc, 150);
    expect(faster.tempo[0]!.bpm).toBe(150);
    expect(faster.notes[0]!.tick).toBe(960);
    expect(setTempo(doc, 9999).tempo[0]!.bpm).toBe(400);
  });
});

describe('audio clips', () => {
  const source = { id: 7, fileName: 'song.ogg', durationMs: 10_000 };
  const base = () => setAudioSource(emptyDoc(), source);
  const clipOf = (doc: EditorDoc, i = 0) => doc.audio!.clips[i]!;

  it('starts as one clip with the whole file', () => {
    const doc = base();
    expect(clipOf(doc)).toMatchObject({ sourceStartMs: 0, sourceEndMs: 10_000, startMs: 0, rate: 1 });
    expect(mapFromDoc(doc).audio).toEqual({ fileName: 'song.ogg', gain: 0.8, clips: [{ sourceStartMs: 0, sourceEndMs: 10_000, startMs: 0, rate: 1 }] });
  });

  it('trims the start without moving the audio on the timeline', () => {
    let doc = base();
    const id = clipOf(doc).id;
    doc = trimClipStart(doc, id, 1500);
    expect(clipOf(doc)).toMatchObject({ startMs: 1500, sourceStartMs: 1500, sourceEndMs: 10_000 });
    // Can't trim back past the beginning of the file.
    doc = trimClipStart(doc, id, -400);
    expect(clipOf(doc)).toMatchObject({ startMs: 0, sourceStartMs: 0 });
  });

  it('trims the end within the file', () => {
    let doc = base();
    const id = clipOf(doc).id;
    doc = trimClipEnd(doc, id, 4000, 10_000);
    expect(clipEndMs(clipOf(doc))).toBe(4000);
    doc = trimClipEnd(doc, id, 99_000, 10_000);
    expect(clipOf(doc).sourceEndMs).toBe(10_000);
  });

  it('stretches by dragging an end: the other end stays put', () => {
    let doc = base();
    const id = clipOf(doc).id;
    doc = stretchClip(doc, id, 'end', 8000); // 10 s of audio in 8 s
    expect(clipOf(doc).rate).toBe(1.25);
    expect(clipDurationMs(clipOf(doc))).toBe(8000);

    doc = moveClip(doc, id, 2000); // now 2 s … 10 s
    doc = stretchClip(doc, id, 'start', -500); // drag the start left: stops at 0, so 10 s long again
    expect(clipOf(doc).rate).toBe(1);
    expect(clipOf(doc).startMs).toBe(0);
    expect(clipEndMs(clipOf(doc))).toBe(10_000);
  });

  it('splits at a song time, accounting for speed', () => {
    let doc = base();
    const id = clipOf(doc).id;
    doc = stretchClip(doc, id, 'end', 5000); // rate 2
    const split = splitClip(doc, id, 1000);
    expect(split.rightId).not.toBeNull();
    const [left, right] = split.doc.audio!.clips;
    expect(left).toMatchObject({ startMs: 0, sourceStartMs: 0, sourceEndMs: 2000 });
    expect(right).toMatchObject({ startMs: 1000, sourceStartMs: 2000, sourceEndMs: 10_000, rate: 2 });
    expect(splitClip(doc, id, 99_000).rightId).toBeNull();
  });
});

describe('cover image', () => {
  const cover = 'data:image/jpeg;base64,/9j/4AAQ';

  it('sets, keeps through the map and removes the cover', () => {
    const doc = setCover(emptyDoc(), cover);
    expect(mapFromDoc(doc).meta.cover).toBe(cover);
    expect(docFromMap(mapFromDoc(doc)).meta.cover).toBe(cover);
    const removed = setCover(doc, null);
    expect('cover' in removed.meta).toBe(false);
  });

  it('returns the same doc when nothing changes', () => {
    const doc = setCover(emptyDoc(), cover);
    expect(setCover(doc, cover)).toBe(doc);
    const none = emptyDoc();
    expect(setCover(none, null)).toBe(none);
  });
});

describe('map colours', () => {
  it('sets, keeps through the map and removes them', () => {
    const doc = setColors(emptyDoc(), ['#22e8ff', '#ff2bd6']);
    expect(mapFromDoc(doc).meta.colors).toEqual(['#22e8ff', '#ff2bd6']);
    expect(docFromMap(mapFromDoc(doc)).meta.colors).toEqual(['#22e8ff', '#ff2bd6']);
    expect('colors' in setColors(doc, null).meta).toBe(false);
  });

  it('returns the same doc when nothing changes', () => {
    const doc = setColors(emptyDoc(), ['#22e8ff', '#ff2bd6']);
    expect(setColors(doc, ['#22e8ff', '#ff2bd6'])).toBe(doc);
    const none = emptyDoc();
    expect(setColors(none, null)).toBe(none);
  });
});

describe('difficulty', () => {
  it('sets, keeps through the map and removes it', () => {
    const doc = setDifficulty(emptyDoc(), 4);
    expect(mapFromDoc(doc).meta.difficulty).toBe(4);
    expect(docFromMap(mapFromDoc(doc)).meta.difficulty).toBe(4);
    expect('difficulty' in setDifficulty(doc, null).meta).toBe(false);
  });

  it('returns the same doc when nothing changes', () => {
    const doc = setDifficulty(emptyDoc(), 2);
    expect(setDifficulty(doc, 2)).toBe(doc);
    const none = emptyDoc();
    expect(setDifficulty(none, null)).toBe(none);
  });
});

describe('sustain pedal', () => {
  const span = (tick: number, durationTicks: number) => ({ tick, durationTicks });

  it('has none until one is recorded, and keeps it through the map', () => {
    const doc = emptyDoc();
    expect(doc.pedal).toBeUndefined();
    expect(mapFromDoc(doc)).not.toHaveProperty('pedal');
    const recorded = recordPedal(doc, 0, 1920, [span(0, 960)]);
    expect(mapFromDoc(recorded).pedal).toEqual([span(0, 960)]);
    expect(docFromMap(mapFromDoc(recorded)).pedal).toEqual([span(0, 960)]);
  });

  it('replaces only the recorded stretch', () => {
    const doc = recordPedal(emptyDoc(), 0, 3840, [span(0, 960), span(1920, 960)]);
    expect(recordPedal(doc, 960, 2400, [span(1000, 100)]).pedal).toEqual([span(0, 960), span(1000, 100), span(2400, 480)]);
  });

  it('clears back to no recorded pedal', () => {
    const doc = recordPedal(emptyDoc(), 0, 960, [span(0, 480)]);
    expect('pedal' in clearPedal(doc)).toBe(false);
    const none = emptyDoc();
    expect(clearPedal(none)).toBe(none);
  });

  it('keeps the pedal on its beats when the tempo changes', () => {
    const doc = recordPedal(emptyDoc(), 0, 1920, [span(480, 960)]);
    expect(setTempo(doc, 90).pedal).toEqual([span(480, 960)]);
  });
});

describe('editing run events', () => {
  const ev = (tick: number, durationTicks: number, kind: MapEventKind = 'spotlight'): MapEvent => ({ tick, durationTicks, kind });
  const withEvents = (...events: MapEvent[]) => ({ ...emptyDoc(), events });

  it('adds an event, cut short at the next one, and never on top of another', () => {
    expect(addEvent(emptyDoc(), 3840, 7680, 'freestyle').events).toEqual([ev(3840, 7680, 'freestyle')]);
    const doc = withEvents(ev(0, 3840), ev(7680, 3840));
    expect(addEvent(doc, 3840, 7680, 'freestyle').events).toEqual([ev(0, 3840), ev(3840, 3840, 'freestyle'), ev(7680, 3840)]); // touching both
    expect(addEvent(doc, 100, 960, 'freestyle')).toBe(doc);
  });

  it('moves an event between its neighbours, and its start or end within them', () => {
    const doc = withEvents(ev(0, 3840), ev(7680, 3840, 'freestyle'), ev(15360, 3840));
    expect(moveEvent(doc, 1, 960).events![1]).toEqual(ev(8640, 3840, 'freestyle'));
    expect(moveEvent(doc, 1, 99999).events![1]).toEqual(ev(11520, 3840, 'freestyle'));
    expect(moveEvent(doc, 1, -99999).events![1]).toEqual(ev(3840, 3840, 'freestyle'));
    expect(setEventEdge(doc, 1, 'end', 99999, 240).events![1]).toEqual(ev(7680, 7680, 'freestyle'));
    expect(setEventEdge(doc, 1, 'start', 0, 240).events![1]).toEqual(ev(3840, 7680, 'freestyle'));
    expect(setEventEdge(doc, 1, 'end', 0, 240).events![1]).toEqual(ev(7680, 240, 'freestyle'));
  });

  it('switches an event between Spotlight and Freestyle', () => {
    const doc = withEvents(ev(0, 3840));
    expect(setEventKind(doc, 0, 'freestyle').events).toEqual([ev(0, 3840, 'freestyle')]);
    expect(setEventKind(doc, 0, 'spotlight')).toBe(doc);
  });

  it('deletes events, and the last one leaves the map without any', () => {
    const doc = withEvents(ev(0, 3840), ev(7680, 3840));
    expect(deleteEvent(doc, 0).events).toEqual([ev(7680, 3840)]);
    expect('events' in deleteEvent(deleteEvent(doc, 0), 0)).toBe(false);
    expect('events' in clearEvents(doc)).toBe(false);
    expect('events' in mapFromDoc(withEvents())).toBe(false);
  });

  it('keeps events through the map, on their beats when the tempo changes', () => {
    const map = { ...bachPreludeDemo(), events: [ev(3840, 7680, 'freestyle')] };
    const doc = docFromMap(map);
    expect(doc.events).toEqual([ev(3840, 7680, 'freestyle')]);
    expect(mapFromDoc(setTempo(doc, 90)).events).toEqual([ev(3840, 7680, 'freestyle')]);
  });
});

describe('editing pedal presses', () => {
  const span = (tick: number, durationTicks: number) => ({ tick, durationTicks });
  const pedalled = (...spans: { tick: number; durationTicks: number }[]) => ({ ...emptyDoc(), pedal: spans });

  it('adds a press, cut short at the next one, and gives a map without one a recorded pedal', () => {
    const added = addPress(emptyDoc(), 480, 240);
    expect(added.pedal).toEqual([span(480, 240)]);
    const doc = pedalled(span(0, 480), span(960, 480));
    expect(addPress(doc, 600, 960).pedal).toEqual([span(0, 480), span(600, 360), span(960, 480)]);
    expect(addPress(doc, 480, 120).pedal).toEqual([span(0, 480), span(480, 120), span(960, 480)]); // touching: a re-pedal
  });

  it("doesn't add a press on top of another", () => {
    const doc = pedalled(span(0, 480));
    expect(addPress(doc, 100, 240)).toBe(doc);
    expect(addPress(doc, 0, 240)).toBe(doc);
  });

  it('moves a press between its neighbours and not before the song', () => {
    const doc = pedalled(span(0, 480), span(960, 480), span(1920, 480));
    expect(movePress(doc, 1, 240).pedal![1]).toEqual(span(1200, 480));
    expect(movePress(doc, 1, 5000).pedal![1]).toEqual(span(1440, 480));
    expect(movePress(doc, 1, -5000).pedal![1]).toEqual(span(480, 480));
    expect(movePress(pedalled(span(240, 480)), 0, -1000).pedal).toEqual([span(0, 480)]);
    expect(movePress(doc, 1, 0)).toBe(doc);
  });

  it('moves where the pedal goes down or comes up, keeping the press long enough and off its neighbours', () => {
    const doc = pedalled(span(0, 480), span(960, 480), span(1920, 480));
    expect(setPressEdge(doc, 1, 'end', 1680, 60).pedal![1]).toEqual(span(960, 720));
    expect(setPressEdge(doc, 1, 'end', 9999, 60).pedal![1]).toEqual(span(960, 960));
    expect(setPressEdge(doc, 1, 'end', 0, 60).pedal![1]).toEqual(span(960, 60));
    expect(setPressEdge(doc, 1, 'start', 720, 60).pedal![1]).toEqual(span(720, 720));
    expect(setPressEdge(doc, 1, 'start', 0, 60).pedal![1]).toEqual(span(480, 960));
    expect(setPressEdge(doc, 1, 'start', 5000, 60).pedal![1]).toEqual(span(1380, 60));
  });

  it("doesn't shrink a press that's already shorter than the minimum", () => {
    const doc = pedalled(span(960, 20));
    expect(setPressEdge(doc, 0, 'end', 0, 60).pedal).toEqual([span(960, 20)]);
    expect(setPressEdge(doc, 0, 'end', 1200, 60).pedal).toEqual([span(960, 240)]);
  });

  it('deletes a press and keeps the pedal recorded with none left', () => {
    const doc = pedalled(span(0, 480), span(960, 480));
    expect(deletePress(doc, 0).pedal).toEqual([span(960, 480)]);
    expect(deletePress(deletePress(doc, 1), 0).pedal).toEqual([]);
    expect(deletePress(doc, 5)).toBe(doc);
  });
});

describe('time signature', () => {
  // Like Chopin's Op. 9 No. 2: an eighth-note pickup bar, then 12/8.
  const nocturne = (): EditorDoc => ({
    ...emptyDoc(),
    ppq: 384,
    meters: [
      { tick: 0, meter: [1, 8] },
      { tick: 192, meter: [12, 8] },
    ],
  });

  it('is the meter after a pickup bar', () => {
    expect(meterOf(nocturne())).toEqual([12, 8]);
    expect(pickupMeterOf(nocturne())).toEqual([1, 8]);
    expect(meterOf(emptyDoc())).toEqual([4, 4]);
    expect(pickupMeterOf(emptyDoc())).toBeNull();
  });

  it('changes the meter after a pickup bar and keeps the pickup', () => {
    const doc = { ...nocturne(), meters: [...nocturne().meters, { tick: 192 + 2304 * 8, meter: [6, 8] as const }] };
    const changed = setMeter(doc, 9, 8);
    expect(changed.meters).toEqual([
      { tick: 0, meter: [1, 8] },
      { tick: 192, meter: [9, 8] },
      { tick: 192 + 2304 * 8, meter: [6, 8] }, // later changes stay
    ]);
    expect(meterOf(changed)).toEqual([9, 8]);
    expect(meterOf(setMeter(changed, 12, 8))).toEqual([12, 8]);
  });

  it('starts a meter at tick 0 when its bars are no longer than the pickup', () => {
    const doc = nocturne();
    // A 2/16 bar is as long as the 1/8 pickup, which can't stay a pickup.
    expect(setMeter(doc, 2, 16).meters).toEqual([{ tick: 0, meter: [2, 16] }]);
    expect(meterOf(setMeter(doc, 2, 16))).toEqual([2, 16]);
  });

  it('sets the first meter of a map without a pickup, as before', () => {
    expect(setMeter(emptyDoc(), 3, 4).meters).toEqual([{ tick: 0, meter: [3, 4] }]);
    // A full first bar before a change isn't a pickup.
    const doc = { ...emptyDoc(), meters: [{ tick: 0, meter: [4, 4] as const }, { tick: 3840, meter: [3, 4] as const }] };
    expect(meterOf(doc)).toEqual([4, 4]);
    expect(setMeter(doc, 6, 8).meters).toEqual([
      { tick: 0, meter: [6, 8] },
      { tick: 3840, meter: [3, 4] },
    ]);
  });
});
