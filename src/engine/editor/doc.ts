import { PIANO_HIGH, PIANO_LOW } from '../render/keyboardLayout';
import {
  computeRange,
  type Difficulty,
  type Hand,
  type KlaviMap,
  type MapAudioClip,
  type MapColors,
  type MapEvent,
  type MapEventKind,
  type MapNote,
  type MapPart,
  type MeterPoint,
  type PedalSpan,
  type TempoPoint,
} from '../map/types';
import { replacePedal } from '../map/pedal';
import type { MapTone } from '../map/tone';
import { pickupTicks } from './grid';

/**
 * The editor's working copy of a map. Immutable: every edit returns a new doc,
 * which is what makes undo a stack of docs. Notes keep the map's tick timing
 * (so a tempo change keeps them on their beats); the audio track is in ms.
 */

export interface EditorNote extends MapNote {
  /** Stable for the life of the doc, so selection survives edits. */
  id: number;
  partId: string;
}

export type EditorPart = Omit<MapPart, 'notes'>;

export interface AudioClip {
  id: number;
  /** The part of the file this clip plays (trim), in ms of the file. */
  sourceStartMs: number;
  sourceEndMs: number;
  /** Song ms where the clip starts. */
  startMs: number;
  /** Speed with the pitch kept; 1.25 = 25% faster and shorter. */
  rate: number;
}

export interface AudioTrack {
  /** Which loaded file this track plays (runtime only; files are matched again by name after a reload). */
  sourceId: number;
  fileName: string;
  sourceDurationMs: number;
  /** 0…1 */
  gain: number;
  muted: boolean;
  clips: AudioClip[];
}

export interface EditorDoc {
  meta: KlaviMap['meta'];
  ppq: number;
  tempo: TempoPoint[];
  meters: MeterPoint[];
  parts: EditorPart[];
  /** Sorted by tick, then pitch. */
  notes: EditorNote[];
  audio: AudioTrack | null;
  /** The map's effects; undefined until first changed, so opening an older map doesn't change it. */
  tone?: MapTone;
  /**
   * The sustain pedal as recorded or imported: sorted spans in ticks, so they
   * keep their beats like the notes. Undefined while none was recorded, and
   * playback then rings the notes as if the pedal were down (audio/sustain.ts).
   */
  pedal?: PedalSpan[];
  /** Run events (Spotlight, Freestyle): sorted, apart, at most touching. Undefined with none, like the map. */
  events?: MapEvent[];
  nextId: number;
}

export type NewNote = Omit<EditorNote, 'id'>;

export const DEFAULT_PPQ = 960;
export const MIN_BPM = 20;
export const MAX_BPM = 400;
export const MIN_RATE = 0.5;
export const MAX_RATE = 2;
/** Shortest clip a trim can leave. */
export const MIN_CLIP_MS = 50;

const PIANO = { kind: 'sampled-piano', id: 'splendid-grand' } as const;
const RIGHT: EditorPart = { id: 'rh', name: 'Right hand', defaultRole: 'player', hand: 'R', instrument: PIANO };
const LEFT: EditorPart = { id: 'lh', name: 'Left hand', defaultRole: 'player', hand: 'L', instrument: PIANO };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const byTime = (a: EditorNote, b: EditorNote) => a.tick - b.tick || a.note - b.note || a.id - b.id;

export function emptyDoc(title = 'Untitled'): EditorDoc {
  return {
    meta: { title, license: 'original' },
    ppq: DEFAULT_PPQ,
    tempo: [{ tick: 0, bpm: 120 }],
    meters: [{ tick: 0, meter: [4, 4] }],
    parts: [RIGHT, LEFT],
    notes: [],
    audio: null,
    nextId: 1,
  };
}

/** Every doc has a right- and a left-hand part to put new notes in. */
function withHandParts(parts: EditorPart[]): EditorPart[] {
  const result = [...parts];
  const has = (hand: Hand) => result.some((p) => p.defaultRole === 'player' && p.hand === hand);
  const freeId = (id: string) => (result.some((p) => p.id === id) ? `${id}-${result.length}` : id);
  if (!has('R')) result.unshift({ ...RIGHT, id: freeId('rh') });
  if (!has('L')) result.splice(1, 0, { ...LEFT, id: freeId('lh') });
  return result;
}

