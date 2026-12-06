import { useEffect } from 'react';
import type { Game } from '@/engine/Game';
import { klaviStore, type GameStatus } from '@/state/store';

/** A run is on: from Start (while its sound loads, too) until the player is back at song select. */
export const isRunStatus = (status: GameStatus): boolean =>
  status === 'playing' || status === 'paused' || status === 'resuming' || status === 'finished' || status === 'loading-audio';

/** The history entry a run stands on, on top of the Play screen's own. */
const RUN_ENTRY = { klaviRun: true };
const isRunEntry = (state: unknown): boolean => typeof state === 'object' && state !== null && (state as { klaviRun?: unknown }).klaviRun === true;

/**
 * The browser's Back button during a run: playing (or counting in after a
 * pause), it pauses; paused or on the results, it goes back to song select.
 * It never leaves the Play screen while a run is on.
 *
 * A run has no URL of its own (see `routes.ts`), so this works with one extra
 * history entry on the Play URL, pushed when a run starts. Back pops it: the
 * URL doesn't change, the run reacts, and the entry goes back while the run
 * goes on. Once the run ends the entry is stepped off again, so the next Back
 * leaves Play at once, and a Forward onto an old run's entry steps back too.
 */
export function useRunBackGuard(game: Game | null): void {
  useEffect(() => {
    if (!game) return;
    let playUrl = window.location.href;
    // Our own history.back() (stepping off the run's entry) is on its way: its popstate isn't the player's.
    let steppingOff = false;

    const stepOff = () => {
      if (steppingOff || !isRunEntry(window.history.state)) return;
      steppingOff = true;
      window.history.back();
    };
    // A run stands on its entry; no run, no entry.
    const sync = () => {
      if (!isRunStatus(klaviStore.getState().status)) stepOff();
      else if (!steppingOff && !isRunEntry(window.history.state)) {
        playUrl = window.location.href;
        window.history.pushState(RUN_ENTRY, '');
      }
    };
    const onPop = () => {
      if (steppingOff) {
        steppingOff = false;
        sync();
        return;
      }
      const { status } = klaviStore.getState();
      if (!isRunStatus(status)) {
        stepOff(); // Forward onto an old run's entry
        return;
      }
      // Back during a run. A jump further back (the button's history list) still stays on Play.
      if (window.location.href !== playUrl) window.history.pushState(null, '', playUrl);
      if (status === 'playing' || status === 'resuming') game.pause();
      else if (status === 'paused' || status === 'finished') game.stop();
      sync(); // still running (paused, or the sound still loading): stand on a new entry
    };

    sync();
    window.addEventListener('popstate', onPop);
    const unsubscribe = klaviStore.subscribe((state, prev) => {
      if (isRunStatus(state.status) !== isRunStatus(prev.status)) sync();
    });
    return () => {
      window.removeEventListener('popstate', onPop);
      unsubscribe();
    };
  }, [game]);
}
