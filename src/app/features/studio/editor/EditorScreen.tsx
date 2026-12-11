import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { soundInfo } from '@/engine/audio/sounds';
import type { DecodedAudio } from '@/engine/editor/AudioSource';
import { mapFromDoc } from '@/engine/editor/doc';
import { Editor } from '@/engine/editor/Editor';
import type { KlaviMap } from '@/engine/map/types';
import { editorStore } from '@/state/editorStore';
import { loadMapAudio, mapStore, saveMap, saveMapAudio } from '@/state/mapLibrary';
import { klaviStore } from '@/state/store';
import { Icon } from '@/app/components/icons';
import { ToolButton } from '@/app/components/ToolButton';
import { useEditor } from '@/app/hooks/useEditor';
import { useKlavi } from '@/app/hooks/useKlavi';
import { isCoverFile } from '@/app/lib/coverImage';
import { downloadPackage } from '@/app/lib/download';
import { navigate } from '@/app/lib/routes';
import { tileFor } from '@/app/lib/tiles';
import { AudioLane } from './AudioLane';
import { ContextBar } from './ContextBar';
import { EditorToolbar } from './EditorToolbar';
import { HelpModal } from './HelpModal';
import { MapDrawer } from './MapDrawer';
import { EventsLane } from './EventsLane';
import { PedalLane } from './PedalLane';
import { setCoverFromFile } from './setCoverFromFile';
import { TONE_COLORS, TONE_ORDER } from './toneColors';
import { ToneModal } from './ToneModal';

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
  const [dialog, setDialog] = useState<'tone' | 'help' | 'map' | null>(null);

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
        onMap={() => setDialog('map')}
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
          {editor && <AudioLane editor={editor} />}
          {editor && <PedalLane editor={editor} />}
          {editor && <EventsLane editor={editor} />}
          {editor && <ContextBar editor={editor} />}
          <EditorAlert />
          <PianoLoading />
          <SoundOff editor={editor} />
          {dragging && <div className="drop-hint">Drop audio (MP3, OGG, WAV), an image for the cover, a .klavi, a .mid or a .klavi.json</div>}
        </main>
      </div>
      {dialog === 'tone' && editor && <ToneModal editor={editor} onClose={() => setDialog(null)} />}
      {dialog === 'help' && <HelpModal onClose={() => setDialog(null)} />}
      {dialog === 'map' && editor && <MapDrawer editor={editor} mapId={mapId} onClose={() => setDialog(null)} />}
    </div>
  );
}

function EditorHeader(props: {
  editor: Editor | null;
  mapId: string;
  saving: boolean;
  onPlay: () => void;
  onTone: () => void;
  onHelp: () => void;
  onMap: () => void;
}) {
  const { editor, mapId, saving, onPlay } = props;
  const noteCount = useEditor((s) => s.doc?.notes.length ?? 0);
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);

  return (
    <header className="ed-head">
      <button className="ed-back" onClick={() => navigate({ name: 'studio' })}>
        <BackIcon />
        Studio
      </button>
      <MapButton mapId={mapId} onClick={props.onMap} disabled={!editor} />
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
 * The map's cover and title in the header, as one button: it opens the map's
 * details (title, composer, license, cover). The pencil says it's editable.
 */
function MapButton({ mapId, onClick, disabled }: { mapId: string; onClick: () => void; disabled: boolean }) {
  const title = useEditor((s) => s.doc?.meta.title ?? '');
  const cover = useEditor((s) => s.doc?.meta.cover);
  const colors = useEditor((s) => s.doc?.meta.colors);
  return (
    <button type="button" className="ed-map" onClick={onClick} disabled={disabled} title="Map details: title, composer, license, difficulty, cover and colours">
      <span className="ed-map-cover" style={{ backgroundImage: tileFor(mapId, { cover, colors }) }} aria-hidden="true" />
      <span className="ed-title">{title || 'Untitled'}</span>
      <span className="ed-map-edit" aria-hidden="true">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10.8 2.7a1.6 1.6 0 0 1 2.3 2.3l-7.6 7.6-3 .7.7-3z" />
          <path d="m9.6 3.9 2.5 2.5" />
        </svg>
      </span>
    </button>
  );
}

/**
 * The last thing that went wrong (opening a file, loading the piano or the
 * audio), shown over the piano roll until dismissed.
 */
function EditorAlert() {
  const error = useEditor((s) => s.error);
  const audioError = useEditor((s) => (s.audio.status === 'error' ? s.audio.message : null));
  const [dismissed, setDismissed] = useState<string | null>(null);
  const message = error ?? (audioError !== dismissed ? audioError : null);
  if (!message) return null;
  return (
    <div className="ed-alert" role="alert">
      <span>{message}</span>
      <button
        type="button"
        className="link"
        onClick={() => {
          if (error) editorStore.setState({ error: null });
          else setDismissed(audioError);
        }}
      >
        Dismiss
      </button>
    </div>
  );
}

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
