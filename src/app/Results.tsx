import { useEffect } from 'react';
import type { Game } from '../engine/Game';
import { countsAsBest } from '../engine/judge/bests';
import { JUDGMENTS, type Judgment } from '../engine/judge/Judge';
import { recordKey } from '../state/bests';
import { Kbd } from './controls';
import { useBests } from './useBests';
import { useKlavi } from './useKlavi';

const LABELS: Record<Judgment, string> = { perfect: 'Perfect', great: 'Great', good: 'Good', meh: 'Meh', miss: 'Miss' };
const HAND_LABELS = { both: 'Both hands', R: 'Right hand', L: 'Left hand' } as const;

/** Over the finished song: the grade, accuracy and counts, then Play again or Back to songs. */
export function Results({ game }: { game: Game | null }) {
  const results = useKlavi((s) => s.results);
  const song = useKlavi((s) => s.song);
  const key = song && results ? recordKey(song.fingerprint, results.hands) : null;
  const lastRun = useBests((s) => (key && s.lastRun?.key === key ? s.lastRun : null));
  const best = useBests((s) => (key ? (s.records[key]?.best ?? null) : null));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        void game?.start();
      } else if (e.key === 'Escape') {
        game?.stop();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  if (!results) return null;
  const details = [
    HAND_LABELS[results.hands],
    `${Math.round(results.rate * 100)}% speed`,
    ...(results.practice ? ['Wait mode'] : []),
    ...(results.extraNotes > 0 ? [`${results.extraNotes} extra notes`] : []),
    ...(results.skipped > 0 ? [`${results.skipped} out of reach, skipped`] : []),
  ];

  const newBest = lastRun?.newBest ?? false;
  const counted = countsAsBest(results);
  const previous = lastRun?.previousBest ?? null;
  const bestNote = newBest
    ? previous
      ? `Up from ${(previous.accuracy * 100).toFixed(2)}%`
      : 'Your first full-speed run of this part'
    : counted
      ? best
        ? `Personal best ${(best.accuracy * 100).toFixed(2)}%`
        : null
      : 'Practice runs don’t set a personal best: play at 100% speed with wait mode off.';

  return (
    <div className="menu-overlay" role="dialog" aria-label="Results">
      <div className={`kicker ${newBest ? 'kicker-best' : ''}`}>{newBest ? 'New personal best' : results.practice || !counted ? 'Practice run' : 'Results'}</div>
      <h2 className="menu-title">{song?.title}</h2>

      <div className="results-head">
        <div className={`grade grade-${results.grade.toLowerCase()}`}>{results.grade}</div>
        <div className="results-numbers">
          <div className="num results-accuracy">{(results.accuracy * 100).toFixed(2)}%</div>
          <div className="menu-sub">
            {results.points.toLocaleString()} points · max combo {results.maxCombo} of {results.total}
          </div>
        </div>
      </div>

      <dl className="counts">
        {JUDGMENTS.map((j) => (
          <div key={j} className={`count count-${j}`}>
            <dt>{LABELS[j]}</dt>
            <dd>{results.counts[j]}</dd>
          </div>
        ))}
      </dl>
      <p className="menu-sub results-details" title={results.skipped > 0 ? "Wait mode didn't wait for notes your keyboard can't play" : undefined}>
        {details.join(' · ')}
      </p>
      {bestNote && <p className={`results-best ${newBest ? 'results-best-new' : ''}`}>{bestNote}</p>}

      <div className="menu-actions">
        <button className="btn-play" onClick={() => void game?.start()}>
          Play again <Kbd>Enter</Kbd>
        </button>
        <button className="btn-soft" onClick={() => game?.stop()}>
          Back to songs
        </button>
      </div>
    </div>
  );
}
