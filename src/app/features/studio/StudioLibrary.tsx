import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { compileMap } from '@/engine/map/compile';
import type { KlaviMap } from '@/engine/map/types';
import { createMap, deleteMap, duplicateMap, loadMapAudio, saveMapAudio, type StudioMap } from '@/state/mapLibrary';
import { Choices } from '@/app/components/Choices';
import { SearchIcon, UploadIcon } from '@/app/components/icons';
import { useMaps } from '@/app/hooks/useMaps';
import { downloadPackage } from '@/app/lib/download';
import { formatDuration } from '@/app/lib/format';
import { navigate } from '@/app/lib/routes';
import { readSongFile, SONG_FILE_ACCEPT } from '@/app/lib/songFiles';
import { editedLabel, tileFor } from '@/app/lib/tiles';

type Sort = 'recent' | 'name';

const SORTS: { value: Sort; label: string }[] = [
  { value: 'recent', label: 'Recent' },
  { value: 'name', label: 'Name' },
];

/**
 * Studio's front page: the player's maps as tiles, with New map and Import.
 * New, Import and clicking a map all open it in the editor.
 */
export function StudioLibrary() {
  const maps = useMaps((s) => s.maps);
  const loaded = useMaps((s) => s.loaded);
  const [sort, setSort] = useState<Sort>('recent');
  const [query, setQuery] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const stats = useMemo(() => new Map(maps.map((m) => [m.id, mapStats(m.map)])), [maps]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q ? maps.filter((m) => `${m.map.meta.title} ${m.map.meta.composer ?? ''}`.toLowerCase().includes(q)) : maps;
    return sort === 'name' ? [...filtered].sort((a, b) => a.map.meta.title.localeCompare(b.map.meta.title)) : filtered;
  }, [maps, query, sort]);

  // A click anywhere else closes a map's menu.
  useEffect(() => {
    if (!menuFor) return;
    const close = () => setMenuFor(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuFor]);

  const newMap = async () => navigate({ name: 'editor', mapId: (await createMap()).id });

  const importFile = async (file: File) => {
    setError(null);
    try {
      const { map, audio } = await readSongFile(file);
      const entry = await createMap(map);
      if (audio) await saveMapAudio(entry.id, audio); // before the editor opens and looks for it
      navigate({ name: 'editor', mapId: entry.id });
    } catch (err) {
      setError(`Couldn't open ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  /** The map with its song, as one .klavi file. */
  const exportMap = async (entry: StudioMap) => downloadPackage(entry.map, entry.map.audio ? await loadMapAudio(entry.id) : null);

  const remove = (entry: StudioMap) => {
    if (window.confirm(`Delete “${entry.map.meta.title}”? This can't be undone.`)) void deleteMap(entry.id);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void importFile(file);
  };

  const now = Date.now();

  return (
    <div
      className="studio-lib"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <div className="studio-glow" />
      <div className="neon-floor" />

      <div className="studio-content">
        <header className="studio-head">
          <div>
            <h1>Studio</h1>
            <p className="studio-sub">{loaded ? `${maps.length} map${maps.length === 1 ? '' : 's'} · saved in this browser` : 'Loading your maps…'}</p>
          </div>
          <div className="spacer" />
          <button className="btn-soft" onClick={() => fileRef.current?.click()} title="Start a map from a .klavi package, a .mid file or a .klavi.json map">
            <UploadIcon />
            Import
          </button>
          <button className="btn-cta" onClick={() => void newMap()}>
            <PlusIcon />
            New map
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={SONG_FILE_ACCEPT}
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void importFile(file);
            }}
          />
        </header>
        {error && (
          <p className="studio-error" role="alert">
            {error}
          </p>
        )}

        {loaded && maps.length === 0 ? (
          <div className="studio-empty">
            <h2>Make your first map</h2>
            <p>Record along to a song on your keyboard, or place notes on the grid. You can also start from a MIDI file.</p>
            <button className="btn-play" onClick={() => void newMap()}>
              New map
            </button>
          </div>
        ) : (
          <>
            <div className="studio-filters">
              <Choices label="Sort maps" options={SORTS} value={sort} onChange={setSort} />
              <div className="spacer" />
              <label className="search studio-search">
                <SearchIcon />
                <input type="search" placeholder="Search your maps" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
            </div>
            {shown.length === 0 && query && <p className="studio-none">No maps match “{query}”.</p>}
            <div className="map-grid">
              {shown.map((entry) => {
                const s = stats.get(entry.id);
                return (
                  <div
                    key={entry.id}
                    className="map-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate({ name: 'editor', mapId: entry.id })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && e.target === e.currentTarget) navigate({ name: 'editor', mapId: entry.id });
                    }}
                  >
                    <div className="map-thumb" style={{ backgroundImage: tileFor(entry.id, entry.map.meta) }}>
                      {entry.map.audio && (
                        <span className="map-badge">
                          <WaveIcon />
                          Audio
                        </span>
                      )}
                      <span className="map-open">
                        <PencilIcon />
                        Open in editor
                      </span>
                      <button
                        className="map-more"
                        aria-label={`More for ${entry.map.meta.title}`}
                        aria-haspopup="menu"
                        aria-expanded={menuFor === entry.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuFor(menuFor === entry.id ? null : entry.id);
                        }}
                      >
                        <DotsIcon />
                      </button>
                      {menuFor === entry.id && (
                        <div className="map-menu" role="menu" onClick={(e) => e.stopPropagation()}>
                          <button role="menuitem" onClick={() => (setMenuFor(null), void duplicateMap(entry.id))}>
                            Duplicate
                          </button>
                          <button role="menuitem" onClick={() => (setMenuFor(null), void exportMap(entry))}>
                            Export .klavi
                          </button>
                          <button role="menuitem" className="map-menu-danger" onClick={() => (setMenuFor(null), remove(entry))}>
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="map-title">{entry.map.meta.title || 'Untitled'}</div>
                    <div className="map-meta">
                      {editedLabel(entry.updatedAt, now)}
                      {s && ` · ${formatDuration(s.durationMs)} · ${s.notes.toLocaleString()} note${s.notes === 1 ? '' : 's'}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {dragging && <div className="drop-hint">Drop a .klavi, .mid or .klavi.json to start a map from it</div>}
    </div>
  );
}

function mapStats(map: KlaviMap): { durationMs: number; notes: number } {
  return { durationMs: compileMap(map, 'both').durationMs, notes: map.parts.reduce((sum, p) => sum + p.notes.length, 0) };
}

const icon = (paths: ReactNode, size = 16) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths}
  </svg>
);

export const PlusIcon = () => icon(<path d="M12 5v14M5 12h14" />);
const PencilIcon = () => icon(<path d="M4 20h4L19 9l-4-4L4 16z" />, 15);
const WaveIcon = () => icon(<path d="M4 12h1M8 8v8M12 5v14M16 9v6M20 11v2" />, 13);
const DotsIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="1.6" />
    <circle cx="12" cy="12" r="1.6" />
    <circle cx="19" cy="12" r="1.6" />
  </svg>
);
