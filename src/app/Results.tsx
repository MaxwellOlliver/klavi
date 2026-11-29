import type { Game } from '../engine/Game';
import { JUDGMENTS, type Judgment } from '../engine/judge/Judge';
import { useKlavi } from './useKlavi';

const LABELS: Record<Judgment, string> = { perfect: 'Perfect', great: 'Great', good: 'Good', meh: 'Meh', miss: 'Miss' };

export function Results({ game }: { game: Game | null }) {
  const results = useKlavi((s) => s.results);
  const song = useKlavi((s) => s.song);
  if (!results) return null;

  return (
    <div className="overlay">
      <div className="card results">
        <p className="eyebrow">{results.practice ? 'Practice run' : 'Results'}</p>
        <h2>{song?.title}</h2>
        <div className="results-head">
          <div className={`grade grade-${results.grade.toLowerCase()}`}>{results.grade}</div>
          <div className="results-numbers">
            <div className="big-number">{(results.accuracy * 100).toFixed(2)}%</div>
            <div className="muted">
              {results.points.toLocaleString()} pts · max combo {results.maxCombo}/{results.total}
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
        <div className="chips">
          <span className="chip">{results.hands === 'both' ? 'Both hands' : results.hands === 'R' ? 'Right hand' : 'Left hand'}</span>
          <span className="chip">{Math.round(results.rate * 100)}% speed</span>
          {results.practice && <span className="chip chip-accent">Wait mode</span>}
          {results.extraNotes > 0 && <span className="chip">{results.extraNotes} extra notes</span>}
          {results.skipped > 0 && (
            <span className="chip" title="Wait mode didn't wait for notes your keyboard can't play">
              {results.skipped} out of reach, skipped
            </span>
          )}
        </div>
        <div className="row">
          <button className="btn btn-primary" onClick={() => void game?.start()}>
            Play again
          </button>
          <button className="btn btn-ghost" onClick={() => game?.stop()}>
            Back
          </button>
        </div>
      </div>
    </div>
  );
}
