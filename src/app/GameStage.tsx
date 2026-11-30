import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Game } from '../engine/Game';
import { bachPreludeDemo } from '../engine/map/demo';
import { importMidi } from '../engine/map/importMidi';
import type { KlaviMap } from '../engine/map/types';
import { klaviStore } from '../state/store';
import { KeyboardFit } from './KeyboardFit';
import { KeyboardSetupCard } from './KeyboardSetup';
import { Results } from './Results';
import { useKlavi } from './useKlavi';

interface Props {
  game: Game | null;
  onGame: (game: Game | null) => void;
  /** Song to load when the game starts (the demo if null). */
  initialMap?: KlaviMap | null;
}

export async function openMidiFile(game: Game, file: File): Promise<void> {
  try {
    const map = importMidi(await file.arrayBuffer(), file.name);
    game.loadMap(map);
  } catch (err) {
    klaviStore.setState({ status: 'error', error: `Couldn't read ${file.name}: ${err instanceof Error ? err.message : String(err)}` });
  }
}

export function GameStage({ game, onGame, initialMap = null }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const initialRef = useRef(initialMap);
  const [dragging, setDragging] = useState(false);
  const status = useKlavi((s) => s.status);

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
        created.loadMap(initialRef.current ?? bachPreludeDemo());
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

  useEffect(() => {
    if (!game) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') game.togglePause();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && game) void openMidiFile(game, file);
  };

  return (
    <main
      className="stage"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div ref={hostRef} className="stage-canvas" />
      {status !== 'playing' && <StageOverlay game={game} />}
      {dragging && <div className="drop-hint">Drop a .mid file to play it</div>}
    </main>
  );
}

function StageOverlay({ game }: { game: Game | null }) {
  const status = useKlavi((s) => s.status);
  const song = useKlavi((s) => s.song);
  const settings = useKlavi((s) => s.settings);
  const progress = useKlavi((s) => s.audioProgress);
  const error = useKlavi((s) => s.error);
  const settingUp = useKlavi((s) => s.rangeSetup !== null);

  if (settingUp) return <KeyboardSetupCard game={game} />;
  if (status === 'finished') return <Results game={game} />;

  return (
    <div className="overlay">
      <div className="card">
        {status === 'empty' && <p className="muted">Loading…</p>}

        {status === 'ready' && song && (
          <>
            <p className="eyebrow">Ready</p>
            <h2>{song.title}</h2>
            {song.composer && <p className="muted">{song.composer}</p>}
            <div className="chips">
              <span className="chip">{settings.hands === 'both' ? 'Both hands' : settings.hands === 'R' ? 'Right hand' : 'Left hand'}</span>
              <span className="chip">{Math.round(settings.rate * 100)}% speed</span>
              {settings.waitMode && <span className="chip chip-accent">Wait mode</span>}
            </div>
            <KeyboardFit game={game} />
            <button className="btn btn-primary btn-lg" onClick={() => void game?.start()} disabled={!game}>
              Start
            </button>
            <p className="hint">Esc pauses. No MIDI keyboard? Use A–' on your computer keyboard.</p>
          </>
        )}

        {status === 'loading-audio' && (
          <>
            <p className="eyebrow">Loading piano</p>
            <div className="progress">
              <div className="progress-bar" style={{ width: progress && progress.total ? `${(100 * progress.loaded) / progress.total}%` : '8%' }} />
            </div>
            <p className="muted">{progress && progress.total ? `${progress.loaded} / ${progress.total} samples` : 'Fetching samples…'}</p>
          </>
        )}

        {status === 'paused' && (
          <>
            <p className="eyebrow">Paused</p>
            <h2>{song?.title}</h2>
            <div className="row">
              <button className="btn btn-primary" onClick={() => game?.resume()}>
                Resume
              </button>
              <button className="btn" onClick={() => void game?.start()}>
                Restart
              </button>
              <button className="btn btn-ghost" onClick={() => game?.stop()}>
                Stop
              </button>
            </div>
          </>
        )}

        {status === 'error' && (
          <>
            <p className="eyebrow eyebrow-danger">Something went wrong</p>
            <p>{error}</p>
            <button
              className="btn"
              onClick={() => {
                if (!game) return;
                game.loadMap(bachPreludeDemo());
              }}
            >
              Back to the demo
            </button>
          </>
        )}
      </div>
    </div>
  );
}
