import { useEffect } from 'react';
import type { Game } from '@/engine/Game';
import { countsAsBest } from '@/engine/judge/bests';
import { JUDGMENTS, type Judgment } from '@/engine/judge/Judge';
import { MODE_NAMES } from '@/engine/judge/modes';
import { recordKey } from '@/state/bests';
import { Kbd } from '@/app/components/Kbd';
import { useBests } from '@/app/hooks/useBests';
import { useKlavi } from '@/app/hooks/useKlavi';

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
  const auto = results.mode === 'auto';
  const details = [
    MODE_NAMES[results.mode],
    HAND_LABELS[results.hands],
    `${Math.round(results.rate * 100)}% speed`,
    ...(results.extraNotes > 0 && !auto ? [`${results.extraNotes} extra notes`] : []),
    ...(results.skipped > 0 ? [`${results.skipped} out of reach, skipped`] : []),
    ...(results.freestyleNotes > 0 ? [`${results.freestyleNotes} freestyle notes`] : []),
  ];

  const newBest = lastRun?.newBest ?? false;
  const counted = countsAsBest(results);
  const previous = lastRun?.previousBest ?? null;
  const bestNote = auto
    ? 'Auto play isn’t scored or saved. Pick another mode to play it yourself.'
    : results.failed
      ? 'Health ran out. Failed runs don’t set a personal best.'
      : newBest
        ? previous
          ? `Up from ${(previous.accuracy * 100).toFixed(2)}%`
          : 'Your first full-speed run of this part'
        : counted
          ? best
            ? `Personal best ${(best.accuracy * 100).toFixed(2)}%`
            : null
          : results.practice
            ? 'Practice runs don’t set a personal best: play at 100% speed in Normal or Survival.'
            : 'Runs below 100% speed don’t set a personal best.';
  const kicker = auto ? 'Auto play' : results.failed ? 'Failed' : newBest ? 'New personal best' : counted ? 'Results' : 'Practice run';
  const kickerClass = results.failed ? 'kicker-fail' : newBest ? 'kicker-best' : '';
  // A failed run shows F, like osu; the record keeps the grade its accuracy earned.
  const grade = results.failed ? 'F' : results.grade;

  return (
    <div className="menu-overlay" role="dialog" aria-label="Results">
      <div className={`kicker ${kickerClass}`}>{kicker}</div>
      <h2 className="menu-title">{song?.title}</h2>

      <div className="results-head">
        {!auto && <div className={`grade grade-${grade.toLowerCase()}`}>{grade}</div>}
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
      <p className="menu-sub results-details" title={results.skipped > 0 ? "Practice didn't wait for notes your keyboard can't play" : undefined}>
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
