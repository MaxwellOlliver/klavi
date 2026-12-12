import { describe, expect, it } from 'vitest';
import type { OutputClock } from './SongClock';
import { TransportClock } from './TransportClock';

function setup(output: Partial<OutputClock> = {}) {
  let perf = 1000;
  const fakeOutput: OutputClock = {
    currentTime: 0,
    baseLatency: 0.005,
    outputLatency: 0.02,
    getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }),
    ...output,
  };
  const clock = new TransportClock(fakeOutput, () => perf);
  return {
    clock,
    advance: (ms: number) => {
      perf += ms;
    },
    perf: () => perf,
  };
}

describe('TransportClock', () => {
  it('stands still until played, then follows wall-clock time', () => {
    const { clock, advance } = setup();
    clock.seek(-2000);
    advance(500);
    expect(clock.nowMs()).toBe(-2000);
    clock.play();
    advance(250);
    expect(clock.nowMs()).toBe(-1750);
  });

  it('maps event timestamps into song time', () => {
    const { clock, advance, perf } = setup();
    clock.play();
    advance(1000);
    expect(clock.fromPerfTime(perf() - 40)).toBe(960);
  });

  it('scales time by the playback rate and keeps position when the rate changes', () => {
    const { clock, advance } = setup();
    clock.play();
    advance(1000);
    clock.setRate(0.5);
    expect(clock.nowMs()).toBe(1000);
    advance(1000);
    expect(clock.nowMs()).toBe(1500);
  });

  it('pauses and resumes without jumping', () => {
    const { clock, advance } = setup();
    clock.play();
    advance(300);
    clock.pause();
    advance(5000);
    expect(clock.nowMs()).toBe(300);
    clock.play();
    advance(100);
    expect(clock.nowMs()).toBe(400);
  });

  it('goes on from a moment just past, never one ahead', () => {
    const { clock, advance, perf } = setup();
    clock.seek(2000);
    advance(500);
    clock.play(perf() - 12); // a countdown that ended 12 ms before this frame
    expect(clock.nowMs()).toBe(2012);
    clock.pause();
    clock.play(perf() + 100);
    expect(clock.nowMs()).toBe(2012);
  });

  it('freezes on the barrier and continues from it when the barrier moves', () => {
    const { clock, advance } = setup();
    clock.moveBarrier(500);
    clock.play();
    advance(2000); // player takes 1.5 s longer to find the chord
    expect(clock.nowMs()).toBe(500);
    expect(clock.isWaiting).toBe(true);

    clock.moveBarrier(800);
    expect(clock.nowMs()).toBe(500); // continues from the barrier, not from wall-clock 2000
    advance(100);
    expect(clock.nowMs()).toBe(600);
    expect(clock.isWaiting).toBe(false);
  });

  it('only moves the barrier when the player is early', () => {
    const { clock, advance } = setup();
    clock.moveBarrier(500);
    clock.play();
    advance(450);
    clock.moveBarrier(900); // chord played before it was reached
    advance(100);
    expect(clock.nowMs()).toBe(550);
  });

  it('schedules on the audio clock using the output timestamp', () => {
    const { clock, advance } = setup({
      // Frame at context time 10.0 s is audible at performance time 1000 ms.
      getOutputTimestamp: () => ({ contextTime: 10, performanceTime: 1000 }),
    });
    clock.play(); // anchor: perf 1000 ↔ song 0
    advance(0);
    expect(clock.toCtxTime(500)).toBeCloseTo(10.5, 6);
    clock.setRate(0.5);
    expect(clock.toCtxTime(500)).toBeCloseTo(11, 6);
  });

  it('schedules a moment of wall-clock time, even while paused', () => {
    const { clock } = setup({ getOutputTimestamp: () => ({ contextTime: 10, performanceTime: 1000 }) });
    clock.seek(5000);
    expect(clock.perfToCtxTime(1250)).toBeCloseTo(10.25, 6);
  });

  it('falls back to currentTime minus latency before audio output starts', () => {
    const { clock } = setup({ currentTime: 2 });
    clock.play();
    // 2 s + 0.5 s ahead − (5 ms base + 20 ms output latency)
    expect(clock.toCtxTime(500)).toBeCloseTo(2.475, 6);
  });
});
