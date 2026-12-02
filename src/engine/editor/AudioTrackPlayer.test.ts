import { describe, expect, it } from 'vitest';
import { TransportClock } from '../clock/TransportClock';
import type { MapAudioClip } from '../map/types';
import { renderedRate } from './AudioSource';
import { AudioTrackPlayer, clipPlayback, type TrackOutput } from './AudioTrackPlayer';

describe('clipPlayback', () => {
  const clip: MapAudioClip = { sourceStartMs: 2000, sourceEndMs: 6000, startMs: 1000, rate: 2 }; // plays 1 s … 3 s

  it('starts at the clip when playback starts before it', () => {
    expect(clipPlayback(clip, 0, Infinity, 1)).toEqual({ atMs: 1000, untilMs: 3000, speed: 2, offsetSec: 1, playbackRate: 1 });
  });

  it('starts inside the clip, in stretched time', () => {
    // Song 1500 is 500 ms into the clip: 1000 ms into the file after its trim, at 2000 + 1000 = 3000 ms.
    expect(clipPlayback(clip, 1500, Infinity, 1)).toMatchObject({ atMs: 1500, offsetSec: 1.5 });
  });

  it('skips a clip that has finished', () => {
    expect(clipPlayback(clip, 3000, Infinity, 1)).toBeNull();
  });

  it('stops at the hold point, and plays nothing when held before the clip', () => {
    expect(clipPlayback(clip, 0, 2000, 1)).toMatchObject({ atMs: 1000, untilMs: 2000 });
    expect(clipPlayback(clip, 0, 1000, 1)).toBeNull();
  });

  it('plays the copy for the clip speed times the game speed', () => {
    const plain: MapAudioClip = { sourceStartMs: 0, sourceEndMs: 10_000, startMs: 0, rate: 1 };
    // At 50% the 4 s mark of the file is 8 s into the half-speed copy.
    expect(clipPlayback(plain, 4000, Infinity, 0.5)).toEqual({ atMs: 4000, untilMs: 10_000, speed: 0.5, offsetSec: 8, playbackRate: 1 });
    expect(clipPlayback(clip, 0, Infinity, 0.75)).toMatchObject({ speed: 1.5, offsetSec: 2000 / 1.5 / 1000 });
  });

  it('keeps file position in step with song time at any speed', () => {
    const odd: MapAudioClip = { sourceStartMs: 1234, sourceEndMs: 200_000, startMs: 500, rate: 1.037 };
    for (const transportRate of [0.25, 0.75, 1, 1.35]) {
      const plan = clipPlayback(odd, 700, Infinity, transportRate)!;
      // The copy is rendered at a rounded speed; playbackRate makes up the difference exactly.
      expect(plan.playbackRate * renderedRate(plan.speed)).toBeCloseTo(plan.speed, 12);
      for (const songMs of [700, 30_000, 150_000]) {
        const realSec = (songMs - plan.atMs) / transportRate / 1000;
        const fileMs = (plan.offsetSec + realSec * plan.playbackRate) * renderedRate(plan.speed) * 1000;
        expect(fileMs).toBeCloseTo(odd.sourceStartMs + (songMs - odd.startMs) * odd.rate, 6);
      }
    }
  });
});

// ── Player, on a fake AudioContext whose clock is performance time ───────

interface Event {
  kind: 'set' | 'ramp';
  value: number;
  time: number;
}

class FakeParam {
  value = 1;
  events: Event[] = [];
  setValueAtTime(value: number, time: number) {
    this.events.push({ kind: 'set', value, time });
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ kind: 'ramp', value, time });
  }
  cancelScheduledValues(time: number) {
    this.events = this.events.filter((e) => e.time < time);
  }
}

class FakeNode {
  connect<T>(target: T): T {
    return target;
  }
  disconnect() {}
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
}

class FakeSource extends FakeNode {
  buffer: { duration: number } | null = null;
  readonly playbackRate = new FakeParam();
  onended: (() => void) | null = null;
  started: { when: number; offset: number } | null = null;
  stoppedAt: number | null = null;
  gain: FakeGain | null = null;
  constructor(private readonly now: () => number) {
    super();
  }
  override connect<T>(target: T): T {
    if (target instanceof FakeGain) this.gain = target;
    return target;
  }
  start(when: number, offset: number) {
    this.started = { when, offset };
  }
  stop(when = this.now()) {
    this.stoppedAt = when;
  }
}

