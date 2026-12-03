import { createStore } from 'zustand/vanilla';
import type { EditorDoc } from '../engine/editor/doc';
import type { SnapDivision } from '../engine/editor/grid';

/**
 * Editor state for the React shell. Like klaviStore it's vanilla: the Editor
 * engine writes it, React reads it through useEditor(). Nothing per-frame
 * goes here (the playhead position is pushed straight into the DOM).
 */

/** Which hand new notes go to; auto splits at middle C. */
export type HandChoice = 'auto' | 'R' | 'L';
export type TransportState = 'stopped' | 'playing' | 'count-in' | 'recording';

export interface EditorPrefs {
  snap: SnapDivision;
  /** Length of notes added with a double-click, as a grid division; 0 = one grid step. */
  noteLength: SnapDivision;
  hand: HandChoice;
  metronome: boolean;
  /** One bar of clicks before recording starts. */
  countIn: boolean;
  /** Hear the chart's notes on the piano during playback. */
  hearNotes: boolean;
  metronomeVolume: number;
}

export type AudioStatus = 'none' | 'loading' | 'ready' | 'missing' | 'error';

export interface EditorState {
  prefs: EditorPrefs;
  transport: TransportState;
  doc: EditorDoc | null;
  canUndo: boolean;
  canRedo: boolean;
  selection: {
    count: number;
    /** Hand of every selected note, 'mixed', or null with nothing selected. */
    hand: 'R' | 'L' | 'mixed' | null;
  };
  selectedClipId: number | null;
  audio: { status: AudioStatus; message: string | null; stretching: boolean };
  piano: { loading: boolean; loaded: number; total: number };
  /** Taps so far in the current tap-tempo run (0 when idle). */
  taps: number;
  /** Last thing that went wrong (opening a file, loading the piano), shown until dismissed. */
  error: string | null;
}

export const DEFAULT_EDITOR_PREFS: EditorPrefs = {
  snap: 16,
  noteLength: 0,
  hand: 'auto',
  metronome: true,
  countIn: true,
  hearNotes: true,
  metronomeVolume: 0.5,
};

const PREFS_KEY = 'klavi.editor.v1';

function loadPrefs(): EditorPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_EDITOR_PREFS;
    // `mode` (Record / Place) is gone: double-clicking adds notes, and recording needs no mode.
    const { mode: _mode, ...stored } = JSON.parse(raw) as Partial<EditorPrefs> & { mode?: unknown };
    return { ...DEFAULT_EDITOR_PREFS, ...stored };
  } catch {
    return DEFAULT_EDITOR_PREFS;
  }
}

export const editorStore = createStore<EditorState>()(() => ({
  prefs: loadPrefs(),
  transport: 'stopped',
  doc: null,
  canUndo: false,
  canRedo: false,
  selection: { count: 0, hand: null },
  selectedClipId: null,
  audio: { status: 'none', message: null, stretching: false },
  piano: { loading: false, loaded: 0, total: 0 },
  taps: 0,
  error: null,
}));

export type EditorStore = typeof editorStore;

export function updateEditorPrefs(patch: Partial<EditorPrefs>): void {
  editorStore.setState((s) => ({ prefs: { ...s.prefs, ...patch } }));
}

// Prefs persist whenever they change, whoever changes them (the engine toggles some from shortcuts).
editorStore.subscribe((state, prev) => {
  if (state.prefs === prev.prefs) return;
  try {
    globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify(state.prefs));
  } catch {
    // Storage unavailable: prefs still apply for this session.
  }
});
