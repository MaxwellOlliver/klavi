import type { TransportClock } from '../clock/TransportClock';
import type { MapAudioClip } from '../map/types';
import { renderedRate, type AudioSource } from './AudioSource';
import { clipEndMs } from './doc';

/** What to play of one clip. */
export interface ClipPlayback {
  /** Song ms it starts sounding: the clip start, or `fromMs` when starting inside the clip. */
  atMs: number;
  /** Song ms it stops: the clip end, or the hold point if that comes first. */
  untilMs: number;
  /** Speed of the clip's audio: its own speed times the transport's. */
  speed: number;
  /** Where to start in the copy of the file rendered for `speed` (AudioSource.bufferFor), in seconds. */
  offsetSec: number;
  /** playbackRate for that copy. Copies are rendered at speeds rounded to 0.001; this makes up the rest. */
  playbackRate: number;
}

/**
 * What to play of `clip` when the transport (at `transportRate`) starts at
 * song time `fromMs` and must stop by `untilMs`, or null if nothing is left.
 *
 * Song time runs `transportRate` times as fast as real time, and the clip
 * plays `clip.rate` ms of the file per song ms, so its audio runs at
 * `clip.rate * transportRate` with the pitch kept.
 */
export function clipPlayback(clip: MapAudioClip, fromMs: number, untilMs: number, transportRate: number): ClipPlayback | null {
  const atMs = Math.max(clip.startMs, fromMs);
  const endMs = Math.min(clipEndMs(clip), untilMs);
  if (!(endMs > atMs)) return null;
  const speed = clip.rate * transportRate;
  const rendered = renderedRate(speed);
  const fileMs = clip.sourceStartMs + (atMs - clip.startMs) * clip.rate;
  return { atMs, untilMs: endMs, speed, offsetSec: fileMs / rendered / 1000, playbackRate: speed / rendered };
}

/** The slice of AudioContext the player uses; narrowed so tests can fake it. */
export interface TrackOutput {
  readonly currentTime: number;
  readonly destination: AudioNode;
  createBufferSource(): AudioBufferSourceNode;
  createGain(): GainNode;
}

export type TrackClock = Pick<TransportClock, 'nowMs' | 'toCtxTime' | 'isRunning' | 'playbackRate'>;
export type TrackSource = Pick<AudioSource, 'bufferFor'>;

/** Fade into a hold (wait mode), so the recording doesn't click off mid-note. */
const HOLD_FADE_S = 0.03;
/** Fade when starting inside a clip (resume, release from a hold). */
const ENTRY_FADE_S = 0.008;
/** Default fade for stop() (pause, reschedule). */
const STOP_FADE_S = 0.012;
/**
 * A voice due to stop sooner than this isn't moved in place: its hold fade
 * may already be sounding. A fresh voice takes over from the current position.
 */
const MIN_LEAD_S = HOLD_FADE_S + 0.015;
/** How far a playing clip may drift off the transport before check() restarts it in the right place. */
const MAX_DRIFT_S = 0.04;
/** How often check() looks. */
const CHECK_EVERY_S = 0.25;

interface Voice {
  node: AudioBufferSourceNode;
  gain: GainNode;
  /** Song ms it starts sounding. */
  atMs: number;
  /** Context time this node plays song time `atMs` (before skipping what was already past). */
  anchorCtx: number;
  /** Transport rate it was scheduled for. */
  rate: number;
  /** Context time the node starts. */
  startAt: number;
  /** Context time the node stops. */
  stopAt: number;
  /** Context time the hold fade starts, or Infinity when it plays to the clip end. */
  fadeAt: number;
  /** Song ms where its clip ends. */
  endMs: number;
}

/**
 * Plays an audio track's clips in time with the transport. A song has only a
 * few clips, so each gets one node from the current position to its end
 * rather than a lookahead.
 *
 * hold() stops the track at a song time (wait mode's barrier). The stop of a
 * playing node can be moved later as long as it hasn't happened, so when the
 * player hits the chord before the barrier the recording plays on untouched.
 * A node that has stopped can't restart, so after the hold a fresh one picks
 * up from the barrier.
 */
