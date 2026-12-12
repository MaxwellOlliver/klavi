/**
 * The timing behind the run-event visuals (arenas, warning bands, tile
 * effects). Pure (no Pixi) so it can be tested; EventFx owns the sprites.
 *
 * Arena fades and particle motion run on wall-clock ms (performance.now()):
 * they're decoration, so they move at the same speed whatever the song rate.
 * Anything that lines up with the falling notes (bands, the banner's time
 * left) uses song ms.
 */

import type { Judgment } from '../judge/Judge';

/** How long an arena takes to fade in or out, roughly (the time constant of the ease). */
export const ARENA_FADE_MS = 220;

/** Eases `current` towards `target` over `dtMs` of wall-clock time, frame-rate independent. */
export function easeMix(current: number, target: number, dtMs: number, tauMs = ARENA_FADE_MS): number {
  if (dtMs <= 0) return current;
  const next = current + (target - current) * (1 - Math.exp(-dtMs / tauMs));
  return Math.abs(next - target) < 0.002 ? target : next;
}

/** Share of an event still to come at song time `nowMs`: 1 at its start, 0 at its end. */
export function timeLeft(startMs: number, endMs: number, nowMs: number): number {
  if (endMs <= startMs) return 0;
  return Math.min(1, Math.max(0, (endMs - nowMs) / (endMs - startMs)));
}

/** Screen y of song time `ms`, where notes at that time are (the hit line is at `hitY`). */
export function yOfTime(ms: number, nowMs: number, hitY: number, pxPerMs: number): number {
  return hitY - (ms - nowMs) * pxPerMs;
}

/** A slow 0…1 pulse, offset per `seed` so neighbours don't pulse together. */
export function pulse(tMs: number, periodMs: number, seed: number): number {
  return 0.5 + 0.5 * Math.sin((tMs / periodMs) * Math.PI * 2 + seed);
}

/** How strongly a ghost note shows: its base opacity, breathing between 75% and 125% of it. */
export function ghostAlpha(base: number, tMs: number, seed: number): number {
  return base * (0.75 + 0.5 * pulse(tMs, 3200, seed));
}

/** Where a Spotlight note's sheen is, 0 (top) … 1 (bottom), sweeping down every 2.4 s, staggered per note. */
export function sheenPhase(tMs: number, seed: number): number {
  const u = (tMs / 2400 + seed * 0.137) % 1;
  return u < 0 ? u + 1 : u;
}

/** A glint's size and opacity, 0…1: it twinkles in and out every 1.8 s. */
export function glintAmount(tMs: number, seed: number): number {
  return Math.max(0, Math.sin((tMs / 1800 + seed * 0.29) * Math.PI * 2));
}

/** What a Spotlight hit throws up: sparks, the ring's scale, and whether it flashes. Meh and misses throw nothing. */
export interface Burst {
  sparks: number;
  ring: number;
  flare: boolean;
}

const BURSTS: Readonly<Record<Judgment, Burst>> = {
  perfect: { sparks: 16, ring: 1, flare: true },
  great: { sparks: 12, ring: 0.85, flare: true },
  good: { sparks: 6, ring: 0.6, flare: false },
  meh: { sparks: 0, ring: 0, flare: false },
  miss: { sparks: 0, ring: 0, flare: false },
};

export const burstFor = (judgment: Judgment): Burst => BURSTS[judgment];

/** Angle (radians from straight up) of spark `i` of `count`, fanned across ±75°. */
export function sparkAngle(i: number, count: number): number {
  const spread = (75 * Math.PI) / 180;
  if (count <= 1) return 0;
  return -spread + (2 * spread * i) / (count - 1);
}

/** A Freestyle ribbon grows from its key while the key is held: this tall (px) after `heldMs`. */
export function ribbonHeight(heldMs: number, maxPx: number): number {
  return Math.min(maxPx, 24 + Math.max(0, heldMs) * 0.14);
}

/** Once its key is let go a ribbon floats up and fades out over this long. */
export const RIBBON_FADE_MS = 2400;

/** How far (px) a ribbon has floated up `releasedMs` after its key was let go. */
export const ribbonRise = (releasedMs: number): number => Math.max(0, releasedMs) * 0.09;

/** How opaque a ribbon still is `releasedMs` after its key was let go: 1 down to 0. */
export const ribbonFade = (releasedMs: number): number => Math.max(0, 1 - Math.max(0, releasedMs) / RIBBON_FADE_MS);
