import type { KlaviMap } from '../engine/map/types';
import { parseKlaviMap } from '../engine/map/validate';
import { withStore } from './db';

/**
 * The editor's single draft from before Studio had a map library: the map in
 * localStorage, its audio file in IndexedDB. Only read once, to move it into
 * the library (see mapLibrary.ts), then cleared.
 */

const MAP_KEY = 'klavi.editor.draft.v1';
const AUDIO_KEY = 'editor-audio';

export interface StoredAudio {
  blob: Blob;
  name: string;
}

export function loadDraftMap(): KlaviMap | null {
  try {
    const raw = globalThis.localStorage?.getItem(MAP_KEY);
    return raw ? parseKlaviMap(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export async function loadDraftAudio(): Promise<StoredAudio | null> {
  try {
    const value: unknown = await withStore('readonly', (s) => s.get(AUDIO_KEY));
    const stored = value as Partial<StoredAudio> | undefined;
    return stored?.blob instanceof Blob && typeof stored.name === 'string' ? { blob: stored.blob, name: stored.name } : null;
  } catch {
    return null;
  }
}

/** Forget the old draft once it's in the library. */
export async function clearDraft(): Promise<void> {
  try {
    globalThis.localStorage?.removeItem(MAP_KEY);
    await withStore('readwrite', (s) => s.delete(AUDIO_KEY));
  } catch {
    // Left behind; it's read again only while the library is empty.
  }
}
