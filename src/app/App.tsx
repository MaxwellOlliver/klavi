import { useCallback, useState } from 'react';
import type { Game } from '../engine/Game';
import type { KlaviMap } from '../engine/map/types';
import { draftHasNotes } from '../state/editorDraft';
import { EditorScreen } from './EditorScreen';
import { GameStage } from './GameStage';
import { Sidebar } from './Sidebar';
import { useKlavi } from './useKlavi';

type Screen = 'play' | 'create';

const SCREEN_KEY = 'klavi.screen.v1';

function loadScreen(): Screen {
  try {
    return globalThis.localStorage?.getItem(SCREEN_KEY) === 'create' ? 'create' : 'play';
  } catch {
    return 'play';
  }
}

export function App() {
  const [game, setGame] = useState<Game | null>(null);
  const [screen, setScreenState] = useState<Screen>(loadScreen);
  /** The song the game shows when it mounts (kept across visits to Create). */
  const [playMap, setPlayMap] = useState<KlaviMap | null>(null);
  /** A song to open in the editor instead of its draft. */
  const [editMap, setEditMap] = useState<KlaviMap | null>(null);
  const song = useKlavi((s) => s.song);

  const setScreen = useCallback(
    (next: Screen) => {
      if (next === screen) return;
      if (screen === 'play' && game) setPlayMap(game.currentMap); // come back to the same song
      if (next === 'play') setEditMap(null);
      setScreenState(next);
      try {
        globalThis.localStorage?.setItem(SCREEN_KEY, next);
      } catch {
        // fine: starts on Play next time
      }
    },
    [screen, game],
  );

  const editSong = (map: KlaviMap) => {
    if (draftHasNotes() && !window.confirm(`Open “${map.meta.title}” in Create? It replaces the song you were editing there.`)) return;
    setEditMap(map);
    setScreen('create');
  };

  const playSong = (map: KlaviMap) => {
    setPlayMap(map);
    setScreen('play');
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          klavi
        </div>
        <nav className="tabs" role="tablist" aria-label="Screens">
          {(['play', 'create'] as const).map((s) => (
            <button key={s} role="tab" aria-selected={screen === s} className={`tab ${screen === s ? 'tab-on' : ''}`} onClick={() => setScreen(s)}>
              {s === 'play' ? 'Play' : 'Create'}
            </button>
          ))}
        </nav>
        {screen === 'play' && song && (
          <div className="now-playing">
            <span className="now-title">{song.title}</span>
            {song.composer && <span className="now-composer">{song.composer}</span>}
          </div>
        )}
        <div className="topbar-spacer" />
        <span className="build-tag">spike · phase 1</span>
      </header>
      {screen === 'play' ? (
        <div className="layout">
          <Sidebar game={game} onEdit={editSong} />
          <GameStage game={game} onGame={setGame} initialMap={playMap} />
        </div>
      ) : (
        <EditorScreen initialMap={editMap} onPlay={playSong} />
      )}
    </div>
  );
}
