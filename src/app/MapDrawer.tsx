import { Drawer } from '@base-ui/react/drawer';
import { useRef } from 'react';
import type { Editor } from '../engine/editor/Editor';
import type { MapLicense } from '../engine/map/types';
import { editorStore } from '../state/editorStore';
import { formatDuration } from './controls';
import { COVER_FILE_ACCEPT, readCoverImage } from './coverImage';
import { Select } from './Select';
import { tileFor } from './tiles';
import { useEditor } from './useEditor';

const LICENSES: { value: MapLicense; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'public-domain', label: 'Public domain' },
  { value: 'cc-by', label: 'CC BY' },
  { value: 'cc-by-sa', label: 'CC BY-SA' },
  { value: 'unknown', label: 'Unknown' },
];

/**
 * The map's details in a drawer from the left (Base UI Drawer), opened from
 * the cover and title in the editor header: the cover, title, composer and
 * license. Everything saves as you type, like the rest of the map.
 */
export function MapDrawer({ editor, mapId, onClose }: { editor: Editor; mapId: string; onClose: () => void }) {
  const meta = useEditor((s) => s.doc?.meta);
  const noteCount = useEditor((s) => s.doc?.notes.length ?? 0);
  const titleRef = useRef<HTMLInputElement>(null);

  return (
    <Drawer.Root
      open
      swipeDirection="left"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Drawer.Portal>
        <Drawer.Backdrop className="drawer-backdrop" />
        <Drawer.Viewport className="drawer-viewport">
          <Drawer.Popup className="drawer" initialFocus={titleRef}>
            <Drawer.Content className="drawer-content">
              <header className="drawer-head">
                <Drawer.Title className="modal-title">Map details</Drawer.Title>
                <Drawer.Close className="modal-close" aria-label="Close" title="Close (Esc)">
                  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                    <path d="m3 3 8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </Drawer.Close>
              </header>

              <CoverEditor editor={editor} mapId={mapId} cover={meta?.cover} />

              <label className="ed-field">
                <span>Title</span>
                <input ref={titleRef} className="text" value={meta?.title ?? ''} onChange={(e) => editor.setMeta({ title: e.target.value })} />
              </label>
              <label className="ed-field">
                <span>Composer</span>
                <input className="text" value={meta?.composer ?? ''} placeholder="Optional" onChange={(e) => editor.setMeta({ composer: e.target.value || undefined })} />
              </label>
              <div className="ed-field">
                <span>License</span>
                <Select ariaLabel="License" value={meta?.license ?? 'original'} options={LICENSES} onChange={(license: MapLicense) => editor.setMeta({ license })} />
              </div>
              {meta?.source && <p className="hint">Source: {meta.source}</p>}

              <MapStats noteCount={noteCount} />
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

function MapStats({ noteCount }: { noteCount: number }) {
  const lengthMs = useEditor((s) => {
    const doc = s.doc;
    if (!doc || doc.notes.length === 0) return 0;
    const last = doc.notes.reduce((end, n) => Math.max(end, n.tick + n.durationTicks), 0);
    // Rough length at the starting tempo; good enough for a summary line.
    return (last / doc.ppq) * (60000 / (doc.tempo[0]?.bpm ?? 120));
  });
  return (
    <p className="hint drawer-stats">
      {noteCount} note{noteCount === 1 ? '' : 's'}
      {lengthMs > 0 && ` · about ${formatDuration(lengthMs)}`} · saved in this browser as you go
    </p>
  );
}

/** The cover, big: pick or replace an image, or remove it. Dropping an image on the editor works too. */
function CoverEditor({ editor, mapId, cover }: { editor: Editor; mapId: string; cover: string | undefined }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <section className="drawer-cover">
      <button
        type="button"
        className={`drawer-cover-img ${cover ? 'drawer-cover-set' : ''}`}
        style={{ backgroundImage: tileFor(mapId, cover) }}
        onClick={() => inputRef.current?.click()}
        aria-label={cover ? 'Change cover image' : 'Add cover image'}
      >
        <span className="drawer-cover-hint">{cover ? 'Change cover' : 'Add a cover image'}</span>
      </button>
      <div className="drawer-cover-actions">
        <span className="hint">Shown in song select, Studio and behind the notes. You can also drop an image on the editor.</span>
        {cover && (
          <button type="button" className="btn-text" onClick={() => editor.setCover(null)}>
            Remove
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={COVER_FILE_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // picking the same file again still counts
          if (file) void setCoverFromFile(editor, file);
        }}
      />
    </section>
  );
}

/** Shrink an image file into the map's cover, or say why it can't be one. */
export async function setCoverFromFile(editor: Editor, file: File): Promise<void> {
  try {
    editor.setCover(await readCoverImage(file));
  } catch (err) {
    editorStore.setState({ error: `Couldn't use ${file.name} as the cover: ${err instanceof Error ? err.message : String(err)}` });
  }
}
