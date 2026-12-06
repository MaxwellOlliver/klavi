import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type WheelEvent } from 'react';
import { soundInfo, type SoundId } from '@/engine/audio/sounds';
import type { Game } from '@/engine/Game';
import { isTyping } from '@/engine/input/keyboardInput';
import type { SongRecord } from '@/engine/judge/bests';
import { MODE_NAMES, PLAY_MODES, type PlayMode } from '@/engine/judge/modes';
import { compileMap, type HandSelection } from '@/engine/map/compile';
import { mapFingerprint } from '@/engine/map/fingerprint';
import { songDifficulty } from '@/engine/map/songStats';
import type { Difficulty, KlaviMap } from '@/engine/map/types';
import { keyCount } from '@/engine/range/keyRange';
import { handColors } from '@/engine/render/noteColors';
import { recordKey } from '@/state/bests';
import { addSong, ensureSongAudio, libraryStore, removeSong, selectSong, songAudioFile, type LibrarySong } from '@/state/songLibrary';
import { updateSettings } from '@/state/store';
import { DifficultyBars } from '@/app/components/DifficultyBars';
import { IconChoices } from '@/app/components/IconChoices';
import { SearchIcon, UploadIcon } from '@/app/components/icons';
import { Kbd } from '@/app/components/Kbd';
import { Stepper } from '@/app/components/Stepper';
import { useBests } from '@/app/hooks/useBests';
import { useKlavi } from '@/app/hooks/useKlavi';
import { useLibrary } from '@/app/hooks/useLibrary';
import type { AudioFile } from '@/app/lib/download';
import { formatDuration } from '@/app/lib/format';
import { rangeName, smallestKeyboardFor } from '@/app/lib/music';
import { readSongFile, SONG_FILE_ACCEPT } from '@/app/lib/songFiles';
import { colorsFor, tileFor } from '@/app/lib/tiles';
import { KeyboardFit } from '@/app/features/keyboard/KeyboardFit';
import { useActiveKeyboard } from '@/app/features/keyboard/useActiveKeyboard';
import { HandsIcon, ModeIcon } from './RunIcons';
import { LIST_METRICS, songListLayout } from './songListLayout';

interface Props {
  game: Game | null;
  /** Open a song in Studio's editor. */
  onEdit: (map: KlaviMap, audio: AudioFile | null) => void;
  /** False while something covers song select (settings, keyboard setup): it ignores keys then. */
  active: boolean;
}

interface SongStats {
  durationMs: number;
  bpm: number;
  notes: number;
  difficulty: Difficulty;
  /** The map was given its difficulty (else it's estimated from the chosen part). */
  difficultySet: boolean;
  /** The instrument the song brings, or null when it plays on the player's sound. */
  sound: SoundId | null;
}

const HANDS = (['L', 'R', 'both'] as const).map((value) => ({ value, label: { L: 'Left', R: 'Right', both: 'Both' }[value], icon: <HandsIcon hands={value} /> }));

const MODES = PLAY_MODES.map((value) => ({ value, label: MODE_NAMES[value], icon: <ModeIcon mode={value} /> }));

/** One line each: the mode's icon and name say the rest. */
const MODE_HINTS: Record<PlayMode, string> = {
  practice: 'Waits at each chord until you play it. Never sets a personal best.',
  normal: 'The song plays on whatever you do. At 100% or faster it can set a best.',
  survival: 'Like Normal, but misses drain your health, and an empty bar fails.',
  auto: 'Klavi plays your part so you can watch and listen. Not scored.',
};

const LICENSE_LABELS: Record<string, string> = {
  'public-domain': 'Public domain',
  'cc-by': 'CC BY',
  'cc-by-sa': 'CC BY-SA',
  original: 'Original',
};

const ORIGIN_LABELS = { bundled: 'Included with Klavi', imported: 'Imported', studio: 'From Studio' } as const;

/** Wait this long after the selection settles before playing its preview. */
const PREVIEW_DELAY_MS = 350;

/**
 * The Play screen when nothing is running: the song list on the right, the
 * selected song on the left with its options and Play. Choosing a song loads
 * it into the game (so its keyboard fit is known) and plays a preview.
 */
