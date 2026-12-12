import { parseEvents } from './events';
import { parsePedal } from './pedal';
import { parseTone } from './tone';
import { computeRange, type Difficulty, type KlaviMap, type MapAudio, type MapColors, type MapPart } from './types';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A cover bigger than this (characters of data URL, about 1.5 MB of image) is dropped. */
export const MAX_COVER_CHARS = 2_000_000;
const COVER_DATA_URL = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

/**
 * A cover the app may show: an inline base64 image of a known type, not too
 * big. Nothing else gets through, so a map can't point the page at a remote
 * URL or slip CSS into the thumbnail's style.
 */
export function isCoverImage(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_COVER_CHARS && COVER_DATA_URL.test(value);
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Map colours the app may use: exactly two `#rrggbb` strings. Nothing else
 * gets through, so they're safe in a CSS gradient.
 */
export function isMapColors(value: unknown): value is MapColors {
  return Array.isArray(value) && value.length === 2 && value.every((c) => typeof c === 'string' && HEX_COLOR.test(c));
}

/** A difficulty a map may set: a whole number from 1 to 5. */
export function isDifficulty(value: unknown): value is Difficulty {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

/**
 * Checks parsed JSON is a Klavi map (format 1) and returns it, with the range
 * recomputed from the notes. Throws a readable error otherwise.
 */
export function parseKlaviMap(json: unknown): KlaviMap {
  if (!isObject(json)) throw new Error('Not a Klavi map.');
  if (json.formatVersion !== 1) throw new Error(`Unsupported map format ${String(json.formatVersion)}.`);
  const meta = json.meta;
  if (!isObject(meta) || typeof meta.title !== 'string') throw new Error('The map has no title.');
  if (!isNum(json.ppq) || json.ppq <= 0) throw new Error('The map has no valid ppq.');
  if (!Array.isArray(json.tempo) || !json.tempo.every((t) => isObject(t) && isNum(t.tick) && isNum(t.bpm) && t.bpm > 0))
    throw new Error('The map has an invalid tempo list.');
  const meters = Array.isArray(json.meters) ? json.meters : [];
  if (!meters.every((m) => isObject(m) && isNum(m.tick) && Array.isArray(m.meter) && isNum(m.meter[0]) && isNum(m.meter[1])))
    throw new Error('The map has an invalid meter list.');
  if (!Array.isArray(json.parts)) throw new Error('The map has no parts.');

  const parts: MapPart[] = json.parts.map((p, i) => {
    if (!isObject(p) || typeof p.id !== 'string' || !Array.isArray(p.notes)) throw new Error(`Part ${i + 1} is invalid.`);
    for (const n of p.notes) {
      if (!isObject(n) || !isNum(n.tick) || !isNum(n.note) || !isNum(n.durationTicks) || !isNum(n.velocity))
        throw new Error(`Part “${p.id}” has an invalid note.`);
    }
    return p as unknown as MapPart;
  });

  let audio: MapAudio | undefined;
  if (json.audio !== undefined) {
    const a = json.audio;
    if (!isObject(a) || typeof a.fileName !== 'string' || !Array.isArray(a.clips)) throw new Error('The audio track is invalid.');
    if (!a.clips.every((c) => isObject(c) && isNum(c.sourceStartMs) && isNum(c.sourceEndMs) && isNum(c.startMs) && isNum(c.rate) && c.rate > 0))
      throw new Error('The audio track has an invalid clip.');
    audio = a as unknown as MapAudio;
  }

  const map = { ...(json as unknown as KlaviMap), meters: meters as KlaviMap['meters'], parts, range: computeRange(parts) };
  if (audio) map.audio = audio;
  else delete map.audio;
  // A tone is clamped field by field; one that isn't a tone at all is left out, and the map plays dry.
  const tone = parseTone(json.tone);
  if (tone) map.tone = tone;
  else delete map.tone;
  // The pedal keeps its valid spans; anything that isn't a list of them means none was recorded.
  const pedal = parsePedal(json.pedal);
  if (pedal) map.pedal = pedal;
  else delete map.pedal;
  // Events keep the valid ones; none left (or not a list) means the map has none.
  const events = parseEvents(json.events);
  if (events) map.events = events;
  else delete map.events;
  // A cover that isn't a usable image, or colours that aren't two hex colours, are left out rather than failing the whole map.
  if (meta.cover !== undefined && !isCoverImage(meta.cover)) {
    const { cover: _dropped, ...rest } = map.meta;
    map.meta = rest;
  }
  if (meta.colors !== undefined) {
    const { colors, ...rest } = map.meta;
    map.meta = isMapColors(colors) ? { ...rest, colors: [colors[0].toLowerCase(), colors[1].toLowerCase()] } : rest;
  }
  // A difficulty that isn't 1 to 5 is left out, and song select estimates one.
  if (meta.difficulty !== undefined && !isDifficulty(meta.difficulty)) {
    const { difficulty: _dropped, ...rest } = map.meta;
    map.meta = rest;
  }
  return map;
}
