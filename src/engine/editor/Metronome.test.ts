import { describe, expect, it } from 'vitest';
import { TransportClock } from '../clock/TransportClock';
import { clipSchedule } from './AudioTrackPlayer';
import { Metronome, type BeatSource, type ClickVoice } from './Metronome';

/** A beat every 500 ms (120 bpm), accent every 4th. */
const beats: BeatSource = (from, to, visit) => {
  for (let b = Math.ceil(from / 500); b * 500 < to; b++) visit(b * 500, b % 4 === 0);
};

function setup() {
  let perf = 0;
  // The audio clock runs with performance time, so click times come out in perf ms.
  const output = {
    get currentTime() {
      return perf / 1000;
    },
    baseLatency: 0,
    outputLatency: 0,
    getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }),
  };
  const clock = new TransportClock(output, () => perf);
  const clicks: [number, boolean][] = [];
  const voice: ClickVoice = { click: (time, accent) => clicks.push([Math.round(time * 1000), accent]), stop: () => {} };
  const metronome = new Metronome(clock, beats, voice);
  return { clock, metronome, clicks, advance: (ms: number) => (perf += ms) };
}

describe('Metronome', () => {
  it('clicks each beat once, accenting downbeats, including a beat right where playback starts', () => {
    const { clock, metronome, clicks, advance } = setup();
    clock.play();
    metronome.resync();
    for (let i = 0; i < 20; i++) {
      metronome.pump();
      advance(100);
    }
    expect(clicks).toEqual([
      [0, true],
      [500, false],
      [1000, false],
      [1500, false],
      [2000, true],
    ]);
  });

  it('only clicks the count-in when switched off', () => {
    const { clock, metronome, clicks, advance } = setup();
    metronome.enabled = false;
    metronome.forceUntilMs = 0;
    clock.seek(-2000);
    clock.play();
    metronome.resync();
    for (let i = 0; i < 30; i++) {
      metronome.pump();
      advance(100);
    }
    // Song time -2000 is perf 0: four count-in beats, then silence from beat 1.
    expect(clicks.map(([t]) => t)).toEqual([0, 500, 1000, 1500]);
  });
});

describe('clipSchedule', () => {
  const clip = { id: 1, sourceStartMs: 2000, sourceEndMs: 6000, startMs: 1000, rate: 2 }; // plays 1 s … 3 s

  it('starts at the clip when playback starts before it', () => {
    expect(clipSchedule(clip, 0)).toEqual({ atMs: 1000, offsetMs: 1000, durationMs: 2000 });
  });

  it('starts inside the clip, in stretched time', () => {
    expect(clipSchedule(clip, 1500)).toEqual({ atMs: 1500, offsetMs: 1500, durationMs: 1500 });
  });

  it('skips a clip that has finished', () => {
    expect(clipSchedule(clip, 3000)).toBeNull();
  });
});
