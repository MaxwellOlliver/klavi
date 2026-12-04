import { activeKeyboard, type ActiveKeyboard } from '@/engine/range/activeKeyboard';
import { fitRange, shiftByOctaves, type KeyRange, type RangeFit } from '@/engine/range/keyRange';
import { useKlavi } from '@/app/hooks/useKlavi';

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