export function docFromMap(map: KlaviMap): EditorDoc {
  let nextId = 1;
  const notes: EditorNote[] = [];
  const parts: EditorPart[] = [];
  for (const { notes: partNotes, ...part } of map.parts) {
    parts.push(part);
    for (const n of partNotes) notes.push({ ...n, id: nextId++, partId: part.id });
  }
  notes.sort(byTime);

  let audio: AudioTrack | null = null;
  if (map.audio) {
    const sourceDurationMs = Math.max(0, ...map.audio.clips.map((c) => c.sourceEndMs));
    audio = {
      sourceId: 0, // not loaded yet
      fileName: map.audio.fileName,
      sourceDurationMs,
      gain: map.audio.gain,
      muted: false,
      clips: map.audio.clips.map((c) => ({ ...c, id: nextId++ })),
    };
  }

  const doc: EditorDoc = {
    meta: { ...map.meta },
    ppq: map.ppq,
    tempo: map.tempo.length ? map.tempo.map((t) => ({ ...t })) : [{ tick: 0, bpm: 120 }],
    meters: map.meters.length ? map.meters.map((m) => ({ ...m })) : [{ tick: 0, meter: [4, 4] }],
    parts: withHandParts(parts),
    notes,
    audio,
    nextId,
  };
  if (map.tone) doc.tone = map.tone;
  if (map.pedal) doc.pedal = map.pedal.map((p) => ({ ...p }));
  if (map.events?.length) doc.events = map.events.map((e) => ({ ...e }));
  return doc;
}

export function mapFromDoc(doc: EditorDoc): KlaviMap {
  const parts: MapPart[] = doc.parts
    .map((part) => ({
      ...part,
      notes: doc.notes
        .filter((n) => n.partId === part.id)
        .map(({ tick, note, durationTicks, velocity }) => ({ tick, note, durationTicks, velocity })),
    }))
    // Empty hand parts are only there to receive notes; leave them out of the map.
    .filter((p) => p.notes.length > 0);

  const map: KlaviMap = {
    formatVersion: 1,
    meta: { ...doc.meta },
    ppq: doc.ppq,
    tempo: doc.tempo.map((t) => ({ ...t })),
    meters: doc.meters.map((m) => ({ ...m })),
    range: computeRange(parts),
    parts,
  };
  if (doc.audio) {
    map.audio = {
      fileName: doc.audio.fileName,
      gain: doc.audio.gain,
      clips: doc.audio.clips.map(({ sourceStartMs, sourceEndMs, startMs, rate }) => ({ sourceStartMs, sourceEndMs, startMs, rate })),
    };
  }
  if (doc.tone) map.tone = doc.tone;
  if (doc.pedal) map.pedal = doc.pedal.map((p) => ({ ...p }));
  if (doc.events?.length) map.events = doc.events.map((e) => ({ ...e }));
  return map;
}

// ── Parts ─────────────────────────────────────────────────────────────

export function partForHand(doc: EditorDoc, hand: Hand): EditorPart {
  return doc.parts.find((p) => p.defaultRole === 'player' && p.hand === hand) ?? doc.parts[0]!;
}

export function partOf(doc: EditorDoc, partId: string): EditorPart | undefined {
  return doc.parts.find((p) => p.id === partId);
}

// ── Notes ─────────────────────────────────────────────────────────────

const clampNote = (n: number) => clamp(Math.round(n), PIANO_LOW, PIANO_HIGH);

