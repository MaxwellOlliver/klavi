import type { TempoMap } from './tempo';
import type { MapEvent, MapEventKind } from './types';

/**
 * Run events: stretches of a song where the run plays by different rules,
 * placed by the mapper (Studio's events lane).
 *
 * - spotlight: every note that starts inside it scores double (the score
 *   only: accuracy and grades use plain points);
 * - freestyle: the player plays whatever they like. Its notes still fall, as
 *   ghosts, for anyone who wants to play them as written, but none of them is
 *   judged: no misses, no combo break, left out of the total.
 */

export const EVENT_KINDS: readonly MapEventKind[] = ['spotlight', 'freestyle'];

export const isEventKind = (value: unknown): value is MapEventKind =>
  typeof value === 'string' && (EVENT_KINDS as readonly string[]).includes(value);

/** What each event does to the score of the notes that start inside it. */
export const EVENT_MULTIPLIER: Readonly<Record<MapEventKind, number>> = { spotlight: 2, freestyle: 1 };

/** What the game, Studio and the results call each kind. */
export const EVENT_NAMES: Readonly<Record<MapEventKind, string>> = { spotlight: 'Spotlight', freestyle: 'Freestyle' };

/** An event in song ms, for the engine. */
export interface EventMs {
  kind: MapEventKind;
  startMs: number;
  endMs: number;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Whole ticks from 0, sorted, empty ones dropped. Events never overlap: one
 * that starts inside the one before starts where that one ends instead (and
 * is dropped if nothing is left). Two may touch, like a Spotlight running
 * straight into a Freestyle.
 */
export function normalizeEvents(events: readonly MapEvent[]): MapEvent[] {
  const sorted = events
    .map((e) => {
      const tick = Math.max(0, Math.round(e.tick));
      return { kind: e.kind, tick, end: Math.round(e.tick + e.durationTicks) };
    })
    .filter((e) => e.end > e.tick)
    .sort((a, b) => a.tick - b.tick || a.end - b.end);
  const out: { kind: MapEventKind; tick: number; end: number }[] = [];
  for (const e of sorted) {
    const last = out[out.length - 1];
    const tick = last ? Math.max(e.tick, last.end) : e.tick;
    if (e.end > tick) out.push({ kind: e.kind, tick, end: e.end });
  }
  return out.map((e) => ({ tick: e.tick, durationTicks: e.end - e.tick, kind: e.kind }));
}

/**
 * The events from untrusted JSON: invalid ones (and kinds this version
 * doesn't know) are dropped. Anything but a list, or a list with nothing
 * usable left, means the map has none.
 */
export function parseEvents(value: unknown): MapEvent[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const events: MapEvent[] = [];
  for (const e of value) {
    if (typeof e === 'object' && e !== null && isNum(e.tick) && isNum(e.durationTicks) && isEventKind(e.kind))
      events.push({ tick: e.tick, durationTicks: e.durationTicks, kind: e.kind });
  }
  const normalized = normalizeEvents(events);
  return normalized.length ? normalized : undefined;
}

/** The events in song ms, sorted. */
export function eventsToMs(events: readonly MapEvent[], tempo: TempoMap): EventMs[] {
  return events.map((e) => ({ kind: e.kind, startMs: tempo.tickToMs(e.tick), endMs: tempo.tickToMs(e.tick + e.durationTicks) }));
}

/** Index of the event running at song time `ms` (start inclusive, end exclusive), or -1. Events are sorted and apart. */
export function eventIndexAt(events: readonly EventMs[], ms: number): number {
  let lo = 0;
  let hi = events.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const e = events[mid]!;
    if (ms < e.startMs) hi = mid - 1;
    else if (ms >= e.endMs) lo = mid + 1;
    else return mid;
  }
  return -1;
}

/** The kind of event running at song time `ms`, or null. */
export function eventKindAt(events: readonly EventMs[], ms: number): MapEventKind | null {
  const i = eventIndexAt(events, ms);
  return i === -1 ? null : events[i]!.kind;
}
