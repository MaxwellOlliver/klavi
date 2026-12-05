import type { Difficulty } from '@/engine/map/types';

export const DIFFICULTY_LEVELS: readonly Difficulty[] = [1, 2, 3, 4, 5];

/** The colour a difficulty is drawn in: the right hand's for 1–2, violet for 3, the left hand's for 4–5. */
export const difficultyTone = (level: Difficulty): 'easy' | 'medium' | 'hard' => (level <= 2 ? 'easy' : level === 3 ? 'medium' : 'hard');
