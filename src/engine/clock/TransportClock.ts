import type { OutputClock, SongClock } from './SongClock';

type Now = () => number;

/**
 * Virtual transport for MIDI-native maps. It owns time instead of following an
 * audio file, so it can pause, seek, change rate and wait for the player.
 *
 * Song time advances with performance.now() (the timebase of MIDI and key event
 * timestamps); sounds are scheduled on the AudioContext clock via toCtxTime(),
 * which compensates for output latency using getOutputTimestamp().
 */
export class TransportClock implements SongClock {
  private anchorPerf: number;
  private anchorSongMs = 0;
  private rate = 1;
  private running = false;
  private barrierMs = Number.POSITIVE_INFINITY;

  constructor(
    private readonly output: OutputClock,
    private readonly now: Now = () => performance.now(),
  ) {
    this.anchorPerf = this.now();
  }

  fromPerfTime(perfMs: number): number {
    if (!this.running) return this.anchorSongMs;
    const t = this.anchorSongMs + (perfMs - this.anchorPerf) * this.rate;
    // Clamped, so wait mode freezes exactly on the barrier and the renderer never overshoots it.
    return Math.min(t, this.barrierMs);
  }

  nowMs(): number {
    return this.fromPerfTime(this.now());
  }

  get isRunning(): boolean {
    return this.running;
  }

  get playbackRate(): number {
    return this.rate;
  }

  get barrier(): number {
    return this.barrierMs;
  }

  /** True while wait mode holds the transport on its barrier. */
  get isWaiting(): boolean {
    return this.running && Number.isFinite(this.barrierMs) && this.nowMs() >= this.barrierMs;
  }

  /**
   * Start, or go on. `atPerfMs` starts it as if from that moment: it may be a
   * little in the past (a countdown that ended between frames), never ahead.
   */
  play(atPerfMs = this.now()): void {
    if (this.running) return;
    this.anchorPerf = Math.min(atPerfMs, this.now());
    this.running = true;
  }

  pause(): void {
    if (!this.running) return;
    this.reanchor();
    this.running = false;
  }

  seek(songMs: number): void {
    this.anchorSongMs = songMs;
    this.anchorPerf = this.now();
  }

  setRate(rate: number): void {
    if (!(rate > 0)) throw new RangeError(`rate must be positive, got ${rate}`);
    this.reanchor();
    this.rate = rate;
  }

  /**
   * Move the wait-mode barrier (Infinity = no barrier). If the transport is
   * frozen on the current barrier, it continues from there, not from wherever
   * wall-clock time has got to while the player was searching for the chord.
   */
  moveBarrier(nextBarrierMs: number): void {
    if (this.running && this.nowMs() >= this.barrierMs) {
      this.anchorSongMs = this.barrierMs;
      this.anchorPerf = this.now();
    }
    this.barrierMs = nextBarrierMs;
  }

  /** AudioContext time at which a sound must start to be *heard* at `songMs`. */
  toCtxTime(songMs: number): number {
    return this.perfToCtxTime(this.anchorPerf + (songMs - this.anchorSongMs) / this.rate);
  }

  /** AudioContext time at which a sound must start to be *heard* at performance time `perfAt`, whatever the song is doing. */
  perfToCtxTime(perfAt: number): number {
    const { contextTime = 0, performanceTime = 0 } = this.output.getOutputTimestamp();
    if (performanceTime === 0) {
      // Output not flowing yet: estimate from currentTime minus the known output latency.
      const latency = this.output.baseLatency + (this.output.outputLatency ?? 0);
      return this.output.currentTime + (perfAt - this.now()) / 1000 - latency;
    }
    return contextTime + (perfAt - performanceTime) / 1000;
  }

  private reanchor(): void {
    this.anchorSongMs = this.nowMs();
    this.anchorPerf = this.now();
  }
}
