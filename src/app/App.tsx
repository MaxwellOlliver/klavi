import { useState } from 'react';
import type { Game } from '../engine/Game';
import { GameStage } from './GameStage';
import { Sidebar } from './Sidebar';
import { useKlavi } from './useKlavi';

export function App() {
  const [game, setGame] = useState<Game | null>(null);
  const song = useKlavi((s) => s.song);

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
        {song && (
          <div className="now-playing">
            <span className="now-title">{song.title}</span>
            {song.composer && <span className="now-composer">{song.composer}</span>}
          </div>
        )}
        <div className="topbar-spacer" />
        <span className="build-tag">spike · phase 1</span>
      </header>
      <div className="layout">
        <Sidebar game={game} />
        <GameStage game={game} onGame={setGame} />
      </div>
    </div>
  );
}
