/** A pause longer than this starts a new tapping run. */
export const TAP_RESET_MS = 2000;
/** Only the most recent taps count, so the tempo follows the player as they settle in. */
const MAX_TAPS = 9;
const MIN_TAPS = 3;

/**
 * Tap tempo: tap along to the beat, get the bpm.
 */
export class TapTempo {
  private taps: number[] = [];

  /** Record a tap at `atMs` (any monotonic clock). Returns the bpm once there are enough taps, else null. */
  tap(atMs: number): number | null {
    const last = this.taps[this.taps.length - 1];
    if (last !== undefined && (atMs - last > TAP_RESET_MS || atMs <= last)) this.taps = [];
    this.taps.push(atMs);
    if (this.taps.length > MAX_TAPS) this.taps.shift();
    return bpmFromTaps(this.taps);
  }

  get count(): number {
    return this.taps.length;
  }

  reset(): void {
    this.taps = [];
  }
}

/** Average tempo over the taps (least-squares fit of tap time against beat number), or null with too few taps. */
export function bpmFromTaps(taps: readonly number[]): number | null {
  const n = taps.length;
  if (n < MIN_TAPS) return null;
  // The slope of the best-fit line is the beat length; a fit forgives one sloppy tap better than first-to-last.
  const meanX = (n - 1) / 2;
  const meanY = taps.reduce((s, t) => s + t, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - meanX) * (taps[i]! - meanY);
    den += (i - meanX) ** 2;
  }
  const beatMs = num / den;
  return beatMs > 0 ? 60_000 / beatMs : null;
}
