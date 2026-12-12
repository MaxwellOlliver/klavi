import type { Judgment } from './Judge';

/**
 * How a run plays (decided with the user):
 * - practice: wait mode, the clock waits at each chord until it's played;
 * - normal: a real run, scored;
 * - survival: a real run with a health bar; it fails when health runs out;
 * - auto: Klavi plays the player's part itself, to watch and listen. Never scored.
 */
export type PlayMode = 'practice' | 'normal' | 'survival' | 'auto';

export const PLAY_MODES: readonly PlayMode[] = ['practice', 'normal', 'survival', 'auto'];

/** What the HUD, song select and results call each mode. */
export const MODE_NAMES: Readonly<Record<PlayMode, string>> = { practice: 'Practice', normal: 'Normal', survival: 'Survival', auto: 'Auto play' };

export const isPlayMode =(value: unknown): value is PlayMode => typeof value === 'string' && (PLAY_MODES as readonly string[]).includes(value);

/** Practice is wait mode: the transport waits at each chord. */
export const waitsAtChords = (mode: PlayMode): boolean => mode === 'practice';

/**
 * A paused run counts 3, 2, 1 before it goes on when it's scored note by
 * note. Practice waits at each chord anyway, and auto play needs no hands.
 */
export const countsInOnResume = (mode: PlayMode): boolean => mode === 'normal' || mode === 'survival';

/** How much each judgment changes health in survival (decided: strict). Health runs 0…1 and starts full. */
export const HEALTH_CHANGE: Readonly<Record<Judgment, number>> = { perfect: 0.02, great: 0.01, good: -0.01, meh: -0.04, miss: -0.12 };

export const FULL_HEALTH = 1;

/** Health after one judgment, kept within 0…1. */
export function healthAfter(health: number, judgment: Judgment): number {
  return Math.min(FULL_HEALTH, Math.max(0, health + HEALTH_CHANGE[judgment]));
}

/** A survival run fails when health is gone. */
export const isFailed = (health: number): boolean => health <= 1e-9;
