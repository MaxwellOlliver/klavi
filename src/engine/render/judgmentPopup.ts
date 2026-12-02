/**
 * Motion for the judgment labels thrown up from a key when a note is judged.
 * Pure (no Pixi) so it can be tested; the Renderer owns the sprites.
 *
 * Time is wall-clock ms (performance.now()), not song ms: the animation is
 * feedback, so it plays at the same speed whatever the song rate.
 */

/** A hit label reaches the top of its arc after this long, and is back where it started at twice this. */
const APEX_MS = 260;
/** How long a label lives, from throw to gone: it fades out as it falls back to where it started. */
export const POPUP_LIFE_MS = 2 * APEX_MS + 40;
const FADE_FROM_MS = 330;
/** A miss only hops a little, then drops through the keyboard. */
const MISS_APEX_MS = 150;
const MISS_HEIGHT = 0.25;
/** Highest stack level; more overlapping labels than this share the top one. */
const MAX_LEVEL = 3;
/** Most a label tilts, at the end of its life (radians). */
const MAX_TILT = 0.14;

export interface PopupPose {
  /** Pixels above the throw point (negative once it has fallen below it). */
  rise: number;
  /** Sideways drift in pixels. */
  dx: number;
  alpha: number;
  scale: number;
  rotation: number;
}

/**
 * Where a label is `ageMs` after it was thrown. `apexPx` is how high a hit
 * goes; `drift` (-1…1) pushes it sideways and tilts it. Writes into `out`.
 */
export function popupPose(ageMs: number, apexPx: number, drift: number, miss: boolean, out: PopupPose): PopupPose {
  const t = Math.max(0, ageMs);
  const apexMs = miss ? MISS_APEX_MS : APEX_MS;
  const height = miss ? apexPx * MISS_HEIGHT : apexPx;
  const u = t / apexMs;
  out.rise = height * (2 * u - u * u); // a thrown object: up to `height` at apexMs, then falling faster and faster

  const life = Math.min(1, t / POPUP_LIFE_MS);
  out.dx = drift * 18 * life;
  out.rotation = drift * MAX_TILT * life;
  out.alpha = t <= FADE_FROM_MS ? 1 : Math.max(0, 1 - (t - FADE_FROM_MS) / (POPUP_LIFE_MS - FADE_FROM_MS));
  // Pops in a little oversized, then settles.
  out.scale = t < 70 ? 0.6 + 0.55 * (t / 70) : t < 160 ? 1.15 - 0.15 * ((t - 70) / 90) : 1;
  return out;
}

export interface PopupSlot {
  active: boolean;
  bornMs: number;
  x: number;
  halfWidth: number;
  level: number;
}

/**
 * Which stack level a new label at `x` goes on: the lowest one with no live
 * label it would overlap. Each level is thrown from one label-height higher,
 * on the same arc, so labels on different levels never touch. Checking every
 * live label (not just this chord's) matters: two labels on one level would
 * cross mid-air, one rising and one falling. Allocation-free.
 */
export function pickLevel(slots: readonly PopupSlot[], nowMs: number, x: number, halfWidth: number): number {
  for (let level = 0; level < MAX_LEVEL; level++) {
    let free = true;
    for (const s of slots) {
      if (!s.active || s.level !== level || nowMs - s.bornMs >= POPUP_LIFE_MS) continue;
      if (Math.abs(s.x - x) < s.halfWidth + halfWidth) {
        free = false;
        break;
      }
    }
    if (free) return level;
  }
  return MAX_LEVEL;
}
