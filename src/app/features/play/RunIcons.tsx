import type { ReactNode } from 'react';
import type { PlayMode } from '@/engine/judge/modes';
import type { HandSelection } from '@/engine/map/compile';

/**
 * The icons of a run's options in song select: one per mode, and the hands
 * the player plays. Outlined, 24-unit grid, in the text colour; the hands are
 * drawn in the hand colours instead when `--hand-r` / `--hand-l` are set.
 */

const MODE_PATHS: Record<PlayMode, ReactNode> = {
  // A mortarboard: practice is for learning.
  practice: (
    <>
      <path d="M2.5 9.5 12 5l9.5 4.5L12 14z" />
      <path d="M6.5 11.7V16c0 1.5 2.5 3 5.5 3s5.5-1.5 5.5-3v-4.3M21.5 9.5V15" />
    </>
  ),
  // Two beamed notes: just play the song.
  normal: (
    <>
      <path d="M9 17.5V6.2l10-2.5v11.3" />
      <circle cx="6.5" cy="17.5" r="2.5" fill="currentColor" />
      <circle cx="16.5" cy="15" r="2.5" fill="currentColor" />
    </>
  ),
  // A heart with a pulse: the health bar.
  survival: (
    <>
      <path d="M12 20.5s-8.5-5-8.5-10.8A4.5 4.5 0 0 1 12 7.3a4.5 4.5 0 0 1 8.5 2.4c0 5.8-8.5 10.8-8.5 10.8z" />
      <path d="M7.5 12.5h2.3l1.3-2.2 1.9 4.2 1.3-2h2.2" />
    </>
  ),
  // A robot: Klavi plays it.
  auto: (
    <>
      <rect x="4.5" y="8.5" width="15" height="11" rx="3" />
      <path d="M12 8.5V5.6M2.5 12.5v3M21.5 12.5v3M10 16.3h4" />
      <circle cx="12" cy="4.3" r="1.3" />
      <circle cx="9.3" cy="12.8" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="14.7" cy="12.8" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
};

export function ModeIcon({ mode }: { mode: PlayMode }) {
  return (
    <svg className="run-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {MODE_PATHS[mode]}
    </svg>
  );
}

/**
 * A right hand seen from above, as it lies on the keys: the thumb on the left.
 * The left hand is its mirror image. It spans x 1.25–19.3, so it's shifted to centre.
 */
const HAND =
  'M18.5 12V8.5a1.5 1.5 0 0 0-3 0V12M15.5 11V5a1.5 1.5 0 0 0-3 0v6M12.5 10.5V3.5a1.5 1.5 0 0 0-3 0v7M9.5 11V5.5a1.5 1.5 0 0 0-3 0V14l-1.8-2.2a1.5 1.5 0 0 0-2.3 1.9L5.8 18.5A6 6 0 0 0 10.8 21.5H13.5A5 5 0 0 0 18.5 16.5V12';

const RIGHT = 'var(--hand-r, currentColor)';
const LEFT = 'var(--hand-l, currentColor)';

export function HandsIcon({ hands }: { hands: HandSelection }) {
  const common = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
  if (hands === 'both') {
    // Side by side as they sit at the piano, thumbs toward the middle; scaled to 0.8, so the stroke is widened to match.
    return (
      <svg className="run-icon run-icon-wide" viewBox="0 0 32 24" width="27" height="20" strokeWidth="2" {...common}>
        <path d={HAND} stroke={LEFT} transform="matrix(-0.8 0 0 0.8 16.5 2.6)" />
        <path d={HAND} stroke={RIGHT} transform="matrix(0.8 0 0 0.8 15.5 2.6)" />
      </svg>
    );
  }
  return (
    <svg className="run-icon" viewBox="0 0 24 24" width="20" height="20" strokeWidth="1.6" {...common}>
      <path d={HAND} stroke={hands === 'R' ? RIGHT : LEFT} transform={hands === 'R' ? 'translate(1.7 0)' : 'matrix(-1 0 0 1 22.3 0)'} />
    </svg>
  );
}