export function addNotes(doc: EditorDoc, added: readonly NewNote[]): { doc: EditorDoc; ids: number[] } {
  let nextId = doc.nextId;
  const ids: number[] = [];
  const fresh = added.map((n) => {
    const id = nextId++;
    ids.push(id);
    return {
      ...n,
      id,
      tick: Math.max(0, Math.round(n.tick)),
      durationTicks: Math.max(1, Math.round(n.durationTicks)),
      note: clampNote(n.note),
      velocity: clamp(Math.round(n.velocity), 1, 127),
    };
  });
  return { doc: { ...doc, notes: [...doc.notes, ...fresh].sort(byTime), nextId }, ids };
}

export function deleteNotes(doc: EditorDoc, ids: ReadonlySet<number>): EditorDoc {
  if (ids.size === 0) return doc;
  return { ...doc, notes: doc.notes.filter((n) => !ids.has(n.id)) };
}

/** Apply `change` to the selected notes and keep the list sorted. */
export function updateNotes(doc: EditorDoc, ids: ReadonlySet<number>, change: (n: EditorNote) => Partial<MapNote & { partId: string }>): EditorDoc {
  if (ids.size === 0) return doc;
  let changed = false;
  const notes = doc.notes.map((n) => {
    if (!ids.has(n.id)) return n;
    const patch = change(n);
    const next = { ...n, ...patch };
    if (next.tick !== n.tick || next.note !== n.note || next.durationTicks !== n.durationTicks || next.velocity !== n.velocity || next.partId !== n.partId)
      changed = true;
    return next;
  });
  return changed ? { ...doc, notes: notes.sort(byTime) } : doc;
}

/**
 * Move notes by whole ticks and semitones. The move is limited as a group, so
 * a chord keeps its shape at the edges of the piano and the start of the song.
 */
export function moveNotes(doc: EditorDoc, ids: ReadonlySet<number>, dTick: number, dNote: number): EditorDoc {
  const moving = doc.notes.filter((n) => ids.has(n.id));
  if (moving.length === 0) return doc;
  let minTick = Infinity;
  let low = Infinity;
  let high = -Infinity;
  for (const n of moving) {
    minTick = Math.min(minTick, n.tick);
    low = Math.min(low, n.note);
    high = Math.max(high, n.note);
  }
  const dt = Math.max(Math.round(dTick), -minTick);
  const dn = clamp(Math.round(dNote), PIANO_LOW - low, PIANO_HIGH - high);
  if (dt === 0 && dn === 0) return doc;
  return updateNotes(doc, ids, (n) => ({ tick: n.tick + dt, note: n.note + dn }));
}

/**
 * Lengthen or shorten every selected note by `dTicks`, never below `minTicks`.
 * A note already shorter than that (a recorded one, or one sized with Alt)
 * keeps its own length as the floor: grabbing it never makes it longer by itself.
 */
export function resizeNotes(doc: EditorDoc, ids: ReadonlySet<number>, dTicks: number, minTicks: number): EditorDoc {
  const min = Math.max(1, Math.round(minTicks));
  return updateNotes(doc, ids, (n) => ({ durationTicks: Math.max(Math.min(min, n.durationTicks), Math.round(n.durationTicks + dTicks)) }));
}

/** Snap starts and ends to the grid; every note keeps at least one grid step. */
export function quantizeNotes(
  doc: EditorDoc,
  ids: ReadonlySet<number>,
  snap: (tick: number) => number,
  step: number,
): EditorDoc {
  if (!(step > 0)) return doc;
  return updateNotes(doc, ids, (n) => {
    const tick = Math.max(0, snap(n.tick));
    const end = Math.max(tick + step, snap(n.tick + n.durationTicks));
    return { tick, durationTicks: Math.round(end - tick) };
  });
}

export function setNotesPart(doc: EditorDoc, ids: ReadonlySet<number>, partId: string): EditorDoc {
  if (!partOf(doc, partId)) return doc;
  return updateNotes(doc, ids, () => ({ partId }));
}

/** Copies of `notes` moved so the earliest starts at `atTick`. */
export function pasteNotes(doc: EditorDoc, notes: readonly NewNote[], atTick: number): { doc: EditorDoc; ids: number[] } {
  if (notes.length === 0) return { doc, ids: [] };
  const first = Math.min(...notes.map((n) => n.tick));
  return addNotes(
    doc,
    notes.map((n) => ({ ...n, tick: n.tick - first + atTick })),
  );
}

