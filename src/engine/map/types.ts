/**
 * Klavi map format, version 1.
 *
 * Time is stored in ticks plus a tempo map (like MIDI), so importing a .mid is
 * lossless and fixing a tempo keeps every note on its beat. Everything is
 * converted to milliseconds once, at load time (see compile.ts).
 */

export type Hand = 'L' | 'R';
export type PartRole = 'player' | 'accompaniment';
export type MapLicense = 'public-domain' | 'cc-by' | 'cc-by-sa' | 'original' | 'unknown';

export interface InstrumentRef {
  kind: 'sampled-piano' | 'soundfont';
  id: string;
}

export interface MapNote {
  tick: number;
  /** MIDI note number, 21 (A0) … 108 (C8). */
  note: number;
  durationTicks: number;
  /** 1 … 127 */
  velocity: number;
}

export interface MapPart {
  id: string;
  /** "Right hand", "Left hand", "Strings"… */
  name: string;
  defaultRole: PartRole;
  hand?: Hand;
  instrument: InstrumentRef;
  /** Sorted by tick. */
  notes: MapNote[];
}

export interface TempoPoint {
  tick: number;
  bpm: number;
}

export interface MeterPoint {
  tick: number;
  meter: readonly [numerator: number, denominator: number];
}

export interface KlaviMap {
  formatVersion: 1;
  meta: {
    title: string;
    composer?: string;
    arranger?: string;
    mapper?: string;
    license: MapLicense;
    /** Where the notes came from, e.g. a Mutopia URL or "Imported: file.mid". */
    source?: string;
  };
  /** Ticks per quarter note. */
  ppq: number;
  tempo: TempoPoint[];
  meters: MeterPoint[];
  /** Lowest/highest MIDI note in the map: the keyboard size it needs. */
  range: { low: number; high: number };
  parts: MapPart[];
}

/** Smallest keyboard Klavi supports (decided: 49 keys, no octave folding). */
export const MIN_SUPPORTED_KEYS = 49;

export function computeRange(parts: readonly MapPart[]): { low: number; high: number } {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const part of parts) {
    for (const n of part.notes) {
      if (n.note < low) low = n.note;
      if (n.note > high) high = n.note;
    }
  }
  if (!Number.isFinite(low)) return { low: 60, high: 72 };
  return { low, high };
}

/** Number of keys a map spans, inclusive. */
export function rangeSpan(range: { low: number; high: number }): number {
  return range.high - range.low + 1;
}
