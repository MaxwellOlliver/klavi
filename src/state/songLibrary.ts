import { createStore } from 'zustand/vanilla';
import { sharedAudioEngine } from '../engine/audio/AudioEngine';
import { decodeAudioFile, type DecodedAudio } from '../engine/editor/AudioSource';
import { bachPreludeDemo } from '../engine/map/demo';
import { chopinNocturneOp9No2 } from '../engine/map/songs/chopinNocturne';
import type { KlaviMap } from '../engine/map/types';
import { parseKlaviMap } from '../engine/map/validate';
import { prefixRange, withStore } from './db';
import type { StoredAudio } from './editorDraft';
import { mapStore } from './mapLibrary';

/**
 * The songs song select lists: the ones that ship with Klavi, the ones the
 * player imported (kept in IndexedDB, with the audio file a .klavi package
 * brought), and the map Studio's "Play it" sent over (this session only).
 */

export type SongOrigin = 'bundled' | 'imported' | 'studio';

export interface LibrarySong {
  id: string;
  map: KlaviMap;
  origin: SongOrigin;
  /** When it was added (ms since epoch); 0 for bundled songs. */
  addedAt: number;
  /**
   * The decoded recording of the map's audio track. Studio's Play it hands it
   * over; an imported package's is decoded the first time the song is chosen
   * (ensureSongAudio). Absent until then, or when the song has none.
   */
  audio?: DecodedAudio | null;
  /** For the song Studio's Play it sent: the Studio map it is, so later saves of that map reach it. */
  studioMapId?: string;
}

export interface LibraryState {
  /** Studio's map first, then imported songs (newest first), then the bundled ones. */
  songs: LibrarySong[];
  /** Imported songs have been read from storage. */
  loaded: boolean;
  selectedId: string;
}

const SONG_PREFIX = 'song:';
/** An imported song's audio file is kept under this prefix plus the song's id. */
const AUDIO_PREFIX = 'song-audio:';
const SELECTED_KEY = 'klavi.selected.v1';
const STUDIO_ID = 'studio';

const BUNDLED: LibrarySong[] = [
  { id: 'bundled:bach-bwv846', map: bachPreludeDemo(), origin: 'bundled', addedAt: 0 },
  { id: 'bundled:chopin-op9-no2', map: chopinNocturneOp9No2(), origin: 'bundled', addedAt: 0 },
];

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

/** Add an imported song (with its audio file, from a .klavi package), keep it, and select it. */
export async function addSong(map: KlaviMap, audio: StoredAudio | null = null): Promise<LibrarySong> {
  const song: LibrarySong = { id: `${SONG_PREFIX}${crypto.randomUUID()}`, map, origin: 'imported', addedAt: Date.now() };
  if (audio && map.audio) pendingFiles.set(song.id, audio); // usable right away, before storage has it
  libraryStore.setState((s) => {
    const studio = s.songs.filter((x) => x.origin === 'studio');
    return { songs: [...studio, song, ...s.songs.filter((x) => x.origin !== 'studio')] };
  });
  selectSong(song.id);
  try {
    await withStore('readwrite', (s) => s.put({ id: song.id, map, addedAt: song.addedAt }, song.id));
    if (audio && map.audio) {
      await withStore('readwrite', (s) => s.put({ blob: audio.blob, name: audio.name }, AUDIO_PREFIX + song.id));
      pendingFiles.delete(song.id);
    }
  } catch {
    // Kept for this session only.
  }
  return song;
}

/** Audio files of songs added this session, until storage has them. */
const pendingFiles = new Map<string, StoredAudio>();
/** Decodes in progress, so choosing a song twice decodes it once. */
const decoding = new Map<string, Promise<void>>();

