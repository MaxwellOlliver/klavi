import { createStore } from 'zustand/vanilla';
import type { DecodedAudio } from '../engine/editor/AudioSource';
import { bachPreludeDemo } from '../engine/map/demo';
import type { KlaviMap } from '../engine/map/types';
import { parseKlaviMap } from '../engine/map/validate';
import { prefixRange, withStore } from './db';

/**
 * The songs song select lists: the ones that ship with Klavi, the ones the
 * player imported (kept in IndexedDB), and the map Studio's "Play it" sent
 * over (this session only).
 */

export type SongOrigin = 'bundled' | 'imported' | 'studio';

export interface LibrarySong {
  id: string;
  map: KlaviMap;
  origin: SongOrigin;
  /** When it was added (ms since epoch); 0 for bundled songs. */
  addedAt: number;
  /** The decoded recording of the map's audio track (Studio maps only: maps don't contain their audio). */
  audio?: DecodedAudio | null;
}

export interface LibraryState {
  /** Studio's map first, then imported songs (newest first), then the bundled ones. */
  songs: LibrarySong[];
  /** Imported songs have been read from storage. */
  loaded: boolean;
  selectedId: string;
}

const SONG_PREFIX = 'song:';
const SELECTED_KEY = 'klavi.selected.v1';
const STUDIO_ID = 'studio';

const BUNDLED: LibrarySong[] = [{ id: 'bundled:bach-bwv846', map: bachPreludeDemo(), origin: 'bundled', addedAt: 0 }];

function loadSelected(): string {
  try {
    return globalThis.localStorage?.getItem(SELECTED_KEY) ?? BUNDLED[0]!.id;
  } catch {
    return BUNDLED[0]!.id;
  }
}

export const libraryStore = createStore<LibraryState>()(() => ({ songs: [...BUNDLED], loaded: false, selectedId: loadSelected() }));

/** The selected song, or the first one if the selection is gone. */
export function selectedSong(state: LibraryState): LibrarySong {
  return state.songs.find((s) => s.id === state.selectedId) ?? state.songs[0]!;
}

export function selectSong(id: string): void {
  libraryStore.setState({ selectedId: id });
  if (id === STUDIO_ID) return; // gone after a reload, so don't come back to it
  try {
    globalThis.localStorage?.setItem(SELECTED_KEY, id);
  } catch {
    // Not remembered across reloads, that's all.
  }
}

/** Read the imported songs from storage (once, at startup). */
export async function loadLibrary(): Promise<void> {
  let imported: LibrarySong[] = [];
  try {
    const values = await withStore<unknown[]>('readonly', (s) => s.getAll(prefixRange(SONG_PREFIX)));
    imported = values.flatMap(toSong).sort((a, b) => b.addedAt - a.addedAt);
  } catch {
    // IndexedDB unavailable (private mode): only the bundled songs.
  }
  // Songs added while storage was being read (an import, Studio's Play it) stay.
  libraryStore.setState((s) => {
    const stored = new Set(imported.map((song) => song.id));
    const addedMeanwhile = s.songs.filter((song) => song.origin !== 'bundled' && !stored.has(song.id));
    return { songs: [...addedMeanwhile, ...imported, ...BUNDLED], loaded: true };
  });
}

/** Add an imported song, keep it, and select it. */
export async function addSong(map: KlaviMap): Promise<LibrarySong> {
  const song: LibrarySong = { id: `${SONG_PREFIX}${crypto.randomUUID()}`, map, origin: 'imported', addedAt: Date.now() };
  libraryStore.setState((s) => {
    const studio = s.songs.filter((x) => x.origin === 'studio');
    return { songs: [...studio, song, ...s.songs.filter((x) => x.origin !== 'studio')] };
  });
  selectSong(song.id);
  try {
    await withStore('readwrite', (s) => s.put({ id: song.id, map, addedAt: song.addedAt }, song.id));
  } catch {
    // Kept for this session only.
  }
  return song;
}

/** Remove an imported song (bundled ones stay). Selects its neighbour if it was selected. */
export async function removeSong(id: string): Promise<void> {
  const { songs, selectedId } = libraryStore.getState();
  const index = songs.findIndex((s) => s.id === id);
  const song = songs[index];
  if (!song || song.origin === 'bundled') return;
  const rest = songs.filter((s) => s.id !== id);
  libraryStore.setState({ songs: rest });
  if (selectedId === id) selectSong((rest[Math.min(index, rest.length - 1)] ?? BUNDLED[0]!).id);
  if (song.origin !== 'imported') return;
  try {
    await withStore('readwrite', (s) => s.delete(id));
  } catch {
    // Comes back after a reload; nothing else to do.
  }
}

/** The map Studio's "Play it" sends: listed first and selected, until Studio sends another. */
export function setStudioSong(map: KlaviMap, audio: DecodedAudio | null): void {
  const song: LibrarySong = { id: STUDIO_ID, map, origin: 'studio', addedAt: Date.now(), audio };
  libraryStore.setState((s) => ({ songs: [song, ...s.songs.filter((x) => x.origin !== 'studio')], selectedId: STUDIO_ID }));
}

function toSong(value: unknown): LibrarySong[] {
  const v = value as Partial<{ id: string; map: unknown; addedAt: number }> | null;
  if (typeof v?.id !== 'string' || typeof v.addedAt !== 'number') return [];
  try {
    return [{ id: v.id, map: parseKlaviMap(v.map), origin: 'imported', addedAt: v.addedAt }];
  } catch {
    return []; // a stored song that no longer validates is skipped, not fatal
  }
}
