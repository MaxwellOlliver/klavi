import { useCallback, useEffect, useState } from 'react';
import type { DecodedAudio } from '@/engine/editor/AudioSource';
import type { Game } from '@/engine/Game';
import type { KlaviMap } from '@/engine/map/types';
import { createMap, loadMaps, saveMapAudio } from '@/state/mapLibrary';
import { loadLibrary, setStudioSong } from '@/state/songLibrary';
import { GameStage } from './features/play/GameStage';
import { isRunStatus } from './features/play/useRunBackGuard';
import { SettingsScreen } from './features/settings/SettingsScreen';
import { EditorScreen } from './features/studio/editor/EditorScreen';
import { StudioLibrary } from './features/studio/StudioLibrary';
import { useKlavi } from './hooks/useKlavi';
import { useMaps } from './hooks/useMaps';
import { useRoute } from './hooks/useRoute';
import type { AudioFile } from './lib/download';
import { navigate, routeHash } from './lib/routes';

export function App() {
  const [game, setGame] = useState<Game | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The URL says where we are (lib/routes.ts): Play, Studio's library, or a map in the editor.
  const route = useRoute();
  const screen = route.name === 'play' ? 'play' : 'studio';
  // While a song runs (or its sound loads) the game takes the whole window.
  const inRun = useKlavi((s) => isRunStatus(s.status));
  const settingUp = useKlavi((s) => s.rangeSetup !== null);
  const mapsLoaded = useMaps((s) => s.loaded);
  const mapId = route.name === 'editor' ? route.mapId : null;
  const mapExists = useMaps((s) => mapId !== null && s.maps.some((m) => m.id === mapId));
  const editorId = mapsLoaded && mapExists ? mapId : null;
  const editing = editorId !== null;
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
  // Keep the URL honest without adding history: an unknown map (deleted, or a link from another
  // browser, since maps live in this one) is the library, and an odd hash is written the usual way.
  useEffect(() => {
    if (mapId !== null && mapsLoaded && !mapExists) navigate({ name: 'studio' }, { replace: true });
    else if (window.location.hash !== '' && window.location.hash !== routeHash(route)) navigate(route, { replace: true });
  }, [route, mapId, mapsLoaded, mapExists]);

  /** "Edit in Studio": a copy of the song (and its recording) becomes a new map, opened in the editor. */
  const editSong = async (map: KlaviMap, audio: AudioFile | null) => {
    const entry = await createMap(map);
    if (audio) await saveMapAudio(entry.id, audio); // before the editor opens and looks for it
    navigate({ name: 'editor', mapId: entry.id });
  };

  const playSong = (map: KlaviMap, audio: DecodedAudio | null, mapId: string) => {
    setStudioSong(map, audio, mapId);
    navigate({ name: 'play' });
  };

  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  return (
    <div className={`app app-${screen}`}>
      {!fullScreen && (
        <header className="topbar">
          <div className="logo">KLAVI</div>
          <nav className="nav" role="tablist" aria-label="Screens">
            {(['play', 'studio'] as const).map((s) => (
              <button key={s} role="tab" aria-selected={screen === s} className={`nav-item ${screen === s ? 'nav-item-on' : ''}`} onClick={() => navigate({ name: s })}>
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
      ) : editorId !== null ? (
        <EditorScreen key={editorId} mapId={editorId} onPlay={playSong} />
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
