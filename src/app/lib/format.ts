/** Time formatting shared by the screens. Note and range names are in music.ts. */

/** m:ss */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** "1:05.250" */
export function formatTime(ms: number, decimals = 1): string {
  const sign = ms < 0 ? '-' : '';
  const abs = Math.abs(ms) / 1000;
  const minutes = Math.floor(abs / 60);
  const seconds = abs - minutes * 60;
  const width = decimals > 0 ? 3 + decimals : 2;
  return `${sign}${minutes}:${seconds.toFixed(decimals).padStart(width, '0')}`;
}
