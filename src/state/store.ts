import { createStore } from 'zustand/vanilla';
import type { HandSelection } from '../engine/map/compile';
import type { MidiDeviceInfo, MidiStatus } from '../engine/input/midiInput';
import type { Grade, Judgment } from '../engine/judge/Judge';
import type { KeyRange } from '../engine/range/keyRange';
import type { RangeSetupState } from '../engine/range/RangeSetup';

/**
 * App-wide state. Vanilla (React-free) so the engine can read and write it
 * directly; React subscribes through useKlavi(). The engine never pushes
 * per-frame data here: gameplay HUD is drawn in the canvas.
 */

export interface Settings {
  hands: HandSelection;
  /** Playback rate, 0.25 … 1.5. */
  rate: number;
  /** Transport freezes at each chord until it is played. */
  waitMode: boolean;
  /** How long (song ms) a note takes to fall from the top to the hit line. */
  scrollMs: number;
  /** Subtracted from input timestamps; positive if you tend to land late because of latency. */
  inputOffsetMs: number;
  /** Play the sampled piano for your own notes. Off = use the keyboard's own sound. */
  liveSound: boolean;
}

export type GameStatus = 'empty' | 'ready' | 'loading-audio' | 'playing' | 'paused' | 'finished' | 'error';

export interface SongInfo {
  title: string;
  composer?: string;
  source?: string;
  license: string;
  range: { low: number; high: number };
  /** Range of the notes the player plays with the current hand selection; null if none. */
  playerRange: KeyRange | null;
  playerNotes: number;
}

/** What Klavi remembers about a MIDI keyboard, keyed by deviceKey(). */
export interface KeyboardProfile {
  /** Device name when it was measured, for showing it while it's unplugged. */
  name: string;
  /** Notes it sends with no octave shift or transpose. null = the player skipped measuring it. */
  range: KeyRange | null;
}

export interface Results {
  points: number;
  accuracy: number;
  grade: Grade;
  counts: Record<Judgment, number>;
  maxCombo: number;
  total: number;
  extraNotes: number;
  /** Notes wait mode passed over because the keyboard can't play them. */
  skipped: number;
  rate: number;
  hands: HandSelection;
  /** Wait mode was on: shown as practice, not a real score. */
  practice: boolean;
}

export interface KlaviState {
  settings: Settings;
  status: GameStatus;
  error: string | null;
  song: SongInfo | null;
  midi: {
    status: MidiStatus;
    devices: MidiDeviceInfo[];
    error: string | null;
    /** Key of the device that played last (or the first connected one): the keyboard songs are checked against. */
    active: string | null;
  };
  /** Measured keyboards. Persisted automatically (see the subscription at the end of this file). */
  keyboards: Record<string, KeyboardProfile>;
  /**
   * Octave shift each keyboard seems to have this session, inferred from notes
   * outside its measured range (octave buttons usually reset on power-off, so
   * this isn't persisted).
   */
  octaveShift: Record<string, number>;
  /** Keyboard range setup in progress, or null. */
  rangeSetup: RangeSetupState | null;
  keyboardOctaveBase: number;
  /** Piano samples loaded and AudioContext unlocked. */
  audioReady: boolean;
  audioProgress: { loaded: number; total: number } | null;
  results: Results | null;
}

export const DEFAULT_SETTINGS: Settings = {
  hands: 'R',
  rate: 0.75,
  waitMode: true,
  scrollMs: 2200,
  inputOffsetMs: 0,
  liveSound: true,
};

const SETTINGS_KEY = 'klavi.settings.v1';
const KEYBOARDS_KEY = 'klavi.keyboards.v1';

function loadSettings(): Settings {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const isRange = (v: unknown): v is KeyRange =>
  typeof v === 'object' && v !== null && Number.isInteger((v as KeyRange).low) && Number.isInteger((v as KeyRange).high);

function loadKeyboards(): Record<string, KeyboardProfile> {
  try {
    const raw = globalThis.localStorage?.getItem(KEYBOARDS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (typeof parsed !== 'object' || parsed === null) return {};
    const keyboards: Record<string, KeyboardProfile> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const { name, range } = (value ?? {}) as Partial<KeyboardProfile>;
      if (typeof name === 'string' && (range === null || isRange(range))) keyboards[key] = { name, range };
    }
    return keyboards;
  } catch {
    return {};
  }
}

export const klaviStore = createStore<KlaviState>()(() => ({
  settings: loadSettings(),
  status: 'empty',
  error: null,
  song: null,
  midi: { status: 'idle', devices: [], error: null, active: null },
  keyboards: loadKeyboards(),
  octaveShift: {},
  rangeSetup: null,
  keyboardOctaveBase: 60,
  audioReady: false,
  audioProgress: null,
  results: null,
}));

export type KlaviStore = typeof klaviStore;

export function updateSettings(patch: Partial<Settings>): void {
  const settings = { ...klaviStore.getState().settings, ...patch };
  klaviStore.setState({ settings });
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable (private mode, quota); settings still apply for this session.
  }
}

// Measured keyboards persist whenever they change, so the engine only has to set state.
klaviStore.subscribe((state, prev) => {
  if (state.keyboards === prev.keyboards) return;
  try {
    globalThis.localStorage?.setItem(KEYBOARDS_KEY, JSON.stringify(state.keyboards));
  } catch {
    // Same as settings: works for this session without storage.
  }
});
