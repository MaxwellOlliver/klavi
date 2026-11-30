import type { TransportClock } from '../clock/TransportClock';
import type { AudioSource } from './AudioSource';
import { clipEndMs, type AudioClip, type AudioTrack } from './doc';

export interface ClipSchedule {
  /** Song ms the clip starts sounding (the clip start, or `fromMs` when starting inside it). */
  atMs: number;
  /** Where to start in the clip's buffer (stretched to the clip's speed), ms. */
  offsetMs: number;
  durationMs: number;
}

/** What to play of `clip` when playback starts at song time `fromMs`, or null if the clip is already over. */
export function clipSchedule(clip: AudioClip, fromMs: number): ClipSchedule | null {
  const end = clipEndMs(clip);
  if (end <= fromMs) return null;
  const atMs = Math.max(clip.startMs, fromMs);
  return { atMs, offsetMs: clip.sourceStartMs / clip.rate + (atMs - clip.startMs), durationMs: end - atMs };
}

/**
 * Plays the audio track's clips in time with the transport. A song has only a
 * few clips, so everything is scheduled up front whenever playback starts or
 * the track changes, rather than with a lookahead.
 */
export class AudioTrackPlayer {
  private readonly out: GainNode;
  private live: AudioBufferSourceNode[] = [];

  constructor(
    private readonly ctx: AudioContext,
    destination: AudioNode = ctx.destination,
  ) {
    this.out = ctx.createGain();
    this.out.connect(destination);
  }

  /** Schedule every clip from the clock's current position. Clips whose speed is still rendering are left out. */
  schedule(clock: TransportClock, track: AudioTrack | null, source: AudioSource | null): void {
    this.stop();
    if (!track || !source || source.id !== track.sourceId || !clock.isRunning) return;
    this.setMix(track);
    const now = clock.nowMs();
    for (const clip of track.clips) {
      const plan = clipSchedule(clip, now);
      if (!plan) continue;
      const buffer = source.bufferFor(clip.rate);
      if (!buffer) continue;
      const node = this.ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(this.out);
      const when = clock.toCtxTime(plan.atMs);
      const late = Math.max(0, this.ctx.currentTime - when); // starting mid-clip: skip what's already past
      node.start(when + late, Math.min(plan.offsetMs / 1000 + late, buffer.duration), Math.max(0.001, plan.durationMs / 1000 - late));
      this.live.push(node);
    }
  }

  setMix(track: Pick<AudioTrack, 'gain' | 'muted'>): void {
    this.out.gain.value = track.muted ? 0 : track.gain;
  }

  stop(): void {
    for (const node of this.live) {
      try {
        node.stop();
      } catch {
        // never started
      }
      node.disconnect();
    }
    this.live = [];
  }

  dispose(): void {
    this.stop();
    this.out.disconnect();
  }
}