function setup(readyRates: number[] = [1]) {
  let perf = 0;
  /** How far the context clock has fallen behind performance time, s. */
  let lag = 0;
  const ctxNow = () => perf / 1000 - lag;
  const sources: FakeSource[] = [];
  const ctx = {
    get currentTime() {
      return ctxNow();
    },
    destination: new FakeNode(),
    createBufferSource: () => {
      const node = new FakeSource(ctxNow);
      sources.push(node);
      return node;
    },
    createGain: () => new FakeGain(),
  } as unknown as TrackOutput;
  // No output latency and no output timestamp yet: context time is performance time (in s), minus any stall.
  const output = {
    get currentTime() {
      return ctxNow();
    },
    baseLatency: 0,
    outputLatency: 0,
    getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }),
  };
  const clock = new TransportClock(output, () => perf);
  const ready = new Set(readyRates.map((r) => Math.round(r * 1000)));
  const source = { bufferFor: (rate: number) => (ready.has(Math.round(rate * 1000)) ? ({ duration: 600 } as AudioBuffer) : null) };
  const player = new AudioTrackPlayer(ctx);
  return {
    clock,
    player,
    source,
    sources,
    ready: (rate: number) => ready.add(Math.round(rate * 1000)),
    advance: (ms: number) => {
      perf += ms;
    },
    /** The audio clock stops for `sec` while performance time carries on. */
    stall: (sec: number) => {
      lag += sec;
    },
  };
}

const whole: MapAudioClip = { sourceStartMs: 0, sourceEndMs: 10_000, startMs: 0, rate: 1 };

