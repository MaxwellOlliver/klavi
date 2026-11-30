import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Editor } from '../engine/editor/Editor';
import { mapFromDoc } from '../engine/editor/doc';
import type { KlaviMap } from '../engine/map/types';
import { loadDraftAudio, loadDraftMap, saveDraftAudio, saveDraftMap } from '../state/editorDraft';
import { editorStore } from '../state/editorStore';
import { klaviStore } from '../state/store';
import { EditorSidebar } from './EditorSidebar';
import { EditorToolbar } from './EditorToolbar';
import { useEditor } from './useEditor';

interface Props {
  /** A song to open instead of the saved draft (from "Edit in Create"). */
  initialMap: KlaviMap | null;
  /** Play the map in the game. */
  onPlay: (map: KlaviMap) => void;
}

const DRAFT_SAVE_MS = 400;

export function EditorScreen({ initialMap, onPlay }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const initialRef = useRef(initialMap);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [dragging, setDragging] = useState(false);

  // Mount the editor once (StrictMode mounts twice in development; each mount cleans up after itself).
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    const created = new Editor(host, editorStore, klaviStore);

    const start = initialRef.current ?? loadDraftMap();
    if (start) created.loadMap(start);
    const wantedAudio = start?.audio?.fileName;
    if (wantedAudio) {
      void loadDraftAudio().then((file) => {
        if (!disposed && file && file.name === wantedAudio) void created.loadAudio(file.blob, file.name);
      });
    }

    // Keep the draft: the map shortly after each edit, the audio file when it changes.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let savedSource = editorStore.getState().doc?.audio?.sourceId ?? null;
    const flush = () => {
      clearTimeout(timer);
      timer = undefined;
      const doc = editorStore.getState().doc;
      if (doc) saveDraftMap(mapFromDoc(doc));
    };
    const unsubscribe = editorStore.subscribe((s, prev) => {
      if (!s.doc || s.doc === prev.doc) return;
      clearTimeout(timer);
      timer = setTimeout(flush, DRAFT_SAVE_MS);
      const sourceId = s.doc.audio?.sourceId ?? null;
      if (sourceId !== savedSource) {
        const file = sourceId === null ? null : created.audioFile(sourceId);
        if (sourceId === null || file) {
          savedSource = sourceId;
          void saveDraftAudio(file);
        }
      }
    });
    window.addEventListener('pagehide', flush);
    setEditor(created);

    return () => {
      disposed = true;
      unsubscribe();
      window.removeEventListener('pagehide', flush);
      if (timer !== undefined) flush();
      created.destroy();
      setEditor(null);
    };
  }, []);

  const hasNotes = () => (editorStore.getState().doc?.notes.length ?? 0) > 0;

  const openFile = (file: File) => {
    if (!editor) return;
    if (Editor.isMapFile(file) && hasNotes() && !window.confirm(`Open ${file.name}? It replaces the song you're editing.`)) return;
    void editor.openFile(file);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) openFile(file);
  };

  const save = () => {
    if (!editor) return;
    const map = editor.exportMap();
    const blob = new Blob([JSON.stringify(map, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug(map.meta.title)}.klavi.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="layout">
      <EditorSidebar
        editor={editor}
        onPlay={() => editor && onPlay(editor.exportMap())}
        onSave={save}
        onOpen={openFile}
        onNew={() => {
          if (hasNotes() && !window.confirm('Start a new song? The one you are editing is replaced (save it first to keep it).')) return;
          editor?.newDoc();
        }}
      />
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
        <EditorToolbar editor={editor} />
        <div className="editor-canvas" ref={hostRef} />
        <PianoLoading />
        {dragging && <div className="drop-hint">Drop audio (MP3, OGG, WAV), a .mid or a .klavi.json</div>}
      </main>
    </div>
  );
}

function PianoLoading() {
  const piano = useEditor((s) => s.piano);
  if (!piano.loading) return null;
  return (
    <div className="ed-toast" role="status">
      Loading piano{piano.total ? ` · ${piano.loaded} / ${piano.total}` : '…'}
    </div>
  );
}

function slug(title: string): string {
  return (
    title
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase()
      .slice(0, 60) || 'untitled'
  );
}
