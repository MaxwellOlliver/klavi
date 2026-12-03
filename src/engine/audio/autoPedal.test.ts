import { describe, expect, it } from 'vitest';
import type { TimedNote } from './AccompanimentScheduler';
import { withAutoPedal } from './autoPedal';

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
