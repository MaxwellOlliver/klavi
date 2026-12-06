import { useEffect, useRef } from 'react';
import { soundInfo } from '@/engine/audio/sounds';
import { Game } from '@/engine/Game';
import type { KlaviMap } from '@/engine/map/types';
import { libraryStore, selectedSong } from '@/state/songLibrary';
import { klaviStore } from '@/state/store';
import { useKlavi } from '@/app/hooks/useKlavi';
import type { AudioFile } from '@/app/lib/download';
import { KeyboardSetupCard } from '@/app/features/keyboard/KeyboardSetup';
import { PauseMenu } from './PauseMenu';
import { Results } from './Results';
import { SongSelect } from './SongSelect';
import { useRunBackGuard } from './useRunBackGuard';

interface Props {
  game: Game | null;
  onGame: (game: Game | null) => void;
  /** Open a song in Studio's editor. */
  onEdit: (map: KlaviMap, audio: AudioFile | null) => void;
  /** Something covers the Play screen (settings): song select ignores keys meanwhile. */
  covered: boolean;
}

/**
 * The Play screen: the game canvas fills it, song select covers it while
 * nothing is running, and the pause menu and results sit over the game.
 */
export function GameStage({ game, onGame, onEdit, covered }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const status = useKlavi((s) => s.status);
  const settingUp = useKlavi((s) => s.rangeSetup !== null);
  const browsing = status === 'empty' || status === 'ready' || status === 'error';

  // Mount the engine once. StrictMode runs this twice in development, so a
  // Game that finishes creating after cleanup destroys itself.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let instance: Game | null = null;

    Game.create(host, klaviStore)
      .then((created) => {
        if (disposed) {
          created.destroy();
          return;
        }
        instance = created;
        const song = selectedSong(libraryStore.getState());
        created.loadMap(song.map, song.audio ?? null);
        onGame(created);
      })
      .catch((err: unknown) => {
        klaviStore.setState({ status: 'error', error: `Could not start the renderer: ${err instanceof Error ? err.message : String(err)}` });
      });

    return () => {
      disposed = true;
      instance?.destroy();
      onGame(null);
    };
  }, [onGame]);

  // Song select covers the canvas: no need to draw it meanwhile.
  useEffect(() => game?.setRendering(!browsing), [game, browsing]);

  // The browser's Back pauses a run, or ends it, instead of leaving Play.
  useRunBackGuard(game);

  useEffect(() => {
    if (!game) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') game.togglePause();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  return (
    <main className="stage">
      <div ref={hostRef} className="stage-canvas" />
      {browsing && <SongSelect game={game} onEdit={onEdit} active={!covered && !settingUp} />}
      {status === 'loading-audio' && <LoadingNotice />}
      {status === 'paused' && <PauseMenu game={game} />}
      {status === 'finished' && <Results game={game} />}
      {status === 'error' && <ErrorNotice game={game} />}
      {settingUp && <KeyboardSetupCard game={game} />}
    </main>
  );
}

/** While the sound's samples load, or the song's recording is fitted to the chosen speed, before a run. */
function LoadingNotice() {
  const settings = useKlavi((s) => s.settings);
  const sound = useKlavi((s) => s.song?.sound ?? s.settings.sound);
  const progress = useKlavi((s) => s.audioProgress);
  const preparingSong = useKlavi((s) => s.preparingSong);
  const fraction = !preparingSong && progress?.total ? progress.loaded / progress.total : null;

  return (
    <div className="menu-overlay menu-overlay-quiet" role="status">
      <div className="kicker">{preparingSong ? 'Preparing the song' : `Loading ${soundInfo(sound).name.toLowerCase()}`}</div>
      <div className="loading-bar">
        <i style={{ width: fraction === null ? '12%' : `${Math.round(fraction * 100)}%` }} className={fraction === null ? 'loading-indeterminate' : ''} />
      </div>
      <p className="menu-sub">
        {preparingSong
          ? `Fitting the recording to ${Math.round(settings.rate * 100)}% speed…`
          : progress?.total
            ? `${progress.loaded} of ${progress.total} samples`
            : 'Fetching samples…'}
      </p>
    </div>
  );
}

function ErrorNotice({ game }: { game: Game | null }) {
  const error = useKlavi((s) => s.error);
  return (
    <div className="error-notice" role="alert">
      <div className="kicker kicker-danger">Something went wrong</div>
      <p>{error}</p>
      <button
        className="btn-soft"
        onClick={() => {
          const song = selectedSong(libraryStore.getState());
          game?.loadMap(song.map, song.audio ?? null);
        }}
        disabled={!game}
      >
        Back to songs
      </button>
    </div>
  );
}
