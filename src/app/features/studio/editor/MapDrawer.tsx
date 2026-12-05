import { Drawer } from '@base-ui/react/drawer';
import { useRef } from 'react';
import type { Editor } from '@/engine/editor/Editor';
import type { MapColors, MapLicense } from '@/engine/map/types';
import { Select } from '@/app/components/Select';
import { Slider } from '@/app/components/Slider';
import { useEditor } from '@/app/hooks/useEditor';
import { gradientFrom, gradientTo, hueOf, hueName, MAP_COLOR_PRESETS, sameColors } from '@/app/lib/colors';
import { COVER_FILE_ACCEPT } from '@/app/lib/coverImage';
import { formatDuration } from '@/app/lib/format';
import { hueFor, tileFor } from '@/app/lib/tiles';
import { setCoverFromFile } from './setCoverFromFile';

const LICENSES: { value: MapLicense; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'public-domain', label: 'Public domain' },
  { value: 'cc-by', label: 'CC BY' },
  { value: 'cc-by-sa', label: 'CC BY-SA' },
  { value: 'unknown', label: 'Unknown' },
];

/**
 * The map's details in a drawer from the left (Base UI Drawer), opened from
 * the cover and title in the editor header: the cover, colours, title,
 * composer and license. Everything saves as you type, like the rest of the map.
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

              <CoverEditor editor={editor} mapId={mapId} cover={meta?.cover} colors={meta?.colors} />
              <ColorsEditor editor={editor} mapId={mapId} colors={meta?.colors} hasCover={!!meta?.cover} />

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
function CoverEditor({ editor, mapId, cover, colors }: { editor: Editor; mapId: string; cover: string | undefined; colors: MapColors | undefined }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <section className="drawer-cover">
      <button
        type="button"
        className={`drawer-cover-img ${cover ? 'drawer-cover-set' : ''}`}
        style={{ backgroundImage: tileFor(mapId, { cover, colors }) }}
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

/**
 * The map's two colours: a preset, or each one's hue on a slider (kept as
 * bright as the automatic ones). The first colours the right hand's falling
 * notes and the second the left's; the tile is a gradient between them when
 * there's no cover. Auto goes back to a hue from the map's id for the tile
 * and cyan and pink for the notes.
 */
function ColorsEditor({ editor, mapId, colors, hasCover }: { editor: Editor; mapId: string; colors: MapColors | undefined; hasCover: boolean }) {
  const auto = hueFor(mapId);
  const from = colors ? colors[0] : gradientFrom(auto);
  const to = colors ? colors[1] : gradientTo((auto + 50) % 360);
  return (
    <section className="drawer-colors" aria-label="Map colours">
      <div className="drawer-colors-head">
        <span className="drawer-colors-title">Colours</span>
        <span className="hint">{hasCover ? 'For each hand’s notes, and the tile without a cover.' : 'For each hand’s notes, and the tile while there’s no cover.'}</span>
      </div>
      <div className="drawer-swatches">
        <button
          type="button"
          className="drawer-swatch drawer-swatch-auto"
          style={{ backgroundImage: tileFor(mapId) }}
          aria-pressed={!colors}
          title="Automatic: cyan and pink notes, and a tile in a hue from the map"
          onClick={() => editor.setColors(null)}
        >
          Auto
        </button>
        {MAP_COLOR_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            className="drawer-swatch"
            style={{ backgroundImage: `linear-gradient(135deg, ${preset.colors[0]}, ${preset.colors[1]})` }}
            aria-pressed={sameColors(colors, preset.colors)}
            aria-label={preset.name}
            title={preset.name}
            onClick={() => editor.setColors(preset.colors)}
          />
        ))}
      </div>
      <Slider
        className="drawer-hue"
        label="Right hand"
        value={hueOf(from)}
        min={0}
        max={359}
        step={1}
        format={hueName}
        onChange={(hue) => editor.setColors([gradientFrom(hue), to], 'colors-from')}
      />
      <Slider
        className="drawer-hue"
        label="Left hand"
        value={hueOf(to)}
        min={0}
        max={359}
        step={1}
        format={hueName}
        onChange={(hue) => editor.setColors([from, gradientTo(hue)], 'colors-to')}
      />
    </section>
  );
}
