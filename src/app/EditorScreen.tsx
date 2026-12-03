import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { Editor } from '../engine/editor/Editor';
import { mapFromDoc } from '../engine/editor/doc';
import type { DecodedAudio } from '../engine/editor/AudioSource';
import type { KlaviMap } from '../engine/map/types';
import { editorStore } from '../state/editorStore';
import { loadMapAudio, mapStore, openMap, saveMap, saveMapAudio } from '../state/mapLibrary';
import { klaviStore } from '../state/store';
import { COVER_FILE_ACCEPT, isCoverFile, readCoverImage } from './coverImage';
import { Icon, ToolButton } from './editorControls';
import { downloadPackage } from './download';
import { tileFor } from './tiles';
import { EditorPanel } from './EditorPanel';
import { EditorToolbar } from './EditorToolbar';
import { HelpModal } from './HelpModal';
import { TONE_COLORS, TONE_ORDER, ToneModal } from './ToneModal';
import { useEditor } from './useEditor';
import { useKlavi } from './useKlavi';
import { soundInfo } from '../engine/audio/sounds';

interface Props {
  /** The Studio map to edit. */
  mapId: string;
  /** Play the map in the game, with its decoded recording if it has one. */
  onPlay: (map: KlaviMap, audio: DecodedAudio | null, mapId: string) => void;
}

const SAVE_DELAY_MS = 400;

/**
 * The editor for one Studio map: its header (back to Studio, cover, title,
 * undo, help, Tone, Export, Play it), the toolbar, the piano roll and the
 * panel on the right. Tone and help open as dialogs over it.
 * Edits save to the map shortly after they happen, and its audio file with it.
 */
export function EditorScreen({ mapId, onPlay }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<'tone' | 'help' | null>(null);

  // Mount the editor once per map (StrictMode mounts twice in development; each mount cleans up after itself).
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    const created = new Editor(host, editorStore, klaviStore);

    const entry = mapStore.getState().maps.find((m) => m.id === mapId);
    if (entry) created.loadMap(entry.map);
    else created.newDoc();
    const wantedAudio = entry?.map.audio?.fileName;
    if (wantedAudio) {
      void loadMapAudio(mapId).then((file) => {
        if (!disposed && file && file.name === wantedAudio) void created.loadAudio(file.blob, file.name);
      });
    }

    // Save the map shortly after each edit (not when opening it changed nothing), and the audio file when it changes.
    let lastSaved = entry ? JSON.stringify(entry.map) : '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    let savedSource = editorStore.getState().doc?.audio?.sourceId ?? null;
    const flush = () => {
      clearTimeout(timer);
      timer = undefined;
      const doc = editorStore.getState().doc;
      if (doc) {
        const map = mapFromDoc(doc);
        const json = JSON.stringify(map);
        if (json !== lastSaved) {
          lastSaved = json;
          void saveMap(mapId, map);
        }
      }
      if (!disposed) setSaving(false);
    };
    const unsubscribe = editorStore.subscribe((s, prev) => {
      if (!s.doc || s.doc === prev.doc) return;
      setSaving(true);
      clearTimeout(timer);
      timer = setTimeout(flush, SAVE_DELAY_MS);
      const sourceId = s.doc.audio?.sourceId ?? null;
      if (sourceId !== savedSource) {
        const file = sourceId === null ? null : created.audioFile(sourceId);
        if (sourceId === null || file) {
          savedSource = sourceId;
          void saveMapAudio(mapId, file);
        }
      }
    });
    window.addEventListener('pagehide', flush);
    setEditor(created);

    return () => {
      if (timer !== undefined) flush();
      disposed = true;
      unsubscribe();
      window.removeEventListener('pagehide', flush);
      created.destroy();
      setEditor(null);
    };
  }, [mapId]);

  const openFile = (file: File) => {
    if (!editor) return;
    if (isCoverFile(file)) {
      void setCoverFromFile(editor, file);
      return;
    }
    const hasNotes = (editorStore.getState().doc?.notes.length ?? 0) > 0;
    if (Editor.isMapFile(file) && hasNotes && !window.confirm(`Replace this map's notes with ${file.name}?`)) return;
    void editor.openFile(file);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) openFile(file);
  };

  return (
    <div className="editor">
      <EditorHeader
        editor={editor}
        mapId={mapId}
        saving={saving}
        onPlay={() => editor && onPlay(editor.exportMap(), editor.exportAudio(), mapId)}
        onTone={() => {
          void editor?.enableAudio(); // a click: unlock sound so the knobs are heard straight away
          setDialog('tone');
        }}
        onHelp={() => setDialog('help')}
      />
      <EditorToolbar editor={editor} />
      <div className="editor-body">
        <main
          className="editor-main"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={onDrop}
        >
          <div className="editor-canvas" ref={hostRef} />
          <PianoLoading />
          <SoundOff editor={editor} />
          {dragging && <div className="drop-hint">Drop audio (MP3, OGG, WAV), an image for the cover, a .klavi, a .mid or a .klavi.json</div>}
        </main>
        <EditorPanel editor={editor} />
      </div>
      {dialog === 'tone' && editor && <ToneModal editor={editor} onClose={() => setDialog(null)} />}
      {dialog === 'help' && <HelpModal onClose={() => setDialog(null)} />}
    </div>
  );
}

