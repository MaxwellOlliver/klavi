import type { Game } from '@/engine/Game';
import { keyCount } from '@/engine/range/keyRange';
import { useKlavi } from '@/app/hooks/useKlavi';
import { octaveShiftName, rangeName } from '@/app/lib/music';
import { useActiveKeyboard, usePartFit } from './useActiveKeyboard';

/** Ready-screen line: does this piece fit the player's keyboard, and what to do if not. */
export function KeyboardFit({ game }: { game: Game | null }) {
  const active = useActiveKeyboard();
  const partFit = usePartFit();
  const hasPart = useKlavi((s) => !!s.song?.playerRange);
  const bothHands = useKlavi((s) => s.settings.hands === 'both');
  const practice = useKlavi((s) => s.settings.mode === 'practice');
  if (!active || !hasPart) return null;

  if (!partFit) {
    return (
      <button className="btn btn-ghost btn-sm" onClick={() => game?.beginRangeSetup(active.key)}>
        Measure your keyboard to check this piece fits
      </button>
    );
  }

  const { needed, keyboard, fit } = partFit;
  const skipNote = practice && <p className="hint">Practice won't wait for notes your keyboard can't reach.</p>;
  switch (fit.kind) {
    case 'fits':
      return (
        <p className="fit fit-ok">
          Fits your keyboard ({rangeName(keyboard)}
          {active.shift !== 0 && `, shifted ${octaveShiftName(active.shift)}`})
        </p>
      );
    case 'shift':
      return (
        <div className="fit fit-warn">
          <p>
            Shift your keyboard {octaveShiftName(fit.octaves)} to reach {rangeName(needed)}.
          </p>
          <p className="hint">It reaches {rangeName(keyboard)} now. Use its octave or transpose buttons.</p>
          {skipNote}
        </div>
      );
    case 'too-wide':
      return (
        <div className="fit fit-warn">
          <p>
            This part needs {keyCount(needed)} keys ({rangeName(needed)}). Your keyboard has {keyCount(keyboard)}.
          </p>
          <p className="hint">
            Notes outside {rangeName(keyboard)} can't be played.{bothHands && ' Try one hand at a time.'}
          </p>
          {skipNote}
        </div>
      );
    case 'misaligned':
      return (
        <div className="fit fit-warn">
          <p>
            This part spans {rangeName(needed)}, and your keyboard reaches {rangeName(keyboard)}.
          </p>
          <p className="hint">Octave shifting can't line them up, so some notes will be out of reach.</p>
          {skipNote}
        </div>
      );
  }
}
