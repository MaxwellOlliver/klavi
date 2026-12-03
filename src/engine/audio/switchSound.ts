import type { KlaviStore } from '../../state/store';
import type { AudioEngine } from './AudioEngine';
import { soundInfo, type SoundId } from './sounds';

/** Played once a newly chosen sound is ready, so the player hears what they picked. */
const TRY_CHORD = [48, 60, 64, 67];

/**
 * Switch to a newly chosen sound: load it (the current one keeps playing
 * meanwhile), report progress in the store, then play a chord (`audition`).
 * Call it from the click that chose the sound, so the AudioContext can
 * resume. A song bringing its own sound switches quietly (`audition` false).
 */
export function switchSound(audio: AudioEngine, store: KlaviStore, id: SoundId, audition = true): void {
  audio.setSound(id);
  if (audio.playingSound === id) {
    store.setState({ soundLoading: null, soundError: null });
    return;
  }
  store.setState({ soundLoading: { id, loaded: 0, total: 0 }, soundError: null });
  void audio.resume().catch(() => {});
  const hadSound = audio.isLoaded;
  audio
    .load((p) => {
      if (audio.sound === id) store.setState({ soundLoading: { id, loaded: p.loaded, total: p.total } });
    })
    .then(
      () => {
        if (audio.sound !== id) return; // another sound was chosen meanwhile; its own call reports it
        store.setState({ soundLoading: null, ...(audio.ctx.state === 'running' ? { audioReady: true } : {}) });
        if (audition) audio.audition(TRY_CHORD, 70, 1.2);
      },
      (err: unknown) => {
        if (audio.sound !== id) return;
        const reason = err instanceof Error ? err.message : String(err);
        store.setState({
          soundLoading: null,
          soundError: `Couldn't load ${soundInfo(id).name} (${reason}). Check your connection${hadSound ? '; the previous sound is still playing' : ''}.`,
        });
      },
    );
}