/** The audio file a song's recording comes from, or null (none, or not kept). */
export async function songAudioFile(song: LibrarySong): Promise<StoredAudio | null> {
  if (song.audio) return { blob: song.audio.blob, name: song.audio.fileName };
  if (!song.map.audio || song.origin !== 'imported') return null;
  const pending = pendingFiles.get(song.id);
  if (pending) return pending;
  try {
    const value: unknown = await withStore('readonly', (s) => s.get(AUDIO_PREFIX + song.id));
    const stored = value as Partial<StoredAudio> | undefined;
    return stored?.blob instanceof Blob && typeof stored.name === 'string' ? { blob: stored.blob, name: stored.name } : null;
  } catch {
    return null;
  }
}

/**
 * Decode an imported song's recording if it has one and it isn't yet, then
 * put it on the song (a new song object, so song select reloads it with its
 * audio). Resolves once that's done, or straight away when there's nothing to do.
 */
export function ensureSongAudio(id: string): Promise<void> {
  const song = libraryStore.getState().songs.find((s) => s.id === id);
  if (!song || song.audio || !song.map.audio || song.origin !== 'imported') return Promise.resolve();
  let job = decoding.get(id);
  if (!job) {
    job = (async () => {
      const file = await songAudioFile(song);
      if (!file || file.name !== song.map.audio?.fileName) return;
      try {
        const buffer = await decodeAudioFile(sharedAudioEngine().ctx, file.blob);
        const audio: DecodedAudio = { fileName: file.name, blob: file.blob, buffer };
        libraryStore.setState((s) => ({ songs: s.songs.map((x) => (x.id === id ? { ...x, audio } : x)) }));
      } catch {
        // Not a readable audio file: the song plays without its recording.
      }
    })().finally(() => decoding.delete(id));
    decoding.set(id, job);
  }
  return job;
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
  pendingFiles.delete(id);
  try {
    await withStore('readwrite', (s) => s.delete(id));
    await withStore('readwrite', (s) => s.delete(AUDIO_PREFIX + id));
  } catch {
    // Comes back after a reload; nothing else to do.
  }
}

/**
 * The map Studio's "Play it" sends: listed first and selected, until Studio
 * sends another. It keeps following that Studio map (see below), so edits
 * made after Play it, a new cover say, show up here too.
 */
export function setStudioSong(map: KlaviMap, audio: DecodedAudio | null, mapId: string | null = null): void {
  const song: LibrarySong = { id: STUDIO_ID, map, origin: 'studio', addedAt: Date.now(), audio, ...(mapId ? { studioMapId: mapId } : {}) };
  libraryStore.setState((s) => ({ songs: [song, ...s.songs.filter((x) => x.origin !== 'studio')], selectedId: STUDIO_ID }));
}

// Each save of the Studio map behind the "From Studio" song updates the song. Its decoded
// recording stays while the map still plays the same file; song select reloads the new map
// (it only shows while nothing runs, so this never changes a song mid-run).
mapStore.subscribe((state, prev) => {
  if (state.maps === prev.maps) return;
  const studio = libraryStore.getState().songs.find((s) => s.origin === 'studio');
  const entry = studio?.studioMapId ? state.maps.find((m) => m.id === studio.studioMapId) : undefined;
  if (!studio || !entry || entry.map === studio.map) return;
  const audio = studio.audio && studio.audio.fileName === entry.map.audio?.fileName ? studio.audio : null;
  const updated: LibrarySong = { ...studio, map: entry.map, audio };
  libraryStore.setState((s) => ({ songs: s.songs.map((x) => (x.id === studio.id ? updated : x)) }));
});

function toSong(value: unknown): LibrarySong[] {
  const v = value as Partial<{ id: string; map: unknown; addedAt: number }> | null;
  if (typeof v?.id !== 'string' || typeof v.addedAt !== 'number') return [];
  try {
    return [{ id: v.id, map: parseKlaviMap(v.map), origin: 'imported', addedAt: v.addedAt }];
  } catch {
    return []; // a stored song that no longer validates is skipped, not fatal
  }
}
