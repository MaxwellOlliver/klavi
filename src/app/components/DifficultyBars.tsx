import type { Difficulty } from '@/engine/map/types';
import { DIFFICULTY_LEVELS, difficultyTone } from '@/app/lib/difficulty';

/** A difficulty as five bars, the first `level` lit in its tone. */
export function DifficultyBars({ level }: { level: Difficulty }) {
  return (
    <span className={`bars bars-${difficultyTone(level)}`} aria-label={`Difficulty ${level} of 5`}>
      {DIFFICULTY_LEVELS.map((i) => (
        <i key={i} className={i <= level ? 'on' : ''} />
      ))}
    </span>
  );
}
