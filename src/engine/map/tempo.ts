import type { TempoPoint } from './types';

interface Segment {
  tick: number;
  ms: number;
  /** bpm × ppq: ticks per minute. Multiplying before dividing keeps whole-beat times exact. */
  ticksPerMinute: number;
}

/** MIDI's default when a file declares no tempo. */
const DEFAULT_BPM = 120;
const MS_PER_MINUTE = 60_000;

/**
 * Piecewise-linear tick ↔ millisecond conversion over a tempo map.
 */
export class TempoMap {
  private readonly segments: Segment[];

  constructor(points: readonly TempoPoint[], readonly ppq: number) {
    if (!(ppq > 0)) throw new RangeError(`ppq must be positive, got ${ppq}`);

    // Sort, keep the last point declared at any given tick, and guarantee one at tick 0.
    const byTick = new Map<number, number>();
    for (const p of [...points].sort((a, b) => a.tick - b.tick)) {
      if (!(p.bpm > 0)) throw new RangeError(`bpm must be positive, got ${p.bpm} at tick ${p.tick}`);
      byTick.set(Math.max(0, p.tick), p.bpm);
    }
    if (!byTick.has(0)) byTick.set(0, byTick.size > 0 ? [...byTick.values()][0]! : DEFAULT_BPM);

    const sorted = [...byTick.entries()].sort((a, b) => a[0] - b[0]);
    this.segments = [];
    let ms = 0;
    for (let i = 0; i < sorted.length; i++) {
      const [tick, bpm] = sorted[i]!;
      const ticksPerMinute = bpm * ppq;
      this.segments.push({ tick, ms, ticksPerMinute });
      const next = sorted[i + 1];
      if (next) ms += ((next[0] - tick) * MS_PER_MINUTE) / ticksPerMinute;
    }
  }

  tickToMs(tick: number): number {
    const seg = this.segments[this.findByTick(tick)]!;
    return seg.ms + ((tick - seg.tick) * MS_PER_MINUTE) / seg.ticksPerMinute;
  }

  msToTick(ms: number): number {
    const seg = this.segments[this.findByMs(ms)]!;
    return seg.tick + ((ms - seg.ms) * seg.ticksPerMinute) / MS_PER_MINUTE;
  }

  /** Index of the last segment starting at or before `tick` (segment 0 for negative ticks). */
  private findByTick(tick: number): number {
    let lo = 0;
    let hi = this.segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (this.segments[mid]!.tick <= tick) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  private findByMs(ms: number): number {
    let lo = 0;
    let hi = this.segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (this.segments[mid]!.ms <= ms) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
}
