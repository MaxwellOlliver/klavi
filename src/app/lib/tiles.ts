/** A steady hue per song or map (cyan through violet to pink), for its tile and glow. */
export function hueFor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return 160 + (h % 190);
}

/**
 * The tile of a song or map, as a CSS background-image: its cover image, or a
 * gradient in its hue when it has none. Covers only reach maps through
 * parseKlaviMap or the editor, which accept nothing but base64 data URLs, so
 * they're safe inside url("…").
 */
export function tileFor(id: string, cover?: string): string {
  if (cover) return `url("${cover}")`;
  const hue = hueFor(id);
  return `linear-gradient(135deg, hsl(${hue} 100% 62%), hsl(${hue + 50} 100% 52%))`;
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
