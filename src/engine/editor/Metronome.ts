import { LOOKAHEAD_MS, TICK_MS } from '../audio/AccompanimentScheduler';
import type { TransportClock } from '../clock/TransportClock';

/** Calls `visit` for each beat with fromMs ≤ ms < toMs (song ms); `accent` marks the first beat of a bar. */
export type BeatSource = (fromMs: number, toMs: number, visit: (ms: number, accent: boolean) => void) => void;

export interface ClickVoice {
  /** Click at AudioContext time `time`. */
  click(time: number, accent: boolean): void;
  /** Silence every queued click. */
  stop(): void;
}

/**
 * Lookahead click scheduler: the same approach as AccompanimentScheduler, so
 * clicks are heard exactly on the beat (TransportClock.toCtxTime).
 */
export class Metronome {
  enabled = true;
  /** Beats before this song time click even when disabled: the count-in. */
  forceUntilMs = Number.NEGATIVE_INFINITY;
  private cursorMs = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly clock: TransportClock,
    private readonly beats: BeatSource,
    private readonly voice: ClickVoice,
  ) {}

  start(): void {
    this.resync();
    this.pump();
    this.timer ??= setInterval(() => this.pump(), TICK_MS);
  }

  dispose(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.voice.stop();
  }

  /** After a seek or a change to the beats (tempo, meter): drop queued clicks and start again from now. */
  resync(): void {
    this.voice.stop();
    this.cursorMs = this.clock.nowMs() - 1; // a beat exactly where playback starts still clicks
  }

  pump(): void {
    if (!this.clock.isRunning) return;
    const horizon = this.clock.nowMs() + LOOKAHEAD_MS * this.clock.playbackRate;
    if (horizon <= this.cursorMs) return;
    this.beats(this.cursorMs, horizon, (ms, accent) => {
      if (this.enabled || ms < this.forceUntilMs) this.voice.click(this.clock.toCtxTime(ms), accent);
    });
    this.cursorMs = horizon;
  }
}

/** A short synthesized tick, higher on the downbeat. */
export class WebAudioClick implements ClickVoice {
  private readonly accent: AudioBuffer;
  private readonly normal: AudioBuffer;
  private readonly out: GainNode;
  private readonly live = new Set<AudioBufferSourceNode>();

  constructor(
    private readonly ctx: AudioContext,
    destination: AudioNode = ctx.destination,
  ) {
    this.accent = tick(ctx, 1760);
    this.normal = tick(ctx, 1320);
    this.out = ctx.createGain();
    this.out.gain.value = 0.5;
    this.out.connect(destination);
  }

  set volume(v: number) {
    this.out.gain.value = v;
  }

  click(time: number, accent: boolean): void {
    const node = this.ctx.createBufferSource();
    node.buffer = accent ? this.accent : this.normal;
    node.connect(this.out);
    node.onended = () => {
      this.live.delete(node);
      node.disconnect();
    };
    node.start(Math.max(time, this.ctx.currentTime));
    this.live.add(node);
  }

  stop(): void {
    for (const node of this.live) {
      try {
        node.stop();
      } catch {
        // already stopped
      }
    }
    this.live.clear();
  }

  dispose(): void {
    this.stop();
    this.out.disconnect();
  }
}

function tick(ctx: BaseAudioContext, freq: number): AudioBuffer {
  const length = Math.round(ctx.sampleRate * 0.05);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const t = i / ctx.sampleRate;
    data[i] = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 90) * Math.min(1, i / 16);
  }
  return buffer;
}