/** Notes overlapping [fromTick, toTick) with pitches low…high. */
export function notesInBox(doc: EditorDoc, fromTick: number, toTick: number, low: number, high: number): number[] {
  const ids: number[] = [];
  for (const n of doc.notes) {
    if (n.tick >= toTick) break;
    if (n.tick + n.durationTicks > fromTick && n.note >= low && n.note <= high) ids.push(n.id);
  }
  return ids;
}

/** The last tick any note sounds. */
export function lastNoteTick(doc: EditorDoc): number {
  let end = 0;
  for (const n of doc.notes) end = Math.max(end, n.tick + n.durationTicks);
  return end;
}

// ── Tempo, meter, meta ────────────────────────────────────────────────

export const bpmOf = (doc: EditorDoc): number => doc.tempo[0]?.bpm ?? 120;

/** Set the starting tempo. Notes stay on their beats; the audio stays where it is. */
export function setTempo(doc: EditorDoc, bpm: number): EditorDoc {
  const value = clamp(Math.round(bpm * 100) / 100, MIN_BPM, MAX_BPM);
  if (!Number.isFinite(value) || value === bpmOf(doc)) return doc;
  const [, ...rest] = doc.tempo;
  return { ...doc, tempo: [{ tick: 0, bpm: value }, ...rest] };
}

const FOUR_FOUR = [4, 4] as const;

/**
 * The meter the song is in, which the toolbar shows and edits: the first one,
 * or after a pickup bar (see `pickupTicks`) the one after it.
 */
export function meterOf(doc: EditorDoc): readonly [number, number] {
  return doc.meters[pickupTicks(doc.meters, doc.ppq) > 0 ? 1 : 0]?.meter ?? FOUR_FOUR;
}

/** The pickup bar's meter, or null when the song starts on a full bar. */
export function pickupMeterOf(doc: EditorDoc): readonly [number, number] | null {
  return pickupTicks(doc.meters, doc.ppq) > 0 ? doc.meters[0]!.meter : null;
}

/**
 * Set the song's meter (see `meterOf`). A pickup bar stays as it is, unless the
 * new bars are no longer than it: then it can't be a pickup any more, and the
 * new meter starts at tick 0. Later meter changes stay.
 */
export function setMeter(doc: EditorDoc, beats: number, unit: number): EditorDoc {
  const meter = [clamp(Math.round(beats), 1, 32), unit] as const;
  const pickup = pickupTicks(doc.meters, doc.ppq);
  if (pickup > 0) {
    const [first, , ...rest] = doc.meters;
    const meters = [first!, { tick: pickup, meter }, ...rest];
    if (pickupTicks(meters, doc.ppq) === pickup) return { ...doc, meters };
  }
  const [, ...rest] = doc.meters.slice(pickup > 0 ? 1 : 0);
  return { ...doc, meters: [{ tick: 0, meter }, ...rest] };
}

export function setMeta(doc: EditorDoc, patch: Partial<EditorDoc['meta']>): EditorDoc {
  return { ...doc, meta: { ...doc.meta, ...patch } };
}

/** Set the map's effects (see map/tone.ts). Tones are immutable too: pass a new object to change one. */
export function setTone(doc: EditorDoc, tone: MapTone): EditorDoc {
  return doc.tone === tone ? doc : { ...doc, tone };
}

/** Set the cover image (a data URL), or remove it with null. */
export function setCover(doc: EditorDoc, cover: string | null): EditorDoc {
  const { cover: current, ...meta } = doc.meta;
  if ((current ?? null) === cover) return doc;
  return { ...doc, meta: cover === null ? meta : { ...meta, cover } };
}

/** Set the difficulty song select shows (1–5), or go back to its estimate with null. */
export function setDifficulty(doc: EditorDoc, difficulty: Difficulty | null): EditorDoc {
  const { difficulty: current, ...meta } = doc.meta;
  if ((current ?? null) === difficulty) return doc;
  return { ...doc, meta: difficulty === null ? meta : { ...meta, difficulty } };
}

