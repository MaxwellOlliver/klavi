import type { Game } from '../engine/Game';
import { activeKeyboard, type ActiveKeyboard } from '../engine/range/activeKeyboard';
import { fitRange, keyCount, shiftByOctaves, type KeyRange, type RangeFit } from '../engine/range/keyRange';
import { octaveShiftName, rangeName } from './music';
import { useKlavi } from './useKlavi';

/**
 * The connected keyboard songs are checked against, or null. Same rule as the
 * renderer (activeKeyboard), selected piecewise so each selection is stable.
 */
export function useActiveKeyboard(): ActiveKeyboard | null {
  const key = useKlavi((s) => activeKeyboard(s)?.key ?? null);
  const measured = useKlavi((s) => activeKeyboard(s)?.measured ?? null);
  const shift = useKlavi((s) => activeKeyboard(s)?.shift ?? 0);
  if (key === null) return null;
  return { key, measured, shift, range: measured ? shiftByOctaves(measured, shift) : null };
}

/** Whether the player's part fits the active keyboard; null when either is unknown. */
export function usePartFit(): { needed: KeyRange; keyboard: KeyRange; fit: RangeFit } | null {
  const needed = useKlavi((s) => s.song?.playerRange ?? null);
  const active = useActiveKeyboard();
  if (!needed || !active?.range) return null;
  return { needed, keyboard: active.range, fit: fitRange(needed, active.range) };
}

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
