import type { MapColors } from '@/engine/map/types';

/** Ready-made colour pairs for a map's tile, in Klavi's neon range. */
export const MAP_COLOR_PRESETS: readonly { name: string; colors: MapColors }[] = [
  { name: 'Neon', colors: ['#8b5cff', '#ff2bd6'] },
  { name: 'Ice', colors: ['#22e8ff', '#8b5cff'] },
  { name: 'Ocean', colors: ['#2f7bff', '#22e8ff'] },
  { name: 'Mint', colors: ['#2bffb4', '#2f9bff'] },
  { name: 'Lime', colors: ['#c6ff3b', '#2bffb4'] },
  { name: 'Gold', colors: ['#ffd23b', '#ff7a2f'] },
  { name: 'Sunset', colors: ['#ff7a2f', '#ff2b7a'] },
  { name: 'Ember', colors: ['#ff3b3b', '#ffb02f'] },
  { name: 'Rose', colors: ['#ff6fb5', '#a45cff'] },
  { name: 'Steel', colors: ['#a7adc8', '#4a4f6e'] },
];

export const sameColors = (a: MapColors | undefined, b: MapColors | undefined): boolean => a?.[0] === b?.[0] && a?.[1] === b?.[1];

/** The hue (0…359) of a `#rrggbb` colour; greys count as 0. */
export function hueOf(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360) % 360;
}

/** `#rrggbb` for a hue at full saturation and the given lightness (0…100). */
export function hslHex(hue: number, lightness: number): string {
  const l = lightness / 100;
  const a = Math.min(l, 1 - l);
  const channel = (k: number) => {
    const t = (k + hue / 30) % 12;
    const v = l - a * Math.max(-1, Math.min(t - 3, 9 - t, 1));
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** The two ends of a tile gradient at a hue, as bright as the automatic ones (see tiles.ts). */
export const gradientFrom = (hue: number): string => hslHex(hue, 62);
export const gradientTo = (hue: number): string => hslHex(hue, 52);

const HUE_NAMES: readonly [below: number, name: string][] = [
  [15, 'Red'],
  [45, 'Orange'],
  [65, 'Yellow'],
  [95, 'Lime'],
  [150, 'Green'],
  [175, 'Teal'],
  [200, 'Cyan'],
  [240, 'Blue'],
  [270, 'Violet'],
  [295, 'Purple'],
  [320, 'Magenta'],
  [345, 'Pink'],
];

/** A plain name for a hue, for the colour sliders. */
export function hueName(hue: number): string {
  const h = ((hue % 360) + 360) % 360;
  return HUE_NAMES.find(([below]) => h < below)?.[1] ?? 'Red';
}
