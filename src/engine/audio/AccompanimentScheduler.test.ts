import { describe, expect, it } from 'vitest';
import { TransportClock } from '../clock/TransportClock';
import { AccompanimentScheduler, type ScheduledInstrument, type TimedNote } from './AccompanimentScheduler';

function setup(notes: TimedNote[]) {
  let perf = 0;
  const clock = new TransportClock(
    { currentTime: 0, baseLatency: 0, outputLatency: 0, getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }) },
    () => perf,
  );
  const started: number[] = [];
  let stops = 0;
  const instrument: ScheduledInstrument = {
    start: (e) => started.push(e.note),
    stop: () => {
      stops++;
    },
  };
  const scheduler = new AccompanimentScheduler(clock, notes, instrument);
  return { clock, scheduler, started, stops: () => stops, advance: (ms: number) => (perf += ms) };
}

const note = (timeMs: number, n: number): TimedNote => ({ timeMs, durationMs: 100, note: n, velocity: 64 });

describe('AccompanimentScheduler', () => {
  it('schedules only inside the lookahead window', () => {
    const { clock, scheduler, started, advance } = setup([note(0, 48), note(100, 50), note(400, 52)]);
    clock.play();
    scheduler.resync();
    scheduler.pump();
    expect(started).toEqual([48, 50]);
    advance(300);
    scheduler.pump();
    expect(started).toEqual([48, 50, 52]);
  });

  it('holds notes at or after the wait barrier until it moves', () => {
    const { clock, scheduler, started, advance } = setup([note(0, 48), note(100, 50), note(120, 52)]);
    clock.moveBarrier(100);
    clock.play();
    scheduler.resync();
    scheduler.pump();
    expect(started).toEqual([48]);
    advance(1000); // player is still searching
    scheduler.pump();
    expect(started).toEqual([48]);
    clock.moveBarrier(Number.POSITIVE_INFINITY);
    scheduler.pump();
    expect(started).toEqual([48, 50, 52]);
  });

  it('takes an edited note list without cutting or repeating queued notes', () => {
    const { clock, scheduler, started, stops, advance } = setup([note(0, 48), note(100, 50), note(400, 52)]);
    clock.play();
    scheduler.resync();
    scheduler.pump(); // queues 48 and 50 (lookahead 150)
    scheduler.replaceNotes([note(0, 48), note(100, 50), note(120, 51), note(300, 53), note(400, 52)]);
    expect(stops()).toBe(1); // only the resync's
    advance(300);
    scheduler.pump();
    expect(started).toEqual([48, 50, 53, 52]); // 51 was inside the window already queued, so it's skipped
  });

  it('cuts queued audio and re-finds its place on resync', () => {
    const { clock, scheduler, started, stops, advance } = setup([note(0, 48), note(500, 50), note(1000, 52)]);
    clock.play();
    advance(600);
    scheduler.resync();
    expect(stops()).toBe(1);
    scheduler.pump();
    expect(started).toEqual([]); // 1000 is beyond 600 + 150 lookahead
    advance(300);
    scheduler.pump();
    expect(started).toEqual([52]);
  });
});