export class AudioTrackPlayer {
  private readonly out: GainNode;
  /** One per clip, by index; null when the clip isn't sounding or scheduled. */
  private voices: (Voice | null)[] = [];
  private clock: TrackClock | null = null;
  private clips: readonly MapAudioClip[] = [];
  private source: TrackSource | null = null;
  private holdMs = Number.POSITIVE_INFINITY;
  private nextCheckAt = 0;

  constructor(
    private readonly ctx: TrackOutput,
    destination: AudioNode = ctx.destination,
  ) {
    this.out = ctx.createGain();
    this.out.connect(destination);
  }

  /**
   * Play `clips` from the clock's position, replacing whatever was playing.
   * Does nothing while the clock is paused. Clips whose speed is still
   * rendering join in when hold() is called again.
   */
  schedule(clock: TrackClock, clips: readonly MapAudioClip[], source: TrackSource | null, holdMs = Number.POSITIVE_INFINITY): void {
    this.stop();
    this.clock = clock;
    this.clips = clips;
    this.source = source;
    this.hold(holdMs);
  }

  /**
   * Stop the track at song time `holdMs` (Infinity: play to the end), moving
   * the stop of the nodes already scheduled. Also starts whatever should be
   * sounding but isn't: the song continuing after a hold, or a clip whose
   * speed has just finished rendering.
   */
  hold(holdMs = this.holdMs): void {
    this.holdMs = holdMs;
    const { clock, source } = this;
    if (!clock || !source || !clock.isRunning) return;
    const nowMs = clock.nowMs();
    const ctxNow = this.ctx.currentTime;
    for (let i = 0; i < this.clips.length; i++) {
      const voice = this.voices[i];
      if (voice && voice.stopAt > ctxNow + MIN_LEAD_S) {
        if (holdMs > voice.atMs) {
          this.setStop(voice, Math.min(voice.endMs, holdMs));
          continue;
        }
        this.fadeOut(voice, ctxNow, STOP_FADE_S); // held before it was due to start (wait mode switched on)
      }
      // Over, about to stop or never scheduled: a fresh node takes over. An old one finishes its own fade.
      this.voices[i] = this.startVoice(this.clips[i]!, nowMs, holdMs, clock, source, ctxNow);
    }
  }

  /**
   * Restart clips that have drifted off the transport. The AudioContext clock
   * can stall (an audio device hiccup, a page in the background) while the
   * transport keeps time, and a playing node can't be nudged. Call it every
   * frame; it only looks a few times a second.
   */
  check(): void {
    const { clock, source } = this;
    const ctxNow = this.ctx.currentTime;
    if (!clock || !source || !clock.isRunning || ctxNow < this.nextCheckAt) return;
    this.nextCheckAt = ctxNow + CHECK_EVERY_S;
    const nowMs = clock.nowMs();
    let heardAt = Number.NaN;
    for (let i = 0; i < this.voices.length; i++) {
      const voice = this.voices[i];
      if (!voice || voice.startAt > ctxNow || voice.stopAt <= ctxNow + MIN_LEAD_S) continue; // only nodes playing on
      if (Number.isNaN(heardAt)) heardAt = clock.toCtxTime(nowMs);
      const drift = voice.anchorCtx + (nowMs - voice.atMs) / voice.rate / 1000 - heardAt;
      if (Math.abs(drift) <= MAX_DRIFT_S) continue;
      this.fadeOut(voice, ctxNow, STOP_FADE_S);
      this.voices[i] = this.startVoice(this.clips[i]!, nowMs, this.holdMs, clock, source, ctxNow);
    }
  }

  setGain(gain: number): void {
    this.out.gain.value = gain;
  }

