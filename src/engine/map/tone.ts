import { isSoundId, type SoundId } from '../audio/sounds';

/**
 * A map's tone: the instrument its notes play on and the effects they play
 * through (EQ → chorus → delay → reverb), the same in Studio, the song preview
 * and the game. Pure data, so the map format, the store and the UI can use it;
 * audio/ToneRack.ts turns the effects into Web Audio nodes.
 *
 * Maps without a tone play dry on the player's own sound, exactly as before
 * tones existed.
 */

/** Delay time as a note value of the song's tempo ('free' uses `timeMs`). Dotted = ×1.5, t = triplet. */
export type DelayDivision = '1/2' | '1/4' | '1/4.' | '1/8' | '1/8.' | '1/8t' | '1/16' | 'free';

export interface EqTone {
  on: boolean;
  /** dB, ±12: low shelf, mid bell and high shelf. */
  low: number;
  mid: number;
  high: number;
}

export interface ChorusTone {
  on: boolean;
  /** 0…1, dry to wet. */
  mix: number;
  /** LFO speed, Hz. */
  rate: number;
  /** 0…1 */
  depth: number;
}

export interface DelayTone {
  on: boolean;
  mix: number;
  division: DelayDivision;
  /** Used when `division` is 'free'. */
  timeMs: number;
  /** 0…0.9: how much of each echo comes back. */
  feedback: number;
  /** Echoes lose the highs above this, Hz. */
  highCut: number;
  /** Echoes bounce between left and right. */
  pingPong: boolean;
}

export interface ReverbTone {
  on: boolean;
  mix: number;
  /** 0…1: from a small room to a long hall. */
  size: number;
  /** 0…1: how quickly the highs die away (higher is darker). */
  damping: number;
  /** Gap before the reverb starts, ms. */
  preDelayMs: number;
}

export interface MapTone {
  /** The instrument (see audio/sounds.ts). Absent: the player's own sound. */
  sound?: SoundId;
  eq: EqTone;
  chorus: ChorusTone;
  delay: DelayTone;
  reverb: ReverbTone;
}

/** The effects, in the order the sound goes through them. */
export type ToneModule = 'eq' | 'chorus' | 'delay' | 'reverb';
export const TONE_MODULES: readonly ToneModule[] = ['eq', 'chorus', 'delay', 'reverb'];

/** Numeric parameters of each module, for knobs and validation. */
export interface ToneRange {
  min: number;
  max: number;
  /** Knob reset (double-click) and the value a missing field gets. */
  default: number;
  /** Log scales for frequencies and times, so the knob spends as long on 100–200 Hz as on 5–10 kHz. */
  scale?: 'log';
}

export const TONE_RANGES = {
  eq: {
    low: { min: -12, max: 12, default: 0 },
    mid: { min: -12, max: 12, default: 0 },
    high: { min: -12, max: 12, default: 0 },
  },
  chorus: {
    mix: { min: 0, max: 1, default: 0.5 },
    rate: { min: 0.1, max: 6, default: 0.8, scale: 'log' },
    depth: { min: 0, max: 1, default: 0.4 },
  },
  delay: {
    mix: { min: 0, max: 1, default: 0.22 },
    timeMs: { min: 30, max: 1500, default: 350, scale: 'log' },
    feedback: { min: 0, max: 0.9, default: 0.35 },
    highCut: { min: 500, max: 16000, default: 4500, scale: 'log' },
  },
  reverb: {
    mix: { min: 0, max: 1, default: 0.28 },
    size: { min: 0, max: 1, default: 0.55 },
    damping: { min: 0, max: 1, default: 0.35 },
    preDelayMs: { min: 0, max: 200, default: 12 },
  },
} as const satisfies { [M in ToneModule]: Partial<Record<keyof MapTone[M], ToneRange>> };

export const DELAY_DIVISIONS: readonly { value: DelayDivision; label: string; beats: number }[] = [
  { value: '1/2', label: '1/2', beats: 2 },
  { value: '1/4', label: '1/4', beats: 1 },
  { value: '1/4.', label: '1/4 dotted', beats: 1.5 },
  { value: '1/8', label: '1/8', beats: 0.5 },
  { value: '1/8.', label: '1/8 dotted', beats: 0.75 },
  { value: '1/8t', label: '1/8 triplet', beats: 1 / 3 },
  { value: '1/16', label: '1/16', beats: 0.25 },
  { value: 'free', label: 'Free (ms)', beats: 0 },
];

/** Every module off, each set to a good starting point for when it's turned on. */
export const DEFAULT_TONE: MapTone = {
  eq: { on: false, low: 0, mid: 0, high: 0 },
  chorus: { on: false, mix: 0.5, rate: 0.8, depth: 0.4 },
  delay: { on: false, mix: 0.22, division: '1/8.', timeMs: 350, feedback: 0.35, highCut: 4500, pingPong: true },
  reverb: { on: false, mix: 0.28, size: 0.55, damping: 0.35, preDelayMs: 12 },
};

export interface TonePreset {
  id: string;
  name: string;
  tone: MapTone;
}

