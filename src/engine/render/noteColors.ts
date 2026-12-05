import type { MapColors } from '../map/types';

/** Klavi's own hand colours: cyan for the right hand, pink for the left. */
export const DEFAULT_HAND_COLORS = { right: '#22e8ff', left: '#ff2bd6' } as const;

export interface HandColors {
  right: string;
  left: string;
}

/** Lightness (0…1) a falling note's colour is kept within, so it reads on the black playfield. */
const MIN_LIGHTNESS = 0.5;
const MAX_LIGHTNESS = 0.8;

/**
 * The falling notes' colour for each hand: the map's colours (the first for
 * the right hand, the second for the left), kept light enough to read on
 * black, or Klavi's cyan and pink when the map has none.
 */
export function handColors(colors: MapColors | null | undefined): HandColors {
  if (!colors) return { ...DEFAULT_HAND_COLORS };
  return { right: readableNoteColor(colors[0]), left: readableNoteColor(colors[1]) };
}

/** A `#rrggbb` colour with its lightness kept between MIN_LIGHTNESS and MAX_LIGHTNESS (hue and saturation stay). */
export function readableNoteColor(hex: string): string {
  const [h, s, l] = toHsl(hex);
  const clamped = Math.min(MAX_LIGHTNESS, Math.max(MIN_LIGHTNESS, l));
  return clamped === l ? hex.toLowerCase() : fromHsl(h, s, clamped);
}

/** The light rim around a note: its colour two-thirds of the way to white. */
export function rimColor(hex: string): string {
  const n = hexNumber(hex);
  const lift = (c: number) => Math.round(c + (255 - c) * 0.67);
  return toHex(lift((n >> 16) & 255), lift((n >> 8) & 255), lift(n & 255));
}

export const hexNumber = (hex: string): number => Number.parseInt(hex.slice(1), 16);

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function toHsl(hex: string): [h: number, s: number, l: number] {
  const n = hexNumber(hex);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const channel = (k: number) => {
    const t = (k + h / 30) % 12;
    return Math.round((l - a * Math.max(-1, Math.min(t - 3, 9 - t, 1))) * 255);
  };
  return toHex(channel(0), channel(8), channel(4));
}