function EditorHeader(props: { editor: Editor | null; mapId: string; saving: boolean; onPlay: () => void; onTone: () => void; onHelp: () => void }) {
  const { editor, mapId, saving, onPlay } = props;
  const title = useEditor((s) => s.doc?.meta.title ?? '');
  const noteCount = useEditor((s) => s.doc?.notes.length ?? 0);
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);

  return (
    <header className="ed-head">
      <button className="ed-back" onClick={() => openMap(null)}>
        <BackIcon />
        Studio
      </button>
      <CoverButton editor={editor} mapId={mapId} />
      <span className="ed-title">{title || 'Untitled'}</span>
      <span className={`ed-saved ${saving ? 'ed-saving' : ''}`}>{saving ? 'Saving…' : 'Saved'}</span>
      <div className="spacer" />
      <ToolButton icon="undo" label="Undo (Ctrl+Z)" onClick={() => editor?.undo()} disabled={!canUndo} />
      <ToolButton icon="redo" label="Redo (Ctrl+Shift+Z)" onClick={() => editor?.redo()} disabled={!canRedo} />
      <ToolButton icon="help" label="How to edit, and keyboard shortcuts" onClick={props.onHelp} />
      <ToneButton onClick={props.onTone} disabled={!editor} />
      <button
        className="btn-soft"
        onClick={() => {
          if (!editor) return;
          const audio = editor.exportAudio();
          void downloadPackage(editor.exportMap(), audio ? { blob: audio.blob, name: audio.fileName } : null);
        }}
        disabled={!editor}
        title="Download the map and its song as one .klavi file"
      >
        Export
      </button>
      <button className="btn-cta" onClick={onPlay} disabled={!editor || noteCount === 0} title={noteCount === 0 ? 'Add some notes first' : 'Play this map in the game'}>
        <Icon name="play" />
        Play it
      </button>
    </header>
  );
}

/**
 * The map's cover in the header: click to pick an image (it becomes the
 * song's thumbnail in Studio and song select), × to remove it. Without one it
 * shows the map's gradient tile. Dropping an image on the editor works too.
 */
function CoverButton({ editor, mapId }: { editor: Editor | null; mapId: string }) {
  const cover = useEditor((s) => s.doc?.meta.cover);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className={`ed-cover ${cover ? 'ed-cover-set' : ''}`}>
      <button
        type="button"
        className="ed-cover-pick"
        style={{ backgroundImage: tileFor(mapId, cover) }}
        onClick={() => inputRef.current?.click()}
        disabled={!editor}
        aria-label={cover ? 'Change cover image' : 'Add cover image'}
        title={cover ? 'Change the cover image' : 'Add a cover image: it shows as the thumbnail in song select and Studio'}
      >
        <ImageIcon />
      </button>
      {cover && (
        <button type="button" className="ed-cover-remove" onClick={() => editor?.setCover(null)} aria-label="Remove cover image" title="Remove the cover image">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="m2 2 6 6M8 2 2 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={COVER_FILE_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // picking the same file again still counts
          if (file && editor) void setCoverFromFile(editor, file);
        }}
      />
    </div>
  );
}

/** Shrink an image file into the map's cover, or say why it can't be one. */
async function setCoverFromFile(editor: Editor, file: File): Promise<void> {
  try {
    editor.setCover(await readCoverImage(file));
  } catch (err) {
    editorStore.setState({ error: `Couldn't use ${file.name} as the cover: ${err instanceof Error ? err.message : String(err)}` });
  }
}

const ImageIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m21 16-5-5-8 8" />
  </svg>
);

/** Opens the tone window; its LEDs show which effects the map uses. */
function ToneButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  const tone = useEditor((s) => s.doc?.tone);
  const active = TONE_ORDER.filter((m) => tone?.[m].on);
  return (
    <button
      type="button"
      className="btn-soft tone-btn"
      onClick={onClick}
      disabled={disabled}
      aria-label={`Tone${active.length ? ` (${active.join(', ')} on)` : ''}`}
      title={`The instrument and the map's effects${active.length ? ` (${active.join(', ')} on)` : ''}`}
    >
      <Icon name="knob" />
      Tone
      <span className="tone-leds" aria-hidden="true">
        {TONE_ORDER.map((m) => (
          <i key={m} className={tone?.[m].on ? 'tone-led-on' : ''} style={{ '--led': TONE_COLORS[m] } as CSSProperties} />
        ))}
      </span>
    </button>
  );
}

/**
 * Browsers start sound only after a click or key press on the page; a MIDI
 * key doesn't count. Until then this says so, with a button that unlocks it.
 */
function SoundOff({ editor }: { editor: Editor | null }) {
  const audioReady = useKlavi((s) => s.audioReady);
  if (audioReady || !editor) return null;
  return (
    <div className="ed-soundoff" role="status">
      <span>Sound starts after a click on the page (a MIDI key doesn't count).</span>
      <button type="button" className="btn-soft" onClick={() => void editor.enableAudio()}>
        Enable sound
      </button>
    </div>
  );
}

/** While a sound loads: the first one, or the map's instrument after opening it or picking another. */
function PianoLoading() {
  const piano = useEditor((s) => s.piano);
  const switching = useKlavi((s) => s.soundLoading);
  const progress = piano.loading ? piano : switching;
  if (!progress) return null;
  const name = switching ? soundInfo(switching.id).name : 'sound';
  return (
    <div className="ed-toast" role="status">
      Loading {name}
      {progress.total ? ` · ${progress.loaded} / ${progress.total}` : '…'}
    </div>
  );
}

const BackIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m15 6-6 6 6 6" />
  </svg>
);
