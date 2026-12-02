import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { KlaviMap } from './types';
import { parseKlaviMap } from './validate';

/**
 * A `.klavi` file: a map together with its song, so the recording travels with
 * it. It's a zip holding `map.json` (the KlaviMap, as in a `.klavi.json`) and,
 * when the map has an audio track, the audio file under `audio/` with the name
 * the map refers to (`map.audio.fileName`).
 */

export const PACKAGE_EXTENSION = '.klavi';
export const PACKAGE_FILE = /\.klavi$/i;

const MAP_ENTRY = 'map.json';
const AUDIO_DIR = 'audio/';

export interface PackageAudio {
  /** The file name the map's audio track refers to. */
  name: string;
  bytes: Uint8Array;
}

export interface KlaviPackage {
  map: KlaviMap;
  /** The song's audio file, or null when the map has none or it wasn't packed. */
  audio: PackageAudio | null;
}

/** Pack a map and its audio file. The audio is stored as is (it's compressed already); the map is deflated. */
export function packKlavi(map: KlaviMap, audio: PackageAudio | null): Uint8Array {
  const files: Zippable = { [MAP_ENTRY]: [strToU8(JSON.stringify(map, null, 2)), { level: 6 }] };
  if (audio && map.audio) files[AUDIO_DIR + safeName(map.audio.fileName)] = [audio.bytes, { level: 0 }];
  return zipSync(files);
}

/** Read a `.klavi` file. Throws with a readable message when it isn't one. */
export function unpackKlavi(bytes: Uint8Array): KlaviPackage {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new Error("it isn't a Klavi package (not a zip file)");
  }
  const mapBytes = entries[MAP_ENTRY];
  if (!mapBytes) throw new Error(`it has no ${MAP_ENTRY}`);
  const map = parseKlaviMap(JSON.parse(strFromU8(mapBytes)));
  if (!map.audio) return { map, audio: null };

  // The file the map names; otherwise the only audio file there is (someone renamed it).
  const audioFiles = Object.keys(entries).filter((name) => name.startsWith(AUDIO_DIR) && name.length > AUDIO_DIR.length);
  const entry = audioFiles.find((name) => name === AUDIO_DIR + safeName(map.audio!.fileName)) ?? (audioFiles.length === 1 ? audioFiles[0] : undefined);
  return { map, audio: entry ? { name: map.audio.fileName, bytes: entries[entry]! } : null };
}

/** A file name that can't climb out of the audio folder. */
function safeName(name: string): string {
  return name.replace(/[\\/]/g, '_');
}
