/**
 * Klavi map format, version 1.
 *
 * Time is stored in ticks plus a tempo map (like MIDI), so importing a .mid is
 * lossless and fixing a tempo keeps every note on its beat. Everything is
 * converted to milliseconds once, at load time (see compile.ts).
 */

import type { MapTone } from './tone';

export type Hand = 'L' | 'R';
export type PartRole = 'player' | 'accompaniment';
export type MapLicense = 'public-domain' | 'cc-by' | 'cc-by-sa' | 'original' | 'unknown';
/** The map's colours, `#rrggbb`: its tile is a gradient from the first to the second when it has no cover. */
export type MapColors = readonly [from: string, to: string];
/** How hard a song is, 1 (easiest) … 5, as song select shows it. */
export type Difficulty = 1 | 2 | 3 | 4 | 5;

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

/**
 * A stretch of time the sustain pedal is held down. Half pedal counts as down
 * from the middle of its travel (64 of 127), like most pianos and synths.
 */
export interface PedalSpan {
  tick: number;
  durationTicks: number;
}

/** What a run event does (see events.ts): Spotlight doubles the score, Freestyle lets the player play anything. */
export type MapEventKind = 'spotlight' | 'freestyle';

/**
 * A run event: a stretch of the song that plays by different rules, placed
 * by the mapper. In ticks, so it keeps its beats like the notes.
 */
export interface MapEvent {
  tick: number;
  durationTicks: number;
  kind: MapEventKind;
}

export interface TempoPoint {
  tick: number;
  bpm: number;
}

export interface MeterPoint {
  tick: number;
  meter: readonly [numerator: number, denominator: number];
}

/**
 * One region of the song's audio file placed on the timeline. Audio lives in
 * real time (ms), not ticks: changing the tempo moves the grid and the notes,
 * never the recording.
 */
export interface MapAudioClip {
  /** The part of the audio file this clip plays (trim), in ms of the file. */
  sourceStartMs: number;
  sourceEndMs: number;
  /** Song ms where the clip starts playing. */
  startMs: number;
  /** Playback speed with the pitch kept: 1.25 plays 25% faster, so the clip is shorter. */
  rate: number;
}

/** The song's recording, for playing along. The audio file itself is kept next to the map, not in it. */
export interface MapAudio {
  fileName: string;
  /** 0…1 */
  gain: number;
  clips: MapAudioClip[];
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
    /**
     * The song's cover image, shown as its thumbnail: a base64 data URL
     * (PNG, JPEG, WebP or GIF; see isCoverImage). Kept small (Studio shrinks
     * uploads), so it lives in the map and travels with it everywhere.
     */
    cover?: string;
    /**
     * The song's colours, for its tile when it has no cover (see isMapColors).
     * Without them the tile takes a hue from the song's id, which changes
     * between copies of the map; these travel with it.
     */
    colors?: MapColors;
    /**
     * The difficulty the mapper gave the song (see isDifficulty), for every
     * hand choice. Without one, song select estimates it from how many notes
     * a second the chosen part has (songStats.ts).
     */
    difficulty?: Difficulty;
  };
  /** Ticks per quarter note. */
  ppq: number;
  tempo: TempoPoint[];
  meters: MeterPoint[];
  /** Lowest/highest MIDI note in the map: the keyboard size it needs. */
  range: { low: number; high: number };
  parts: MapPart[];
  /** Optional audio track (added by the editor; older maps have none). */
  audio?: MapAudio;
  /** The effects the notes play through (see tone.ts). Without one the map plays dry. */
  tone?: MapTone;
  /**
   * The sustain pedal as it was played (recorded in Studio or read from a
   * .mid): sorted spans that don't overlap. Only the sound uses it: it's never
   * judged and doesn't change the notes. Without it nobody recorded a pedal,
   * and the preview and Studio let each note ring a little instead
   * (audio/sustain.ts); an empty list is a pedal that was never pressed.
   */
  pedal?: PedalSpan[];
  /**
   * Run events (see events.ts): sorted, apart, at most touching. They change
   * how notes inside them are scored, so they're part of mapFingerprint.
   * Without any, the whole song plays by the usual rules.
   */
  events?: MapEvent[];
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