// ── Sustain pedal ─────────────────────────────────────────────────────

/**
 * What a recording played on the pedal between fromTick and toTick replaces
 * whatever pedal was there. The first one gives the map a recorded pedal.
 */
export function recordPedal(doc: EditorDoc, fromTick: number, toTick: number, take: readonly PedalSpan[]): EditorDoc {
  return { ...doc, pedal: replacePedal(doc.pedal ?? [], fromTick, toTick, take) };
}

// Presses are edited by their index in doc.pedal. Every edit keeps them sorted and apart
// (two may touch: that's a re-pedal), so an index stays valid for the whole of a drag.

const pressEnd = (p: PedalSpan): number => p.tick + p.durationTicks;

function withPress(doc: EditorDoc, index: number, press: PedalSpan): EditorDoc {
  const pedal = doc.pedal!.slice();
  pedal[index] = press;
  return { ...doc, pedal };
}

/** Where press `index` may sit: after the one before it (or the song start) and before the next. */
function pressRoom(pedal: readonly PedalSpan[], index: number): { from: number; to: number } {
  return { from: index > 0 ? pressEnd(pedal[index - 1]!) : 0, to: pedal[index + 1]?.tick ?? Number.POSITIVE_INFINITY };
}

/**
 * A press from `tick`, cut short where the next one starts. Nothing happens
 * on top of a press. The first one added by hand gives the map a recorded
 * pedal, so the rest of the song then sounds without sustain.
 */
export function addPress(doc: EditorDoc, tick: number, durationTicks: number): EditorDoc {
  const start = Math.max(0, Math.round(tick));
  const pedal = doc.pedal ?? [];
  if (pedal.some((p) => p.tick <= start && start < pressEnd(p))) return doc;
  const index = pedal.findIndex((p) => p.tick > start);
  const at = index === -1 ? pedal.length : index;
  const length = Math.min(Math.round(durationTicks), (pedal[at]?.tick ?? Number.POSITIVE_INFINITY) - start);
  if (!(length >= 1)) return doc;
  return { ...doc, pedal: [...pedal.slice(0, at), { tick: start, durationTicks: length }, ...pedal.slice(at)] };
}

/** Move press `index` by whole ticks, as far as its neighbours and the song start let it. */
export function movePress(doc: EditorDoc, index: number, dTicks: number): EditorDoc {
  const press = doc.pedal?.[index];
  if (!press) return doc;
  const room = pressRoom(doc.pedal!, index);
  const tick = clamp(press.tick + Math.round(dTicks), room.from, room.to - press.durationTicks);
  return tick === press.tick ? doc : withPress(doc, index, { tick, durationTicks: press.durationTicks });
}

/**
 * Put where the pedal goes down (`start`) or comes up (`end`) on `tick`. The
 * press stays at least `minTicks` long (one already shorter can't shrink) and
 * stops at its neighbours.
 */
export function setPressEdge(doc: EditorDoc, index: number, edge: 'start' | 'end', tick: number, minTicks: number): EditorDoc {
  const press = doc.pedal?.[index];
  if (!press) return doc;
  const room = pressRoom(doc.pedal!, index);
  const shortest = Math.max(1, Math.min(Math.round(minTicks), press.durationTicks));
  const end = pressEnd(press);
  const at = Math.round(tick);
  const next =
    edge === 'start'
      ? { tick: clamp(at, room.from, end - shortest), end }
      : { tick: press.tick, end: clamp(at, press.tick + shortest, room.to) };
  if (next.tick === press.tick && next.end === end) return doc;
  return withPress(doc, index, { tick: next.tick, durationTicks: next.end - next.tick });
}

/** Delete press `index`. The pedal stays recorded, even with no presses left (then nothing sustains). */
export function deletePress(doc: EditorDoc, index: number): EditorDoc {
  if (!doc.pedal?.[index]) return doc;
  return { ...doc, pedal: doc.pedal.filter((_, i) => i !== index) };
}

