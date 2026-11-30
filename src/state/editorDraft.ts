import type { KlaviMap } from '../engine/map/types';
import { parseKlaviMap } from '../engine/map/validate';

/**
 * The editor's work in progress survives a reload: the map (small) in
 * localStorage, the audio file (large) in IndexedDB. One draft, not a library.
 */

const MAP_KEY = 'klavi.editor.draft.v1';
const DB_NAME = 'klavi';
const DB_STORE = 'files';
const AUDIO_KEY = 'editor-audio';

export function loadDraftMap(): KlaviMap | null {
  try {
    const raw = globalThis.localStorage?.getItem(MAP_KEY);
    return raw ? parseKlaviMap(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveDraftMap(map: KlaviMap): void {
  try {
    globalThis.localStorage?.setItem(MAP_KEY, JSON.stringify(map));
  } catch {
    // Storage full or unavailable: the draft just won't survive a reload.
  }
}

/** True if the draft has notes worth asking about before replacing it. */
export function draftHasNotes(): boolean {
  return loadDraftMap()?.parts.some((p) => p.notes.length > 0) ?? false;
}

interface StoredAudio {
  blob: Blob;
  name: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(DB_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(DB_STORE, mode).objectStore(DB_STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function saveDraftAudio(file: StoredAudio | null): Promise<void> {
  try {
    if (file) await withStore('readwrite', (s) => s.put({ blob: file.blob, name: file.name }, AUDIO_KEY));
    else await withStore('readwrite', (s) => s.delete(AUDIO_KEY));
  } catch {
    // IndexedDB unavailable (private mode): the audio has to be loaded again after a reload.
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
