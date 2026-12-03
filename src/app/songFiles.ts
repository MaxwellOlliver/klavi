import { importMidi } from '../engine/map/importMidi';
import { PACKAGE_FILE, unpackKlavi } from '../engine/map/klaviPackage';
import type { KlaviMap } from '../engine/map/types';
import { parseKlaviMap } from '../engine/map/validate';
import type { AudioFile } from './download';

/** What file pickers that add songs or maps accept. */
export const SONG_FILE_ACCEPT = '.klavi,.mid,.midi,audio/midi,audio/x-midi,.json,application/json';

/**
 * Read a song from a file: a .klavi package (map and its audio), a .mid, or a
 * Klavi map (.klavi.json, which has no audio). Throws with a readable message.
 */
export async function readSongFile(file: File): Promise<{ map: KlaviMap; audio: AudioFile | null }> {
  if (PACKAGE_FILE.test(file.name)) {
    const { map, audio } = unpackKlavi(new Uint8Array(await file.arrayBuffer()));
    return { map, audio: audio ? { blob: new Blob([audio.bytes as BlobPart]), name: audio.name } : null };
  }
  if (/\.json$/i.test(file.name)) return { map: parseKlaviMap(JSON.parse(await file.text())), audio: null };
  if (/\.midi?$/i.test(file.name)) return { map: importMidi(await file.arrayBuffer(), file.name), audio: null };
  throw new Error('Klavi opens .klavi packages, .mid files and .klavi.json maps.');
}