describe('AudioTrackPlayer', () => {
  it('starts the clip on its beat after the lead-in', () => {
    const { clock, player, source, sources } = setup();
    clock.seek(-1500);
    clock.play();
    player.schedule(clock, [whole], source);
    expect(sources).toHaveLength(1);
    expect(sources[0]!.started).toEqual({ when: 1.5, offset: 0 });
    expect(sources[0]!.stoppedAt).toBeCloseTo(11.5, 9);
    expect(sources[0]!.gain!.gain.events).toEqual([]); // starts at the clip start: no fade
  });

  it('follows the game speed', () => {
    const { clock, player, source, sources } = setup([0.5]);
    clock.setRate(0.5);
    clock.play();
    player.schedule(clock, [whole], source);
    expect(sources[0]!.started).toEqual({ when: 0, offset: 0 });
    expect(sources[0]!.stoppedAt).toBeCloseTo(20, 9); // 10 s of song at half speed
  });

  it('does nothing while the clock is paused', () => {
    const { clock, player, source, sources } = setup();
    player.schedule(clock, [whole], source);
    expect(sources).toHaveLength(0);
  });

  it('joins in on time when a speed finishes rendering', () => {
    const { clock, player, source, sources, ready, advance } = setup([]);
    clock.setRate(0.75);
    clock.play();
    player.schedule(clock, [whole], source);
    expect(sources).toHaveLength(0);
    advance(400);
    ready(0.75);
    player.hold();
    const node = sources[0]!;
    // 400 ms in at 75% is song 300 ms: 0.4 s into the 75% copy.
    expect(node.started!.when).toBeCloseTo(0.4, 9);
    expect(node.started!.offset).toBeCloseTo(0.4, 9);
    expect(node.gain!.gain.events.map((e) => e.kind)).toEqual(['set', 'ramp']); // fades in mid-clip
  });

  it('fades out at the wait-mode hold and plays on untouched when the chord comes early', () => {
    const { clock, player, source, sources, advance } = setup();
    clock.play();
    player.schedule(clock, [whole], source, 2000);
    const node = sources[0]!;
    expect(node.stoppedAt).toBeCloseTo(2, 9);
    expect(node.gain!.gain.events).toEqual([
      { kind: 'set', value: 1, time: expect.closeTo(1.97, 9) },
      { kind: 'ramp', value: 0, time: expect.closeTo(2, 9) },
    ]);

    advance(1800); // chord played 200 ms early: the hold moves on to the next chord
    player.hold(5000);
    expect(sources).toHaveLength(1);
    expect(node.stoppedAt).toBeCloseTo(5, 9);
    expect(node.gain!.gain.events.map((e) => e.time)).toEqual([expect.closeTo(4.97, 9), expect.closeTo(5, 9)]);

    player.hold(Infinity); // wait mode off
    expect(node.stoppedAt).toBeCloseTo(10, 9);
    expect(node.gain!.gain.events).toEqual([]);
  });

  it('picks up from the hold when the chord is played after the transport stopped there', () => {
    const { clock, player, source, sources, advance } = setup();
    clock.moveBarrier(2000);
    clock.play();
    player.schedule(clock, [whole], source, clock.barrier);
    advance(3000); // waiting on the chord at 2 s for a second
    expect(clock.nowMs()).toBe(2000);

    clock.moveBarrier(4000); // the chord is played
    player.hold(4000);
    expect(sources).toHaveLength(2);
    const fresh = sources[1]!;
    expect(fresh.started!.when).toBeCloseTo(3, 9);
    expect(fresh.started!.offset).toBeCloseTo(2, 9); // from the hold, not from where wall-clock time got to
    expect(fresh.stoppedAt).toBeCloseTo(5, 9);
  });

  it('a chord played in the last moment before the hold hands over to a fresh node', () => {
    const { clock, player, source, sources, advance } = setup();
    clock.play();
    player.schedule(clock, [whole], source, 2000);
    advance(1980); // the hold fade is already sounding
    player.hold(4000);
    expect(sources).toHaveLength(2);
    expect(sources[0]!.stoppedAt).toBeCloseTo(2, 9); // the old node finishes its fade
    expect(sources[1]!.started!.offset).toBeCloseTo(1.98, 9);
  });

  it('cancels a later clip when the hold moves in front of it', () => {
    const { clock, player, source, sources, advance } = setup();
    const second: MapAudioClip = { sourceStartMs: 0, sourceEndMs: 4000, startMs: 6000, rate: 1 };
    clock.play();
    player.schedule(clock, [whole, second], source);
    expect(sources).toHaveLength(2);
    advance(1000);
    player.hold(3000); // wait mode switched on
    expect(sources[1]!.stoppedAt).toBe(1); // never starts
    expect(sources[0]!.stoppedAt).toBeCloseTo(3, 9);
    advance(1000);
    player.hold(8000);
    expect(sources).toHaveLength(3);
    expect(sources[2]!.started).toEqual({ when: 6, offset: 0 });
    expect(sources[2]!.stoppedAt).toBeCloseTo(8, 9);
  });

  it('restarts a clip the audio clock has left behind', () => {
    const { clock, player, source, sources, advance, stall } = setup();
    clock.play();
    player.schedule(clock, [whole], source);
    advance(1000);
    player.check();
    expect(sources).toHaveLength(1); // in step: left alone

    stall(0.02); // output timestamp jitter: tolerated
    advance(300);
    player.check();
    expect(sources).toHaveLength(1);

    stall(0.3); // the context clock stopped while the transport carried on
    advance(600);
    player.check();
    expect(sources).toHaveLength(2);
    expect(sources[0]!.stoppedAt).toBeCloseTo(1.58 + 0.012, 9);
    // Song 1900 ms is heard now (context 1.58 s): the fresh node starts there, 1.9 s into the file.
    expect(sources[1]!.started!.when).toBeCloseTo(1.58, 9);
    expect(sources[1]!.started!.offset).toBeCloseTo(1.9, 9);
    expect(sources[1]!.stoppedAt).toBeCloseTo(1.58 + 8.1, 9);
  });

  it('stop() fades out and forgets the clock', () => {
    const { clock, player, source, sources, advance } = setup();
    clock.play();
    player.schedule(clock, [whole], source);
    advance(1000);
    player.stop();
    expect(sources[0]!.stoppedAt).toBeCloseTo(1.012, 9);
    player.hold();
    expect(sources).toHaveLength(1);
  });
});