/** Forget the recorded pedal: playback goes back to ringing notes by itself. */
export function clearPedal(doc: EditorDoc): EditorDoc {
  if (!doc.pedal) return doc;
  const { pedal: _cleared, ...rest } = doc;
  return rest;
}

// ── Run events ────────────────────────────────────────────────────────
// Like pedal presses, events are edited by their index in doc.events. Every edit keeps them sorted and
// apart (two may touch: a Spotlight can run straight into a Freestyle), so an index holds for a whole drag.

const eventEnd = (e: MapEvent): number => e.tick + e.durationTicks;

function withEvent(doc: EditorDoc, index: number, event: MapEvent): EditorDoc {
  const events = doc.events!.slice();
  events[index] = event;
  return { ...doc, events };
}

/** Where event `index` may sit: after the one before it (or the song start) and before the next. */
function eventRoom(events: readonly MapEvent[], index: number): { from: number; to: number } {
  return { from: index > 0 ? eventEnd(events[index - 1]!) : 0, to: events[index + 1]?.tick ?? Number.POSITIVE_INFINITY };
}

/** An event of `kind` from `tick`, cut short where the next one starts. Nothing happens on top of an event. */
export function addEvent(doc: EditorDoc, tick: number, durationTicks: number, kind: MapEventKind): EditorDoc {
  const start = Math.max(0, Math.round(tick));
  const events = doc.events ?? [];
  if (events.some((e) => e.tick <= start && start < eventEnd(e))) return doc;
  const index = events.findIndex((e) => e.tick > start);
  const at = index === -1 ? events.length : index;
  const length = Math.min(Math.round(durationTicks), (events[at]?.tick ?? Number.POSITIVE_INFINITY) - start);
  if (!(length >= 1)) return doc;
  return { ...doc, events: [...events.slice(0, at), { tick: start, durationTicks: length, kind }, ...events.slice(at)] };
}

/** Move event `index` by whole ticks, as far as its neighbours and the song start let it. */
export function moveEvent(doc: EditorDoc, index: number, dTicks: number): EditorDoc {
  const event = doc.events?.[index];
  if (!event) return doc;
  const room = eventRoom(doc.events!, index);
  const tick = clamp(event.tick + Math.round(dTicks), room.from, room.to - event.durationTicks);
  return tick === event.tick ? doc : withEvent(doc, index, { ...event, tick });
}

/** Put event `index`'s start or end on `tick`. It stays at least `minTicks` long (one already shorter can't shrink) and stops at its neighbours. */
export function setEventEdge(doc: EditorDoc, index: number, edge: 'start' | 'end', tick: number, minTicks: number): EditorDoc {
  const event = doc.events?.[index];
  if (!event) return doc;
  const room = eventRoom(doc.events!, index);
  const shortest = Math.max(1, Math.min(Math.round(minTicks), event.durationTicks));
  const end = eventEnd(event);
  const at = Math.round(tick);
  const next =
    edge === 'start' ? { tick: clamp(at, room.from, end - shortest), end } : { tick: event.tick, end: clamp(at, event.tick + shortest, room.to) };
  if (next.tick === event.tick && next.end === end) return doc;
  return withEvent(doc, index, { tick: next.tick, durationTicks: next.end - next.tick, kind: event.kind });
}

/** Make event `index` a Spotlight or a Freestyle. */
export function setEventKind(doc: EditorDoc, index: number, kind: MapEventKind): EditorDoc {
  const event = doc.events?.[index];
  if (!event || event.kind === kind) return doc;
  return withEvent(doc, index, { ...event, kind });
}

/** Delete event `index`. The last one leaves the map without events. */
export function deleteEvent(doc: EditorDoc, index: number): EditorDoc {
  if (!doc.events?.[index]) return doc;
  const events = doc.events.filter((_, i) => i !== index);
  if (events.length) return { ...doc, events };
  const { events: _gone, ...rest } = doc;
  return rest;
}

