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

/** Length of one bar of `meter`, in ticks. */
export function barTicksOf(meter: readonly [number, number], ppq: number): number {
  return ((ppq * 4) / meter[1]) * meter[0];
}

/**
 * Where the map's pickup bar ends (the song's first downbeat), or 0 when it
 * has none. A pickup is a first bar shorter than the bars after it: the meter
 * changes at or before the end of the first bar, earlier than a bar of the new
 * meter would end (a 1/8 bar at tick 0, then 12/8 from tick 192). `meters`
 * sorted by tick, the first at 0.
 */
export function pickupTicks(meters: readonly MeterPoint[], ppq: number): number {
  const [first, next] = meters;
  if (!first || !next || first.tick !== 0) return 0;
  const end = next.tick;
  return end > 0 && end <= barTicksOf(first.meter, ppq) + EPSILON && end < barTicksOf(next.meter, ppq) - EPSILON ? end : 0;
}

/**
 * Bars and beats over a map's meter changes. Bar 0 starts at tick 0. Ticks
 * before 0 continue the song's meter backwards (the first meter, or the one
 * after a pickup bar), so a count-in has the song's beats too. Those bars line
 * up with the song's first downbeat, so with a pickup the bar right before
 * tick 0 is short by the pickup's length and the count-in's beats fall on the
 * song's pulse.
 */
export class MeterGrid {
  private readonly segments: MeterSegment[];
  /** The song's meter: the bars before tick 0 continue it backwards from its first downbeat. */
  private readonly lead: MeterSegment;
  /** Where the pickup bar ends (the first downbeat), 0 without one. Bar 0 is the pickup when there's one. */
  readonly pickupEnd: number;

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

    const points = [...byTick.entries()].sort((a, b) => a[0] - b[0]).map(([tick, meter]) => ({ tick, meter }));
    this.segments = [];
    for (const { tick, meter: [beats, den] } of points) {
      const beatTicks = (ppq * 4) / den;
      const prev = this.segments[this.segments.length - 1];
      // A meter change in the middle of a bar ends that bar early.
      const bar = prev ? prev.bar + Math.ceil((tick - prev.tick) / prev.barTicks - EPSILON) : 0;
      this.segments.push({ tick, bar, barTicks: beatTicks * beats, beatTicks, beats });
    }
    this.pickupEnd = pickupTicks(points, ppq);
    this.lead = this.segments[this.pickupEnd > 0 ? 1 : 0]!;
  }

  /** The bar containing `tick`. */
  barAt(tick: number): Bar {
    if (tick < -EPSILON) return this.leadBar(Math.min(-1, Math.floor((tick - this.lead.tick) / this.lead.barTicks + EPSILON)));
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
   * Where a one-bar count-in into `tick` starts: a full bar of the bar before
   * it. Into a pickup bar (or the downbeat right after it) it's a bar of the
   * song's meter instead, starting on the bar line nearest a full bar back, so
   * the pickup takes its place in a counted bar: a short pickup finishes the
   * count-in's bar, a long one gets a whole bar of count before its own.
   */
  countInStart(tick: number): number {
    const before = this.barAt(tick - 1);
    if (this.pickupEnd === 0 || before.index > 0) return tick - before.beatTicks * before.beats;
    const { tick: downbeat, barTicks } = this.lead;
    const bars = 1 + Math.max(0, Math.floor((downbeat - tick) / barTicks + 0.5));
    return downbeat - bars * barTicks;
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
    if (bar.endTick < -EPSILON) return this.leadBar(bar.index + 1);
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

  /** A bar before tick 0, counted back from the song's first downbeat (bar -1 ends at tick 0). */
  private leadBar(index: number): Bar {
    const { tick, barTicks, beatTicks, beats } = this.lead;
    const startTick = tick + index * barTicks;
    return { index, startTick, endTick: Math.min(startTick + barTicks, 0), beatTicks, beats };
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