const preset = (id: string, name: string, patch: { [M in ToneModule]?: Partial<MapTone[M]> }): TonePreset => ({
  id,
  name,
  tone: {
    eq: { ...DEFAULT_TONE.eq, ...patch.eq },
    chorus: { ...DEFAULT_TONE.chorus, ...patch.chorus },
    delay: { ...DEFAULT_TONE.delay, ...patch.delay },
    reverb: { ...DEFAULT_TONE.reverb, ...patch.reverb },
  },
});

export const TONE_PRESETS: readonly TonePreset[] = [
  preset('dry', 'Dry', {}),
  preset('room', 'Studio room', { reverb: { on: true, mix: 0.22, size: 0.3, damping: 0.45, preDelayMs: 6 } }),
  preset('hall', 'Concert hall', { eq: { on: true, low: 1.5, mid: 0, high: -1 }, reverb: { on: true, mix: 0.34, size: 0.78, damping: 0.4, preDelayMs: 24 } }),
  preset('cathedral', 'Cathedral', { eq: { on: true, low: 2, mid: -1, high: -2 }, reverb: { on: true, mix: 0.5, size: 0.95, damping: 0.55, preDelayMs: 45 } }),
  preset('vintage', 'Vintage keys', {
    eq: { on: true, low: 2, mid: 1.5, high: -4 },
    chorus: { on: true, mix: 0.45, rate: 0.6, depth: 0.5 },
    reverb: { on: true, mix: 0.2, size: 0.35, damping: 0.6, preDelayMs: 8 },
  }),
  preset('dream', 'Dreamy', {
    chorus: { on: true, mix: 0.35, rate: 0.35, depth: 0.6 },
    delay: { on: true, mix: 0.25, division: '1/8.', feedback: 0.45, highCut: 3200, pingPong: true },
    reverb: { on: true, mix: 0.45, size: 0.85, damping: 0.3, preDelayMs: 30 },
  }),
  preset('ambient', 'Ambient echoes', {
    eq: { on: true, low: -2, mid: 0, high: 2 },
    delay: { on: true, mix: 0.32, division: '1/4', feedback: 0.6, highCut: 2400, pingPong: true },
    reverb: { on: true, mix: 0.55, size: 0.92, damping: 0.25, preDelayMs: 60 },
  }),
];

/** True when some effect is on. */
export function isToneActive(tone: MapTone | undefined): boolean {
  return tone !== undefined && TONE_MODULES.some((m) => tone[m].on);
}

/** The preset whose effects a tone has exactly (the instrument doesn't count), or null for custom ones. */
export function presetOf(tone: MapTone | undefined): TonePreset | null {
  const t = tone ?? DEFAULT_TONE;
  return TONE_PRESETS.find((p) => sameEffects(p.tone, t)) ?? null;
}

/** The tone with this instrument, or with none (the player's own sound). */
export function withSound(tone: MapTone, sound: SoundId | null): MapTone {
  const { sound: _current, ...effects } = tone;
  return sound === null ? effects : { ...effects, sound };
}

function sameEffects(a: MapTone, b: MapTone): boolean {
  return TONE_MODULES.every((m) => {
    const x = a[m] as unknown as Record<string, unknown>;
    const y = b[m] as unknown as Record<string, unknown>;
    return Object.keys(x).every((k) => x[k] === y[k]);
  });
}

/** Seconds between echoes: the note value at `bpm` (quarter-note beats), or the free time. */
export function delaySeconds(delay: DelayTone, bpm: number): number {
  const division = DELAY_DIVISIONS.find((d) => d.value === delay.division);
  const seconds = !division || division.value === 'free' || !(bpm > 0) ? delay.timeMs / 1000 : (division.beats * 60) / bpm;
  return Math.min(MAX_DELAY_S, Math.max(MIN_DELAY_S, seconds));
}

export const MIN_DELAY_S = 0.02;
export const MAX_DELAY_S = 2;

// ── Validation ──────────────────────────────────────────────────────

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Reads a tone from parsed JSON: every number is clamped to its range and
 * anything missing or invalid falls back to the default, so a tone from a
 * newer or hand-edited map still loads. Returns undefined when `json` isn't a
 * tone at all.
 */
export function parseTone(json: unknown): MapTone | undefined {
  if (!isObject(json)) return undefined;
  const tone = {} as Record<ToneModule, Record<string, unknown>>;
  for (const module of TONE_MODULES) {
    const src = isObject(json[module]) ? json[module] : {};
    const defaults = DEFAULT_TONE[module] as unknown as Record<string, unknown>;
    const ranges = TONE_RANGES[module] as Record<string, ToneRange>;
    const out: Record<string, unknown> = {};
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = src[key];
      const range = ranges[key];
      if (range) out[key] = typeof value === 'number' && Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, value)) : fallback;
      else if (typeof fallback === 'boolean') out[key] = typeof value === 'boolean' ? value : fallback;
      else if (key === 'division') out[key] = DELAY_DIVISIONS.some((d) => d.value === value) ? value : fallback;
    }
    tone[module] = out;
  }
  const parsed = tone as unknown as MapTone;
  // A sound this version doesn't have is dropped: the player's own sound plays instead.
  return isSoundId(json.sound) ? { sound: json.sound, ...parsed } : parsed;
}
