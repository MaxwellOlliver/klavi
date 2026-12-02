import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Editor } from '../engine/editor/Editor';
import { mapFromDoc } from '../engine/editor/doc';
import type { DecodedAudio } from '../engine/editor/AudioSource';
import type { KlaviMap } from '../engine/map/types';
import { editorStore } from '../state/editorStore';
import { loadMapAudio, mapStore, openMap, saveMap, saveMapAudio } from '../state/mapLibrary';
import { klaviStore } from '../state/store';
import { Icon, ToolButton } from './editorControls';
import { downloadPackage } from './download';
import { EditorPanel } from './EditorPanel';
import { EditorToolbar } from './EditorToolbar';
import { useEditor } from './useEditor';

interface Props {
  /** The Studio map to edit. */
  mapId: string;
  /** Play the map in the game, with its decoded recording if it has one. */
  onPlay: (map: KlaviMap, audio: DecodedAudio | null) => void;
}

const SAVE_DELAY_MS = 400;

/**
 * The editor for one Studio map: its header (back to Studio, title, undo,
 * Export, Play it), the toolbar, the piano roll and the panel on the right.
 * Edits save to the map shortly after they happen, and its audio file with it.
 */
export function EditorScreen({ mapId, onPlay }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);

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
      <EditorHeader editor={editor} saving={saving} onPlay={() => editor && onPlay(editor.exportMap(), editor.exportAudio())} />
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
          {dragging && <div className="drop-hint">Drop audio (MP3, OGG, WAV), a .klavi, a .mid or a .klavi.json</div>}
        </main>
        <EditorPanel editor={editor} />
      </div>
    </div>
  );
}

function EditorHeader({ editor, saving, onPlay }: { editor: Editor | null; saving: boolean; onPlay: () => void }) {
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
      <span className="ed-title">{title || 'Untitled'}</span>
      <span className={`ed-saved ${saving ? 'ed-saving' : ''}`}>{saving ? 'Saving…' : 'Saved'}</span>
      <div className="spacer" />
      <ToolButton icon="undo" label="Undo (Ctrl+Z)" onClick={() => editor?.undo()} disabled={!canUndo} />
      <ToolButton icon="redo" label="Redo (Ctrl+Shift+Z)" onClick={() => editor?.redo()} disabled={!canRedo} />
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

function PianoLoading() {
  const piano = useEditor((s) => s.piano);
  if (!piano.loading) return null;
  return (
    <div className="ed-toast" role="status">
      Loading sound{piano.total ? ` · ${piano.loaded} / ${piano.total}` : '…'}
    </div>
  );
}

const BackIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m15 6-6 6 6 6" />
  </svg>
);