export function SongSelect({ game, onEdit, active }: Props) {
  const songs = useLibrary((s) => s.songs);
  const selectedId = useLibrary((s) => s.selectedId);
  const hands = useKlavi((s) => s.settings.hands);
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** Previews start only once the player has chosen a song themselves (browsers need a gesture for audio). */
  const userPicked = useRef(false);
  const wheel = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const [listHeight, setListHeight] = useState(0);

  // The list's height decides whether it fits or scrolls to keep the selection centred.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => setListHeight(list.clientHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    measure();
    return () => observer.disconnect();
  }, []);

  const visible = useMemo(() => filterSongs(songs, query), [songs, query]);
  const selected = visible.find((s) => s.id === selectedId) ?? visible[0] ?? null;
  const selectedIndex = selected ? visible.indexOf(selected) : -1;
  const layout = songListLayout(visible.length, selectedIndex, listHeight);
  const stats = useMemo(() => songStats(songs, hands), [songs, hands]);
  const fingerprints = useMemo(() => new Map(songs.map((s) => [s.id, mapFingerprint(s.map)])), [songs]);
  const records = useBests((s) => s.records);
  /** The selected hands' record of a song: its best, last practice run and plays. */
  const recordOf = (song: LibrarySong): SongRecord | undefined => records[recordKey(fingerprints.get(song.id) ?? '', hands)];

  // The selected song is the one loaded in the game; its preview follows a moment later.
  // A package's recording is decoded on first choice; the song then comes back with it and loads again.
  useEffect(() => {
    if (!game || !selected) return;
    void ensureSongAudio(selected.id);
    loadIfNeeded(game, selected);
    if (!userPicked.current) return;
    const timer = setTimeout(() => void game.startPreview(), PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [game, selected]);

  const pick = (index: number) => {
    const song = visible[Math.max(0, Math.min(visible.length - 1, index))];
    if (!song) return;
    userPicked.current = true;
    selectSong(song.id);
  };

  const play = async () => {
    if (!game || !selected) return;
    // Its recording first, if it's still being decoded, then always the song shown, even if a load raced the selection.
    await ensureSongAudio(selected.id);
    const song = libraryStore.getState().songs.find((s) => s.id === selected.id) ?? selected;
    loadIfNeeded(game, song);
    void game.start();
  };

  /** "Edit in Studio" takes the song's recording along. */
  const edit = async (song: LibrarySong) => onEdit(song.map, await songAudioFile(song));

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const inSearch = e.target === searchRef.current;
      if (!inSearch && isTyping(e.target)) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        pick(selectedIndex + (e.key === 'ArrowDown' ? 1 : -1));
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        void play();
      } else if (e.key.toLowerCase() === 'f' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape' && inSearch) {
        setQuery('');
        searchRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onWheel = (e: WheelEvent) => {
    wheel.current += e.deltaY;
    if (Math.abs(wheel.current) < 40) return;
    pick(selectedIndex + Math.sign(wheel.current));
    wheel.current = 0;
  };

  const importFile = async (file: File) => {
    setImportError(null);
    try {
      const { map, audio } = await readSongFile(file);
      userPicked.current = true;
      await addSong(map, audio);
    } catch (err) {
      setImportError(`Couldn't read ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void importFile(file);
  };

  const remove = (song: LibrarySong) => {
    if (window.confirm(`Remove “${song.map.meta.title}” from your songs?`)) void removeSong(song.id);
  };

  return (
    <div
      className="song-select"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {/* The selected song's cover fills the screen, dim and blurred, like osu's song select. Keyed so a new cover fades in. */}
      {selected?.map.meta.cover && <div key={`${selected.id}:${selected.map.meta.cover.length}`} className="ss-cover" style={{ backgroundImage: tileFor(selected.id, selected.map.meta) }} />}
      <div className="ss-glow" style={{ backgroundColor: selected ? colorsFor(selected.id, selected.map.meta.colors)[0] : undefined }} />
      <div className="ss-glow ss-glow-2" />
      <div className="neon-floor" />

      {selected && (
        <SongDetail song={selected} stats={stats.get(selected.id)} record={recordOf(selected)} game={game} onPlay={play} onEdit={(song) => void edit(song)} onRemove={remove} />
      )}

      <div className="ss-listhead">
        <label className="search">
          <SearchIcon />
          <input ref={searchRef} type="search" placeholder="Search songs and composers" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button className="btn-soft" onClick={() => fileRef.current?.click()} title="Add a .klavi package, a .mid file or a .klavi.json map to your songs">
          <UploadIcon />
          Import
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
      </div>
      {importError && (
        <p className="ss-error" role="alert">
          {importError}
        </p>
      )}

      <div
        ref={listRef}
        className={`ss-list ${layout.moreAbove ? 'ss-list-fade-top' : ''} ${layout.moreBelow ? 'ss-list-fade-bottom' : ''}`}
        onWheel={onWheel}
        // A click takes focus from the search as usual but doesn't give it to the row: the keys work from the window,
        // and isTyping counts a focused listbox as typing, which stopped ↑ ↓, Enter and the computer-keyboard piano.
        onMouseDown={(e) => {
          e.preventDefault();
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        }}
        role="listbox"
        aria-label="Songs"
      >
        {visible.length === 0 && <p className="ss-empty">No songs match “{query}”.</p>}
        {visible.map((song, i) => {
          const d = i - selectedIndex;
          const top = layout.tops[i]!;
          if (top < -2 * LIST_METRICS.pitch || top > listHeight + LIST_METRICS.pitch) return null; // off screen
          const s = stats.get(song.id);
          return (
            <button
              key={song.id}
              type="button"
              role="option"
              aria-selected={d === 0}
              tabIndex={-1}
              className={`ss-item ${d === 0 ? 'ss-item-on' : ''}`}
              style={{
                transform: `translate(${(Math.pow(Math.abs(d), 1.5) * 14).toFixed(1)}px, ${top.toFixed(1)}px)`,
                opacity: Math.max(0.12, 1 - Math.abs(d) * 0.16),
              }}
              onClick={() => (d === 0 ? undefined : pick(i))}
              onDoubleClick={() => d === 0 && play()}
            >
              <span className="ss-thumb" style={{ backgroundImage: tileFor(song.id, song.map.meta) }} />
              <span className="ss-meta">
                <span className="ss-item-title">{song.map.meta.title}</span>
                <span className="ss-item-sub">
                  {song.map.meta.composer ?? 'Unknown composer'}
                  {song.origin !== 'bundled' && <span className="ss-origin"> · {ORIGIN_LABELS[song.origin]}</span>}
                </span>
              </span>
              {s && <DifficultyBars level={s.difficulty} />}
              <span className="ss-len">{s ? formatDuration(s.durationMs) : ''}</span>
              <RowGrade record={recordOf(song)} />
            </button>
          );
        })}
      </div>

      <div className="ss-hints">
        <span>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>Choose
        </span>
        <span>
          <Kbd>Enter</Kbd>Play
        </span>
        <span>
          <Kbd>Ctrl</Kbd>
          <Kbd>F</Kbd>Search
        </span>
        <span className="spacer" />
        <span>
          {songs.length} song{songs.length === 1 ? '' : 's'}
        </span>
      </div>

      {dragging && <div className="drop-hint">Drop a .klavi or .mid file to add it to your songs</div>}
    </div>
  );
}

function SongDetail({
  song,
  stats,
  record,
  game,
  onPlay,
  onEdit,
  onRemove,
}: {
  song: LibrarySong;
  stats: SongStats | undefined;
  record: SongRecord | undefined;
  game: Game | null;
  onPlay: () => void;
  onEdit: (song: LibrarySong) => void;
  onRemove: (song: LibrarySong) => void;
}) {
  const settings = useKlavi((s) => s.settings);
  const previewing = useKlavi((s) => s.previewing);
  /** The mode pointed at, whose hint shows until the pointer leaves. */
  const [modePreview, setModePreview] = useState<PlayMode | null>(null);
  const { meta } = song.map;
  const license = LICENSE_LABELS[meta.license];
  const handColor = handColors(meta.colors);

  return (
    <section className="ss-detail">
      <div className="kicker">
        {previewing ? (
          <>
            <span className="eq-icon" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            Now previewing
          </>
        ) : (
          ORIGIN_LABELS[song.origin]
        )}
      </div>
      <h1 className="ss-title">{meta.title}</h1>
      <div className="ss-sub">{[meta.composer, license].filter(Boolean).join(' · ')}</div>

      <div className="ss-stats">
        <Stat label="Length" value={stats ? formatDuration(stats.durationMs) : '–'} />
        <Stat label="Tempo" value={stats ? `${stats.bpm} bpm` : '–'} />
        <Stat label="Notes" value={stats ? stats.notes.toLocaleString() : '–'} />
        <div className="stat" title={stats?.difficultySet ? 'Set by the map' : 'Estimated from how many notes per second your part has'}>
          <span className="label-k">Difficulty</span>
          <span className="stat-v">{stats ? <DifficultyBars level={stats.difficulty} /> : '–'}</span>
        </div>
        {stats?.sound && (
          <div className="stat" title="This song brings its own instrument; songs without one play on your sound (Settings)">
            <span className="label-k">Sound</span>
            <span className="stat-v">{soundInfo(stats.sound).name}</span>
          </div>
        )}
      </div>

      <FitLine game={game} />
      <BestLine record={record} />

      {/* The hand icons take the colours of the song's falling notes. */}
      <div className="ss-opts" style={{ '--hand-r': handColor.right, '--hand-l': handColor.left } as CSSProperties}>
        <IconChoices label="Mode" options={MODES} value={settings.mode} onChange={(mode) => updateSettings({ mode })} onPreview={setModePreview} />
        <IconChoices label="Hands" options={HANDS} value={settings.hands} onChange={(hands) => updateSettings({ hands })} className="ss-hands" />
        <div className="ss-speed">
          <span className="label-k">Speed</span>
          <Stepper label="Speed" value={settings.rate} min={0.25} max={1.5} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(rate) => updateSettings({ rate })} />
        </div>
      </div>
      <p className={`ss-mode-hint ${modePreview && modePreview !== settings.mode ? 'ss-mode-hint-preview' : ''}`}>{MODE_HINTS[modePreview ?? settings.mode]}</p>

      <div className="ss-actions">
        <button className="btn-play" onClick={onPlay} disabled={!game}>
          Play <Kbd>Enter</Kbd>
        </button>
        <button className="btn-text" onClick={() => onEdit(song)} title="Open this song in Studio to edit its notes">
          Edit in Studio
        </button>
        {song.origin === 'imported' && (
          <button className="btn-text" onClick={() => onRemove(song)}>
            Remove
          </button>
        )}
      </div>
    </section>
  );
}

/** Whether the player's part fits their keyboard, or how many keys it needs when no keyboard is connected. */
function FitLine({ game }: { game: Game | null }) {
  const active = useActiveKeyboard();
  const range = useKlavi((s) => s.song?.playerRange ?? null);
  if (!range) return <p className="fit fit-warn">No notes for the selected hands.</p>;
  if (active) return <KeyboardFit game={game} />;
  const span = keyCount(range);
  const size = smallestKeyboardFor(span);
  return (
    <p className="fit">
      Your part spans {rangeName(range)} ({span} keys){size ? `: fits a ${size}-key keyboard` : ''}
    </p>
  );
}

const percent = (accuracy: number) => `${(accuracy * 100).toFixed(2)}%`;
const timesPlayed = (plays: number) => `played ${plays} time${plays === 1 ? '' : 's'}`;

/**
 * The personal best for the selected hands, or the last practice run when
 * there's no full-speed run yet. Bests come only from Normal or Survival
 * runs at 100% speed or faster (see engine/judge/bests.ts).
 */
function BestLine({ record }: { record: SongRecord | undefined }) {
  const best = record?.best;
  if (best) {
    return (
      <div className="ss-best">
        <span className={`grade grade-${best.grade.toLowerCase()} ss-best-grade`}>{best.grade}</span>
        <div>
          <div className="ss-best-value">{percent(best.accuracy)}</div>
          <div className="ss-best-sub">
            Personal best · {best.points.toLocaleString()} points · {timesPlayed(record?.plays ?? 0)}
          </div>
        </div>
      </div>
    );
  }
  const practice = record?.lastPractice;
  return (
    <div className="ss-best">
      <div>
        <div className="ss-best-value ss-best-none">{practice ? 'No full-speed run yet' : record?.plays ? 'No personal best yet' : 'Not played yet'}</div>
        <div className="ss-best-sub">
          {practice
            ? `Last practice ${percent(practice.accuracy)} at ${Math.round(practice.rate * 100)}%${practice.practice ? ' in Practice' : ''} · ${timesPlayed(record?.plays ?? 0)}`
            : record?.plays
              ? `Play at 100% speed in Normal or Survival to set a personal best · ${timesPlayed(record.plays)}`
              : 'Play at 100% speed in Normal or Survival to set a personal best.'}
        </div>
      </div>
    </div>
  );
}

/** The best grade on a song's row, or a dash. */
function RowGrade({ record }: { record: SongRecord | undefined }) {
  const grade = record?.best?.grade;
  return (
    <span className={`ss-rowgrade ${grade ? `grade-${grade.toLowerCase()}` : 'ss-rowgrade-none'}`} title={grade ? `Personal best ${percent(record?.best?.accuracy ?? 0)}` : 'No personal best yet'}>
      {grade ?? '–'}
    </span>
  );
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="stat">
    <span className="label-k">{label}</span>
    <span className="stat-v">{value}</span>
  </div>
);

/** Load a song into the game unless it's already loaded, and again once its recording is decoded. */
function loadIfNeeded(game: Game, song: LibrarySong): void {
  const recordingArrived = song.audio && game.currentAudio?.buffer !== song.audio.buffer;
  if (game.currentMap !== song.map || recordingArrived) game.loadMap(song.map, song.audio ?? null);
}

function filterSongs(songs: LibrarySong[], query: string): LibrarySong[] {
  const q = query.trim().toLowerCase();
  if (!q) return songs;
  return songs.filter((s) => `${s.map.meta.title} ${s.map.meta.composer ?? ''}`.toLowerCase().includes(q));
}

function songStats(songs: LibrarySong[], hands: HandSelection): Map<string, SongStats> {
  const stats = new Map<string, SongStats>();
  for (const song of songs) {
    const chart = compileMap(song.map, hands);
    stats.set(song.id, {
      durationMs: chart.durationMs,
      bpm: Math.round(song.map.tempo[0]?.bpm ?? 120),
      notes: chart.player.length,
      difficulty: songDifficulty(song.map, chart),
      difficultySet: song.map.meta.difficulty !== undefined,
      sound: song.map.tone?.sound ?? null,
    });
  }
  return stats;
}
