import { createStore } from 'zustand/vanilla';
import { emptyDoc, mapFromDoc } from '../engine/editor/doc';
import type { KlaviMap } from '../engine/map/types';
import { parseKlaviMap } from '../engine/map/validate';
import { prefixRange, withStore } from './db';
import { clearDraft, loadDraftAudio, loadDraftMap, type StoredAudio } from './editorDraft';

/**
 * Studio's maps: each map and its audio file, kept in IndexedDB (`map:<id>`
 * and `map-audio:<id>`, since maps don't contain their audio). The map open
 * in the editor is remembered, so a reload comes back to it.
 */

export interface StudioMap {
  id: string;
  map: KlaviMap;
  createdAt: number;
  /** Last time the map was saved (ms since epoch). */
  updatedAt: number;
}

export interface MapLibraryState {
  /** Most recently edited first. */
  maps: StudioMap[];
  /** Maps have been read from storage. */
  loaded: boolean;
  /** The map open in the editor, or null for the library. */
  openId: string | null;
}

const MAP_PREFIX = 'map:';
const AUDIO_PREFIX = 'map-audio:';
const OPEN_KEY = 'klavi.studio.open.v1';

function loadOpenId(): string | null {
  try {
    return globalThis.localStorage?.getItem(OPEN_KEY) ?? null;
  } catch {
    return null;
  }
}

export const mapStore = createStore<MapLibraryState>()(() => ({ maps: [], loaded: false, openId: loadOpenId() }));

const byRecent = (a: StudioMap, b: StudioMap) => b.updatedAt - a.updatedAt;

/** Open a map in the editor, or go back to the library (null). */
export function openMap(id: string | null): void {
  mapStore.setState({ openId: id });
  try {
    if (id) globalThis.localStorage?.setItem(OPEN_KEY, id);
    else globalThis.localStorage?.removeItem(OPEN_KEY);
  } catch {
    // Not remembered across reloads.
  }
}

/** Read the maps from storage (once, at startup). Moves the editor's old single draft in first. */
export async function loadMaps(): Promise<void> {
  let maps: StudioMap[] = [];
  try {
    const values = await withStore<unknown[]>('readonly', (s) => s.getAll(prefixRange(MAP_PREFIX)));
    maps = values.flatMap(toStudioMap);
  } catch {
    // IndexedDB unavailable (private mode): maps live for this session only.
  }
  if (maps.length === 0) {
    const migrated = await migrateDraft();
    if (migrated) maps = [migrated];
  }
  const { openId } = mapStore.getState();
  mapStore.setState({ maps: maps.sort(byRecent), loaded: true, openId: openId && maps.some((m) => m.id === openId) ? openId : null });
}

/** A new map (empty unless `map` is given), kept and listed first. */
export async function createMap(map: KlaviMap = mapFromDoc(emptyDoc())): Promise<StudioMap> {
  const now = Date.now();
  const entry: StudioMap = { id: crypto.randomUUID(), map, createdAt: now, updatedAt: now };
  mapStore.setState((s) => ({ maps: [entry, ...s.maps] }));
  await persist(entry);
  return entry;
}

/** Save a map's new contents (the editor calls this shortly after each edit). */
export async function saveMap(id: string, map: KlaviMap): Promise<void> {
  const current = mapStore.getState().maps.find((m) => m.id === id);
  if (!current) return;
  const entry: StudioMap = { ...current, map, updatedAt: Date.now() };
  mapStore.setState((s) => ({ maps: [entry, ...s.maps.filter((m) => m.id !== id)] }));
  await persist(entry);
}

export async function duplicateMap(id: string): Promise<StudioMap | null> {
  const source = mapStore.getState().maps.find((m) => m.id === id);
  if (!source) return null;
  const copy = await createMap({ ...source.map, meta: { ...source.map.meta, title: `${source.map.meta.title} (copy)` } });
  const audio = await loadMapAudio(id);
  if (audio) await saveMapAudio(copy.id, audio);
  return copy;
}

export async function deleteMap(id: string): Promise<void> {
  mapStore.setState((s) => ({ maps: s.maps.filter((m) => m.id !== id) }));
  if (mapStore.getState().openId === id) openMap(null);
  try {
    await withStore('readwrite', (s) => s.delete(MAP_PREFIX + id));
    await withStore('readwrite', (s) => s.delete(AUDIO_PREFIX + id));
  } catch {
    // Comes back after a reload; nothing else to do.
  }
}

/** Keep (or with null, forget) the audio file a map's track plays. */
export async function saveMapAudio(id: string, file: StoredAudio | null): Promise<void> {
  try {
    if (file) await withStore('readwrite', (s) => s.put({ blob: file.blob, name: file.name }, AUDIO_PREFIX + id));
    else await withStore('readwrite', (s) => s.delete(AUDIO_PREFIX + id));
  } catch {
    // The audio has to be loaded again after a reload.
  }
}

export async function loadMapAudio(id: string): Promise<StoredAudio | null> {
  try {
    const value: unknown = await withStore('readonly', (s) => s.get(AUDIO_PREFIX + id));
    const stored = value as Partial<StoredAudio> | undefined;
    return stored?.blob instanceof Blob && typeof stored.name === 'string' ? { blob: stored.blob, name: stored.name } : null;
  } catch {
    return null;
  }
}

async function persist(entry: StudioMap): Promise<void> {
  try {
    await withStore('readwrite', (s) => s.put(entry, MAP_PREFIX + entry.id));
  } catch {
    // Kept for this session only.
  }
}

/** The old single draft becomes the first map, with its audio file (an empty draft is just dropped). */
async function migrateDraft(): Promise<StudioMap | null> {
  const map = loadDraftMap();
  const audio = await loadDraftAudio();
  const hasNotes = map?.parts.some((p) => p.notes.length > 0) ?? false;
  if (!map || (!hasNotes && !map.audio)) {
    if (map) await clearDraft();
    return null;
  }
  const entry = await createMap(map);
  if (audio && audio.name === map.audio?.fileName) await saveMapAudio(entry.id, audio);
  await clearDraft();
  return entry;
}

function toStudioMap(value: unknown): StudioMap[] {
  const v = value as Partial<{ id: string; map: unknown; createdAt: number; updatedAt: number }> | null;
  if (typeof v?.id !== 'string' || typeof v.updatedAt !== 'number') return [];
  try {
    return [{ id: v.id, map: parseKlaviMap(v.map), createdAt: v.createdAt ?? v.updatedAt, updatedAt: v.updatedAt }];
  } catch {
    return []; // a stored map that no longer validates is skipped, not fatal
  }
}