/** Remove every event: the whole song plays by the usual rules. */
export function clearEvents(doc: EditorDoc): EditorDoc {
  if (!doc.events) return doc;
  const { events: _gone, ...rest } = doc;
  return rest;
}

/** Set the map's colours (its tile without a cover), or go back to a hue from its id with null. */
export function setColors(doc: EditorDoc, colors: MapColors | null): EditorDoc {
  const { colors: current, ...meta } = doc.meta;
  if (current?.[0] === colors?.[0] && current?.[1] === colors?.[1]) return doc;
  return { ...doc, meta: colors === null ? meta : { ...meta, colors } };
}

// ── Audio ─────────────────────────────────────────────────────────────

export const clipDurationMs = (c: MapAudioClip): number => (c.sourceEndMs - c.sourceStartMs) / c.rate;
export const clipEndMs = (c: MapAudioClip): number => c.startMs + clipDurationMs(c);

/** A new track playing the whole file from the start of the song. */
export function setAudioSource(doc: EditorDoc, source: { id: number; fileName: string; durationMs: number }): EditorDoc {
  const clip: AudioClip = { id: doc.nextId, sourceStartMs: 0, sourceEndMs: source.durationMs, startMs: 0, rate: 1 };
  return {
    ...doc,
    nextId: doc.nextId + 1,
    audio: { sourceId: source.id, fileName: source.fileName, sourceDurationMs: source.durationMs, gain: doc.audio?.gain ?? 0.8, muted: false, clips: [clip] },
  };
}

/** Point the track at a newly loaded copy of its file, keeping the clips (after a reload). */
export function relinkAudio(doc: EditorDoc, source: { id: number; fileName: string; durationMs: number }): EditorDoc {
  if (!doc.audio) return doc;
  const clips = doc.audio.clips
    .map((c) => ({ ...c, sourceEndMs: Math.min(c.sourceEndMs, source.durationMs) }))
    .filter((c) => c.sourceEndMs - c.sourceStartMs >= MIN_CLIP_MS);
  return { ...doc, audio: { ...doc.audio, sourceId: source.id, fileName: source.fileName, sourceDurationMs: source.durationMs, clips } };
}

/** Trim a clip's start to a position in the file (ms), keeping the audio where it is on the timeline. */
export function setClipIn(doc: EditorDoc, id: number, sourceMs: number): EditorDoc {
  const c = clipById(doc, id);
  return c ? trimClipStart(doc, id, c.startMs + (sourceMs - c.sourceStartMs) / c.rate) : doc;
}

/** Trim a clip's end to a position in the file (ms). */
export function setClipOut(doc: EditorDoc, id: number, sourceMs: number): EditorDoc {
  const c = clipById(doc, id);
  return c && doc.audio ? trimClipEnd(doc, id, c.startMs + (sourceMs - c.sourceStartMs) / c.rate, doc.audio.sourceDurationMs) : doc;
}

export function removeAudio(doc: EditorDoc): EditorDoc {
  return doc.audio ? { ...doc, audio: null } : doc;
}

export function setAudioMix(doc: EditorDoc, patch: Partial<Pick<AudioTrack, 'gain' | 'muted'>>): EditorDoc {
  return doc.audio ? { ...doc, audio: { ...doc.audio, ...patch } } : doc;
}

export function clipById(doc: EditorDoc, id: number | null): AudioClip | undefined {
  return id === null ? undefined : doc.audio?.clips.find((c) => c.id === id);
}

function replaceClip(doc: EditorDoc, id: number, make: (c: AudioClip, track: AudioTrack) => AudioClip | AudioClip[] | null): EditorDoc {
  const track = doc.audio;
  if (!track || !track.clips.some((c) => c.id === id)) return doc;
  const clips = track.clips.flatMap((c) => {
    if (c.id !== id) return [c];
    const made = make(c, track);
    return made === null ? [] : made;
  });
  return { ...doc, audio: { ...track, clips: clips.sort((a, b) => a.startMs - b.startMs) } };
}