  /** Silence the track (fading over `fadeSec`) and forget the clock. */
  stop(fadeSec = STOP_FADE_S): void {
    const t = this.ctx.currentTime;
    for (const voice of this.voices) if (voice) this.fadeOut(voice, t, fadeSec);
    this.voices = [];
    this.clock = null;
    this.source = null;
    this.clips = [];
    this.holdMs = Number.POSITIVE_INFINITY;
    this.nextCheckAt = 0;
  }

  dispose(): void {
    this.stop(0);
    this.out.disconnect();
  }

  /** Stop a voice now, fading over `fadeSec` if it's sounding. */
  private fadeOut(voice: Voice, t: number, fadeSec: number): void {
    const { node, gain } = voice;
    try {
      if (fadeSec > 0 && voice.startAt < t + fadeSec && voice.stopAt > t) {
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(gain.gain.value, t);
        gain.gain.linearRampToValueAtTime(0, t + fadeSec);
        node.stop(t + fadeSec);
      } else {
        node.stop(); // not started yet (it never will) or already over
      }
    } catch {
      // already stopped
    }
    voice.stopAt = Math.min(voice.stopAt, t + fadeSec);
  }

  private startVoice(clip: MapAudioClip, nowMs: number, holdMs: number, clock: TrackClock, source: TrackSource, ctxNow: number): Voice | null {
    const plan = clipPlayback(clip, nowMs, holdMs, clock.playbackRate);
    if (!plan) return null;
    const buffer = source.bufferFor(plan.speed);
    if (!buffer) return null;
    const anchorCtx = clock.toCtxTime(plan.atMs);
    const rate = clock.playbackRate;
    // Starting inside the clip: what should already be audible is skipped, so the track stays on time.
    const late = Math.max(0, ctxNow - anchorCtx);
    const startAt = anchorCtx + late;
    const offset = plan.offsetSec + late * plan.playbackRate;
    if (offset >= buffer.duration || anchorCtx + (plan.untilMs - plan.atMs) / rate / 1000 <= startAt + ENTRY_FADE_S) return null;

    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.playbackRate.value = plan.playbackRate;
    const gain = this.ctx.createGain();
    node.connect(gain);
    gain.connect(this.out);
    if (plan.atMs > clip.startMs || late > 0) {
      gain.gain.setValueAtTime(0, startAt);
      gain.gain.linearRampToValueAtTime(1, startAt + ENTRY_FADE_S);
    }
    node.onended = () => {
      node.disconnect();
      gain.disconnect();
    };
    node.start(startAt, offset);
    const voice: Voice = { node, gain, atMs: plan.atMs, anchorCtx, rate, startAt, stopAt: Number.POSITIVE_INFINITY, fadeAt: Number.POSITIVE_INFINITY, endMs: clipEndMs(clip) };
    this.setStop(voice, plan.untilMs);
    return voice;
  }

  /**
   * (Re)schedule when `voice` stops: at its clip's end, or fading out into a
   * hold. Timed on the node's own anchor, so the cut lands on the same spot
   * in the recording however the output timestamp jitters.
   */
  private setStop(voice: Voice, untilMs: number): void {
    const g = voice.gain.gain;
    if (Number.isFinite(voice.fadeAt)) g.cancelScheduledValues(voice.fadeAt); // the previous hold's fade
    voice.fadeAt = Number.POSITIVE_INFINITY;
    let stopAt = voice.anchorCtx + (untilMs - voice.atMs) / voice.rate / 1000;
    if (untilMs < voice.endMs) {
      // Never before the entry fade has finished (cancelling from fadeAt must leave that one alone).
      const fadeAt = Math.max(stopAt - HOLD_FADE_S, voice.startAt + ENTRY_FADE_S + 0.001, this.ctx.currentTime);
      stopAt = Math.max(stopAt, fadeAt + 0.005);
      g.setValueAtTime(1, fadeAt);
      g.linearRampToValueAtTime(0, stopAt);
      voice.fadeAt = fadeAt;
    }
    voice.node.stop(stopAt);
    voice.stopAt = stopAt;
  }
}
