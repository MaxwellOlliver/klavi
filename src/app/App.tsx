import { useCallback, useEffect, useState } from 'react';
import type { DecodedAudio } from '@/engine/editor/AudioSource';
import type { Game } from '@/engine/Game';
import type { KlaviMap } from '@/engine/map/types';
import { createMap, loadMaps, openMap, saveMapAudio } from '@/state/mapLibrary';
import { loadLibrary, setStudioSong } from '@/state/songLibrary';
import { GameStage } from './features/play/GameStage';
import { SettingsScreen } from './features/settings/SettingsScreen';
import { EditorScreen } from './features/studio/editor/EditorScreen';
import { StudioLibrary } from './features/studio/StudioLibrary';
import { useKlavi } from './hooks/useKlavi';
import { useMaps } from './hooks/useMaps';
import type { AudioFile } from './lib/download';

type Screen = 'play' | 'studio';

const SCREEN_KEY = 'klavi.screen.v1';

function loadScreen(): Screen {
  try {
    const stored = globalThis.localStorage?.getItem(SCREEN_KEY);
    return stored === 'studio' || stored === 'create' ? 'studio' : 'play'; // 'create' was Studio's old name
  } catch {
    return 'play';
  }
}

export function App() {
  const [game, setGame] = useState<Game | null>(null);
  const [screen, setScreenState] = useState<Screen>(loadScreen);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // While a song runs (or its sound loads) the game takes the whole window.
  const inRun = useKlavi((s) => s.status === 'playing' || s.status === 'paused' || s.status === 'finished' || s.status === 'loading-audio');
  const settingUp = useKlavi((s) => s.rangeSetup !== null);
  const mapsLoaded = useMaps((s) => s.loaded);
  const openId = useMaps((s) => s.openId);
  const editing = screen === 'studio' && mapsLoaded && openId !== null;
  // The editor has its own header, and a running song takes the whole window: no top bar then.
  const fullScreen = (screen === 'play' && inRun) || editing;

  useEffect(() => {
    void loadLibrary();
    void loadMaps();
  }, []);
  // Measuring a keyboard happens on the Play screen: get settings out of its way.
  useEffect(() => {
    if (settingUp) setSettingsOpen(false);
  }, [settingUp]);

  const setScreen = useCallback(
    (next: Screen) => {
      if (next === screen) return;
      setScreenState(next);
      try {
        globalThis.localStorage?.setItem(SCREEN_KEY, next);
      } catch {
        // fine: starts on Play next time
      }
    },
    [screen],
  );

  /** "Edit in Studio": a copy of the song (and its recording) becomes a new map, opened in the editor. */
  const editSong = async (map: KlaviMap, audio: AudioFile | null) => {
    const entry = await createMap(map);
    if (audio) await saveMapAudio(entry.id, audio); // before the editor opens and looks for it
    openMap(entry.id);
    setScreen('studio');
  };

  const playSong = (map: KlaviMap, audio: DecodedAudio | null, mapId: string) => {
    setStudioSong(map, audio, mapId);
    setScreen('play');
  };

  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  return (
    <div className={`app app-${screen}`}>
      {!fullScreen && (
        <header className="topbar">
          <div className="logo">KLAVI</div>
          <nav className="nav" role="tablist" aria-label="Screens">
            {(['play', 'studio'] as const).map((s) => (
              <button key={s} role="tab" aria-selected={screen === s} className={`nav-item ${screen === s ? 'nav-item-on' : ''}`} onClick={() => setScreen(s)}>
                {s === 'play' ? 'Play' : 'Studio'}
              </button>
            ))}
          </nav>
          <div className="spacer" />
          <button className="icon-btn" aria-label="Settings" title="Settings" onClick={() => setSettingsOpen(true)}>
            <GearIcon />
          </button>
        </header>
      )}
      {screen === 'play' ? (
        <GameStage game={game} onGame={setGame} onEdit={(map, audio) => void editSong(map, audio)} covered={settingsOpen} />
      ) : editing ? (
        <EditorScreen key={openId} mapId={openId} onPlay={playSong} />
      ) : (
        <StudioLibrary />
      )}
      {settingsOpen && <SettingsScreen game={screen === 'play' ? game : null} onClose={closeSettings} />}
    </div>
  );
}

const GearIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);
