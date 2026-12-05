import type { TempoMap } from './tempo';
import type { PedalSpan } from './types';

/** The pedal going down or coming up at a tick (from a .mid's CC64, or a take). */
export interface PedalEvent {
  tick: number;
  down: boolean;
}

/** A pedal span in song ms, for playback. */
export interface PedalMs {
  startMs: number;
  endMs: number;
}

/** CC64 values from here up hold the dampers (half pedal rounds to on or off). */
export const PEDAL_DOWN_VALUE = 64;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Whole ticks, sorted, with empty spans dropped and overlapping ones merged.
 * Spans that only touch stay apart: the pedal coming up and going straight
 * back down at one tick clears the sound, which merging would lose.
 */
export function normalizePedal(spans: readonly PedalSpan[]): PedalSpan[] {
  const sorted = spans
    .map((s) => {
      const tick = Math.max(0, Math.round(s.tick));
      return { tick, end: Math.round(s.tick + s.durationTicks) };
    })
    .filter((s) => s.end > s.tick)
    .sort((a, b) => a.tick - b.tick || a.end - b.end);
  const out: { tick: number; end: number }[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.tick < last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out.map((s) => ({ tick: s.tick, durationTicks: s.end - s.tick }));
}

/**
 * Spans from a run of pedal events, in the order they happened. A press still
 * held at the end is let go at `endTick`. Repeats (down while down) are
 * ignored, so a half-pedalling stream of values reads as presses.
 */
export function pedalFromEvents(events: readonly PedalEvent[], endTick: number): PedalSpan[] {
  const spans: PedalSpan[] = [];
  let downAt: number | null = null;
  for (const e of events) {
    if (e.down && downAt === null) downAt = e.tick;
    else if (!e.down && downAt !== null) {
      spans.push({ tick: downAt, durationTicks: e.tick - downAt });
      downAt = null;
    }
  }
  if (downAt !== null) spans.push({ tick: downAt, durationTicks: endTick - downAt });
  return normalizePedal(spans);
}

/**
 * The pedal with everything between fromTick and toTick replaced by `take`
 * (what a recording played there). A press that carries on across either end
 * joins up with the take's, so holding the pedal into a retake isn't cut.
 */
export function replacePedal(pedal: readonly PedalSpan[], fromTick: number, toTick: number, take: readonly PedalSpan[]): PedalSpan[] {
  const kept: PedalSpan[] = [];
  for (const s of pedal) {
    const end = s.tick + s.durationTicks;
    if (end <= fromTick || s.tick >= toTick) kept.push(s);
    else {
      if (s.tick < fromTick) kept.push({ tick: s.tick, durationTicks: fromTick - s.tick });
      if (end > toTick) kept.push({ tick: toTick, durationTicks: end - toTick });
    }
  }
  const spans = normalizePedal([...kept, ...take]);
  // Join the presses that meet exactly at the take's edges.
  const out: PedalSpan[] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    const meetAt = last ? last.tick + last.durationTicks : NaN;
    if (last && meetAt === s.tick && (meetAt === fromTick || meetAt === toTick)) last.durationTicks += s.durationTicks;
    else out.push({ ...s });
  }
  return out;
}

/** The pedal from untrusted JSON: invalid spans are dropped, and anything but a list means none. */
export function parsePedal(value: unknown): PedalSpan[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const spans: PedalSpan[] = [];
  for (const s of value) {
    if (typeof s === 'object' && s !== null && isNum(s.tick) && isNum(s.durationTicks)) spans.push({ tick: s.tick, durationTicks: s.durationTicks });
  }
  return normalizePedal(spans);
}

/** The pedal in song ms, sorted. */
export function pedalToMs(pedal: readonly PedalSpan[], tempo: TempoMap): PedalMs[] {
  return pedal.map((s) => ({ startMs: tempo.tickToMs(s.tick), endMs: tempo.tickToMs(s.tick + s.durationTicks) }));
}
