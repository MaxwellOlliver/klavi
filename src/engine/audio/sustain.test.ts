import { describe, expect, it } from 'vitest';
import type { TimedNote } from './AccompanimentScheduler';
import { withAutoPedal, withMapPedal, withPedal } from './sustain';

const note = (timeMs: number, durationMs: number, pitch = 60): TimedNote => ({ timeMs, durationMs, note: pitch, velocity: 80 });

describe('withAutoPedal', () => {
  it('lets short notes ring for the pedal time', () => {
    const out = withAutoPedal([note(0, 100, 60), note(200, 100, 64), note(400, 100, 67)], 1000);
    expect(out.map((n) => n.durationMs)).toEqual([1000, 1000, 1000]);
  });

  it('cuts a note when the same key is struck again', () => {
    const out = withAutoPedal([note(0, 100, 60), note(300, 100, 60), note(2000, 100, 60)], 1000);
    expect(out.map((n) => n.durationMs)).toEqual([300, 1000, 1000]);
  });

  it('keeps notes written longer than the pedal time', () => {
    const out = withAutoPedal([note(0, 3000, 48), note(500, 100, 60)], 1000);
    expect(out[0]!.durationMs).toBe(3000);
  });

  it('never shortens a note, even one overlapping the next strike of its key', () => {
    const out = withAutoPedal([note(0, 800, 60), note(300, 100, 60)], 1000);
    expect(out[0]!.durationMs).toBe(800);
  });

  it('changes only lengths, so the order and everything else stay', () => {
    const notes = [note(0, 100, 60), note(0, 100, 64), note(250, 120, 62)];
    const out = withAutoPedal(notes, 1000);
    expect(out.map(({ timeMs, note: n, velocity }) => [timeMs, n, velocity])).toEqual(notes.map(({ timeMs, note: n, velocity }) => [timeMs, n, velocity]));
    expect(notes[0]!.durationMs).toBe(100); // the input isn't modified
  });
});

describe('withPedal', () => {
  const pedal = (...spans: [number, number][]) => spans.map(([startMs, endMs]) => ({ startMs, endMs }));

  it('holds a key let go while the pedal is down until the pedal comes up', () => {
    const out = withPedal([note(0, 200, 60), note(100, 200, 64)], pedal([50, 1000]));
    expect(out.map((n) => n.durationMs)).toEqual([1000, 900]);
  });

  it('leaves notes let go before the pedal goes down or after it comes up', () => {
    const out = withPedal([note(0, 100, 60), note(500, 800, 64)], pedal([200, 1000]));
    expect(out.map((n) => n.durationMs)).toEqual([100, 800]);
  });

  it('catches a note held into the pedal, as legato pedalling does', () => {
    const out = withPedal([note(0, 400, 60)], pedal([300, 2000]));
    expect(out[0]!.durationMs).toBe(2000);
  });

  it("doesn't catch a key let go the moment the pedal goes down", () => {
    // The pedal changes on the beat where one chord ends and the next begins.
    const out = withPedal([note(0, 500, 60), note(500, 300, 64)], pedal([0, 500], [500, 1500]));
    expect(out.map((n) => n.durationMs)).toEqual([500, 1000]);
  });

  it('finds the right press among many', () => {
    const out = withPedal([note(0, 50, 60), note(1000, 50, 62), note(2000, 50, 64)], pedal([0, 400], [900, 1600], [1800, 1900]));
    expect(out.map((n) => n.durationMs)).toEqual([400, 600, 50]);
  });

  it('cuts a held note at the next strike of its key', () => {
    const out = withPedal([note(0, 100, 60), note(300, 100, 60)], pedal([0, 2000]));
    expect(out.map((n) => n.durationMs)).toEqual([300, 1700]);
  });

  it('plays dry with a pedal that was never pressed', () => {
    const notes = [note(0, 100, 60), note(200, 100, 64)];
    expect(withPedal(notes, []).map((n) => n.durationMs)).toEqual([100, 100]);
  });
});

describe('withMapPedal', () => {
  it('uses the recorded pedal when the map has one, and the automatic one when it has none', () => {
    const notes = [note(0, 100, 60)];
    expect(withMapPedal(notes, [])[0]!.durationMs).toBe(100);
    expect(withMapPedal(notes, null)[0]!.durationMs).toBe(1200);
  });
});
