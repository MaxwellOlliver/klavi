import type { MapColors } from '@/engine/map/types';

/** A steady hue per song or map (cyan through violet to pink), for its tile and glow when it has no colours of its own. */
export function hueFor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return 160 + (h % 190);
}

/** What a tile is made of: the map's cover, and its colours for when it has none. */
export interface TileLook {
  cover?: string;
  colors?: MapColors;
}

/** The two ends of a song's tile gradient: its own colours, or a hue from its id. */
export function colorsFor(id: string, colors?: MapColors): readonly [from: string, to: string] {
  if (colors) return colors;
  const hue = hueFor(id);
  return [`hsl(${hue} 100% 62%)`, `hsl(${(hue + 50) % 360} 100% 52%)`];
}

/**
 * The tile of a song or map, as a CSS background-image: its cover image, or a
 * gradient in its colours when it has none. Covers and colours only reach
 * maps through parseKlaviMap or the editor, which accept nothing but base64
 * data URLs and `#rrggbb` colours, so they're safe in the CSS.
 */
export function tileFor(id: string, look: TileLook = {}): string {
  if (look.cover) return `url("${look.cover}")`;
  const [from, to] = colorsFor(id, look.colors);
  return `linear-gradient(135deg, ${from}, ${to})`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "Edited just now", "Edited 5 minutes ago", "Edited yesterday", "Edited on 12 Nov"… */
export function editedLabel(at: number, now: number): string {
  const ago = Math.max(0, now - at);
  if (ago < MINUTE) return 'Edited just now';
  if (ago < HOUR) return plural('Edited', Math.floor(ago / MINUTE), 'minute');
  if (ago < DAY) return plural('Edited', Math.floor(ago / HOUR), 'hour');
  const days = Math.floor(ago / DAY);
  if (days === 1) return 'Edited yesterday';
  if (days < 7) return `Edited ${days} days ago`;
  if (days < 14) return 'Edited last week';
  return `Edited on ${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
}

const plural = (verb: string, n: number, unit: string) => `${verb} ${n} ${unit}${n === 1 ? '' : 's'} ago`;
