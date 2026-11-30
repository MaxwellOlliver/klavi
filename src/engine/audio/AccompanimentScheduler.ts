import type { TransportClock } from '../clock/TransportClock';

export interface TimedNote {
  timeMs: number;
  durationMs: number;
  note: number;
  velocity: number;
}

/** smplr instruments fit this shape; AudioEngine.accompaniment adapts one. */
export interface ScheduledInstrument {
  start(event: { note: number; velocity: number; time: number; duration: number }): unknown;
  /** Cut everything this instrument has playing or queued. */
  stop(): void;
}

/** Wall-clock ms of audio queued ahead of the transport. */
export const LOOKAHEAD_MS = 150;
/** setInterval rather than rAF, so scheduling keeps going if a frame stalls. */
export const TICK_MS = 25;

/**
 * Lookahead scheduler for the parts the game plays. It never schedules past
 * the wait-mode barrier, so the accompaniment doesn't run ahead while the
 * player is looking for a chord.
 */
export class AccompanimentScheduler {
  private cursor = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  /** Notes before this song time have been scheduled (or skipped by a resync). */
  private scheduledUntil = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly clock: TransportClock,
    private notes: readonly TimedNote[], // sorted by timeMs
    private readonly instrument: ScheduledInstrument,
  ) {}

  start(): void {
    this.resync();
    this.timer ??= setInterval(() => this.pump(), TICK_MS);
  }

  dispose(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.instrument.stop();
  }

  /** After pause / seek / rate change: drop queued audio and find the new position. */
  resync(): void {
    this.instrument.stop();
    this.scheduledUntil = this.clock.nowMs();
    this.cursor = lowerBound(this.notes, this.scheduledUntil);
  }

  /**
   * Swap in an edited note list while playing. Notes already queued keep
   * sounding and aren't queued twice; edits ahead of the playhead are picked up.
   */
  replaceNotes(notes: readonly TimedNote[]): void {
    this.notes = notes;
    this.cursor = lowerBound(notes, this.scheduledUntil);
  }

  /** Schedule everything inside the lookahead window. Call right after moving the barrier, too. */
  pump(): void {
    if (!this.clock.isRunning) return;
    const now = this.clock.nowMs();
    const rate = this.clock.playbackRate;
    const horizon = Math.min(now + LOOKAHEAD_MS * rate, this.clock.barrier);

    // Strict `<`: accompaniment notes *at* the barrier wait for the player's chord.
    while (this.cursor < this.notes.length && this.notes[this.cursor]!.timeMs < horizon) {
      const n = this.notes[this.cursor++]!;
      this.instrument.start({
        note: n.note,
        velocity: n.velocity,
        time: this.clock.toCtxTime(n.timeMs),
        duration: n.durationMs / 1000 / rate,
      });
    }
    this.scheduledUntil = Math.max(this.scheduledUntil, horizon);
  }
}

export function lowerBound(notes: readonly TimedNote[], t: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid]!.timeMs < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
