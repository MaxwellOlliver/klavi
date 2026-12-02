import type { MeterPoint } from '../map/types';

/**
 * Grid step as a fraction of a whole note: 4 = quarter notes, 16 = sixteenths,
 * 12 = eighth-note triplets. 0 = no grid (free placement).
 */
export type SnapDivision = 0 | 1 | 2 | 4 | 8 | 16 | 32 | 6 | 12 | 24;

export const SNAP_CHOICES: readonly { value: SnapDivision; label: string }[] = [
  { value: 1, label: '1/1' },
  { value: 2, label: '1/2' },
  { value: 4, label: '1/4' },
  { value: 8, label: '1/8' },
  { value: 16, label: '1/16' },
  { value: 32, label: '1/32' },
  { value: 6, label: '1/4 T' },
  { value: 12, label: '1/8 T' },
  { value: 24, label: '1/16 T' },
  { value: 0, label: 'Off' },
];

/** Length of one grid step in ticks (0 when the grid is off). */
export function stepTicks(ppq: number, division: SnapDivision): number {
  return division > 0 ? (ppq * 4) / division : 0;
}

export type GridLineKind = 'bar' | 'beat' | 'sub';

export interface Bar {
  /** 0-based; negative before the song starts (count-ins). */
  index: number;
  startTick: number;
  /** Where the next bar starts (earlier than startTick + barTicks if the meter changes mid-bar). */
  endTick: number;
  beatTicks: number;
  beats: number;
}

interface MeterSegment {
  tick: number;
  bar: number;
  barTicks: number;
  beatTicks: number;
  beats: number;
}

const DEFAULT_METER = [4, 4] as const;
/** Grid positions closer than this (in ticks) are the same position. */
const EPSILON = 1e-6;

/**
 * Bars and beats over a map's meter changes. Bar 0 starts at tick 0. Ticks
 * before 0 continue the first meter backwards, so a count-in has beats too.
 */
export class MeterGrid {
  private readonly segments: MeterSegment[];

  constructor(
    meters: readonly MeterPoint[],
    readonly ppq: number,
  ) {
    const byTick = new Map<number, readonly [number, number]>();
    for (const m of [...meters].sort((a, b) => a.tick - b.tick)) {
      const [num, den] = m.meter;
      if (num >= 1 && den >= 1) byTick.set(Math.max(0, Math.round(m.tick)), [Math.round(num), Math.round(den)]);
    }
    if (!byTick.has(0)) byTick.set(0, byTick.size > 0 ? [...byTick.values()][0]! : DEFAULT_METER);

    this.segments = [];
    for (const [tick, [beats, den]] of [...byTick.entries()].sort((a, b) => a[0] - b[0])) {
      const beatTicks = (ppq * 4) / den;
      const prev = this.segments[this.segments.length - 1];
      // A meter change in the middle of a bar ends that bar early.
      const bar = prev ? prev.bar + Math.ceil((tick - prev.tick) / prev.barTicks - EPSILON) : 0;
      this.segments.push({ tick, bar, barTicks: beatTicks * beats, beatTicks, beats });
    }
  }

  /** The bar containing `tick`. */
  barAt(tick: number): Bar {
    const i = this.segmentIndex(tick);
    const seg = this.segments[i]!;
    const offset = Math.floor((tick - seg.tick) / seg.barTicks + EPSILON);
    return this.bar(i, offset);
  }

  /** Bar and beat (both 1-based, as musicians count) and the ticks past that beat. */
  position(tick: number): { bar: number; beat: number; ticks: number } {
    const bar = this.barAt(tick);
    const rel = tick - bar.startTick;
    const beat = Math.floor(rel / bar.beatTicks + EPSILON);
    return { bar: bar.index + 1, beat: beat + 1, ticks: Math.max(0, rel - beat * bar.beatTicks) };
  }

  /**
   * Snap a tick to the grid, counting steps from the start of its bar (so a
   * half-note grid in 3/4 still lands on every bar line).
   */
  snap(tick: number, step: number, mode: 'round' | 'floor' | 'ceil' = 'round'): number {
    if (!(step > 0)) return Math.round(tick);
    const bar = this.barAt(tick);
    const rel = tick - bar.startTick;
    const floor = bar.startTick + Math.floor(rel / step + EPSILON) * step;
    const ceil = Math.min(bar.startTick + Math.ceil(rel / step - EPSILON) * step, bar.endTick);
    if (mode === 'floor') return Math.round(floor);
    if (mode === 'ceil') return Math.round(ceil);
    return Math.round(tick - floor <= ceil - tick ? floor : ceil);
  }

  /**
   * Calls `visit` for every bar line, beat and grid subdivision in
   * [fromTick, toTick], in order. `subTicks` = 0 gives bars and beats only.
   * Allocates nothing per line, so it's safe to call every frame.
   */
  forEachLine(fromTick: number, toTick: number, subTicks: number, visit: (tick: number, kind: GridLineKind, bar: Bar) => void): void {
    let bar = this.barAt(fromTick);
    for (let guard = 0; bar.startTick <= toTick && guard < 100_000; guard++) {
      if (bar.startTick >= fromTick) visit(bar.startTick, 'bar', bar);
      const span = bar.endTick - bar.startTick;
      const step = subTicks > 0 && subTicks < bar.beatTicks ? subTicks : bar.beatTicks;
      for (let rel = step; rel < span - EPSILON; rel += step) {
        const tick = bar.startTick + rel;
        if (tick > toTick) return;
        if (tick < fromTick) continue;
        const onBeat = Math.abs(rel / bar.beatTicks - Math.round(rel / bar.beatTicks)) < EPSILON;
        visit(tick, onBeat ? 'beat' : 'sub', bar);
      }
      bar = this.nextBar(bar);
    }
  }

  private nextBar(bar: Bar): Bar {
    const i = this.segmentIndex(bar.endTick);
    const seg = this.segments[i]!;
    return this.bar(i, Math.round((bar.endTick - seg.tick) / seg.barTicks));
  }

  private bar(segmentIndex: number, offset: number): Bar {
    const seg = this.segments[segmentIndex]!;
    const startTick = seg.tick + offset * seg.barTicks;
    const next = this.segments[segmentIndex + 1];
    const endTick = next && offset >= 0 ? Math.min(startTick + seg.barTicks, next.tick) : startTick + seg.barTicks;
    return { index: seg.bar + offset, startTick, endTick, beatTicks: seg.beatTicks, beats: seg.beats };
  }

  private segmentIndex(tick: number): number {
    let lo = 0;
    let hi = this.segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (this.segments[mid]!.tick <= tick + EPSILON) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
}