/** Move a clip so it starts at `startMs` (never before the song starts). */
export function moveClip(doc: EditorDoc, id: number, startMs: number): EditorDoc {
  return replaceClip(doc, id, (c) => ({ ...c, startMs: Math.max(0, startMs) }));
}

/**
 * Trim a clip's start to song time `atMs`, leaving the audio where it is on
 * the timeline (only what's played changes).
 */
export function trimClipStart(doc: EditorDoc, id: number, atMs: number): EditorDoc {
  return replaceClip(doc, id, (c) => {
    // Can't start before the file does, before the song does, or within MIN_CLIP_MS of the end.
    const earliest = Math.max(c.startMs - c.sourceStartMs / c.rate, 0);
    const latest = clipEndMs(c) - MIN_CLIP_MS / c.rate;
    const start = clamp(atMs, earliest, latest);
    return { ...c, startMs: start, sourceStartMs: c.sourceStartMs + (start - c.startMs) * c.rate };
  });
}

/** Trim a clip's end to song time `atMs`. */
export function trimClipEnd(doc: EditorDoc, id: number, atMs: number, sourceDurationMs: number): EditorDoc {
  return replaceClip(doc, id, (c) => {
    const sourceEnd = clamp(c.sourceStartMs + (atMs - c.startMs) * c.rate, c.sourceStartMs + MIN_CLIP_MS, sourceDurationMs);
    return { ...c, sourceEndMs: sourceEnd };
  });
}

/** Change a clip's speed, keeping where it starts. */
export function setClipRate(doc: EditorDoc, id: number, rate: number): EditorDoc {
  const value = clamp(Math.round(rate * 1000) / 1000, MIN_RATE, MAX_RATE);
  return replaceClip(doc, id, (c) => ({ ...c, rate: value }));
}

/**
 * Stretch a clip by dragging one of its ends to `atMs`: the other end stays
 * put and the speed changes to fit.
 */
export function stretchClip(doc: EditorDoc, id: number, edge: 'start' | 'end', atMs: number): EditorDoc {
  return replaceClip(doc, id, (c) => {
    const sourceMs = c.sourceEndMs - c.sourceStartMs;
    const end = clipEndMs(c);
    // A clip can't start before the song does, so the start edge stops at 0.
    const target = edge === 'end' ? atMs - c.startMs : end - Math.max(0, atMs);
    const rate = clamp(sourceMs / Math.max(1, target), MIN_RATE, MAX_RATE);
    const rounded = Math.round(rate * 1000) / 1000;
    const duration = sourceMs / rounded;
    return edge === 'end' ? { ...c, rate: rounded } : { ...c, rate: rounded, startMs: Math.max(0, end - duration) };
  });
}

/** Cut a clip in two at song time `atMs`. Returns the doc unchanged if `atMs` isn't inside it. */
export function splitClip(doc: EditorDoc, id: number, atMs: number): { doc: EditorDoc; rightId: number | null } {
  const clip = clipById(doc, id);
  if (!clip) return { doc, rightId: null };
  const sourceAt = clip.sourceStartMs + (atMs - clip.startMs) * clip.rate;
  if (sourceAt - clip.sourceStartMs < MIN_CLIP_MS || clip.sourceEndMs - sourceAt < MIN_CLIP_MS) return { doc, rightId: null };
  const rightId = doc.nextId;
  const next = replaceClip(doc, id, (c) => [
    { ...c, sourceEndMs: sourceAt },
    { ...c, id: rightId, sourceStartMs: sourceAt, startMs: atMs },
  ]);
  return { doc: { ...next, nextId: rightId + 1 }, rightId };
}

export function deleteClip(doc: EditorDoc, id: number): EditorDoc {
  return replaceClip(doc, id, () => null);
}

/** The clip playing at song time `ms`, preferring `preferId`. */
export function clipAt(doc: EditorDoc, ms: number, preferId: number | null = null): AudioClip | undefined {
  const clips = doc.audio?.clips ?? [];
  const inside = (c: AudioClip) => c.startMs <= ms && ms < clipEndMs(c);
  return clips.find((c) => c.id === preferId && inside(c)) ?? clips.find(inside);
}
