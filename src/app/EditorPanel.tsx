import { useEffect, useRef, type ReactNode } from 'react';
import type { Editor } from '../engine/editor/Editor';
import { bpmOf, clipById, clipDurationMs, MAX_BPM, MAX_RATE, meterOf, MIN_BPM, MIN_RATE } from '../engine/editor/doc';
import type { MapLicense } from '../engine/map/types';
import { editorStore, updateEditorPrefs } from '../state/editorStore';
import { Choices, Slider, Toggle } from './controls';
import { formatTime, NumberField } from './editorControls';
import { SoundSelect } from './SoundSelect';
import { useEditor } from './useEditor';
import { useKlavi } from './useKlavi';

/** The editor's panel on the right: the map's details, tempo, sound, audio track, selection and help. */
export function EditorPanel({ editor }: { editor: Editor | null }) {
  const panelRef = useRef<HTMLElement>(null);
  const hasSelection = useEditor((s) => s.selection.count > 0);

  // Selecting notes brings their section (hand, quantize…) into view at the top.
  useEffect(() => {
    if (hasSelection) panelRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [hasSelection]);

  return (
    <aside className="ed-panel" ref={panelRef}>
      <SelectionSection editor={editor} />
      <MapSection editor={editor} />
      <TempoSection editor={editor} />
      <SoundSection editor={editor} />
      <AudioSection editor={editor} />
      <HelpSection />
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ed-section">
      <h3 className="label-k">{title}</h3>
      {children}
    </section>
  );
}

const LICENSES: { value: MapLicense; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'public-domain', label: 'Public domain' },
  { value: 'cc-by', label: 'CC BY' },
  { value: 'cc-by-sa', label: 'CC BY-SA' },
  { value: 'unknown', label: 'Unknown' },
];

function MapSection({ editor }: { editor: Editor | null }) {
  const meta = useEditor((s) => s.doc?.meta);
  const noteCount = useEditor((s) => s.doc?.notes.length ?? 0);
  const error = useEditor((s) => s.error);

  return (
    <Section title="Map">
      <label className="ed-field">
        <span>Title</span>
        <input className="text" value={meta?.title ?? ''} onChange={(e) => editor?.setMeta({ title: e.target.value })} disabled={!editor} />
      </label>
      <label className="ed-field">
        <span>Composer</span>
        <input className="text" value={meta?.composer ?? ''} placeholder="Optional" onChange={(e) => editor?.setMeta({ composer: e.target.value || undefined })} disabled={!editor} />
      </label>
      <label className="ed-field">
        <span>License</span>
        <select className="text" value={meta?.license ?? 'original'} onChange={(e) => editor?.setMeta({ license: e.target.value as MapLicense })}>
          {LICENSES.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        {noteCount} note{noteCount === 1 ? '' : 's'} · saved in this browser as you go
      </p>
      {error && (
        <div className="ed-error" role="alert">
          <span>{error}</span>
          <button className="link" onClick={() => editorStore.setState({ error: null })}>
            Dismiss
          </button>
        </div>
      )}
    </Section>
  );
}

const BEATS = [2, 3, 4, 5, 6, 7, 9, 12];
const FOUR_FOUR = [4, 4] as const;
const UNITS = [2, 4, 8, 16];

function TempoSection({ editor }: { editor: Editor | null }) {
  const bpm = useEditor((s) => (s.doc ? bpmOf(s.doc) : 120));
  const [beats, unit] = useEditor((s) => (s.doc ? meterOf(s.doc) : FOUR_FOUR));
  const tempoChanges = useEditor((s) => (s.doc?.tempo.length ?? 1) - 1);
  const taps = useEditor((s) => s.taps);

  return (
    <Section title="Tempo and grid">
      <div className="ed-field">
        <span>Tempo</span>
        <div className="ed-inline">
          <NumberField value={bpm} min={MIN_BPM} max={MAX_BPM} step={1} onCommit={(v) => editor?.setBpm(v)} ariaLabel="Tempo in bpm" disabled={!editor} className="ed-bpm" />
          <span className="hint">bpm</span>
          <button
            className="btn-text ed-tap"
            disabled={!editor}
            title="Tap along to the beat: from the third tap the tempo follows your taps"
            onPointerDown={(e) => {
              e.preventDefault(); // tapping shouldn't move focus
              editor?.tap(e.timeStamp);
            }}
          >
            Tap{taps > 0 ? ` · ${taps}` : ''}
          </button>
        </div>
      </div>
      <div className="ed-field">
        <span>Time signature</span>
        <div className="ed-inline">
          <select className="text ed-narrow" value={beats} aria-label="Beats per bar" onChange={(e) => editor?.setMeter(Number(e.target.value), unit)}>
            {BEATS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <span className="hint">/</span>
          <select className="text ed-narrow" value={unit} aria-label="Beat unit" onChange={(e) => editor?.setMeter(beats, Number(e.target.value))}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
      </div>
      {tempoChanges > 0 && (
        <p className="hint">
          This song has {tempoChanges} tempo change{tempoChanges === 1 ? '' : 's'} (from its MIDI file). The grid follows them; the field sets the starting tempo.
        </p>
      )}
      <p className="hint">Changing the tempo keeps notes on their beats. The audio stays where it is, so set the tempo before placing notes.</p>
    </Section>
  );
}

function SoundSection({ editor }: { editor: Editor | null }) {
  const hearNotes = useEditor((s) => s.prefs.hearNotes);
  const metronomeVolume = useEditor((s) => s.prefs.metronomeVolume);
  const audioReady = useKlavi((s) => s.audioReady);
  return (
    <Section title="Sound">
      {!audioReady && (
        <div className="ed-callout">
          <button className="btn-soft" onClick={() => void editor?.enableAudio()} disabled={!editor}>
            Enable sound
          </button>
          <span className="hint">Browsers start sound only after a click; playing a MIDI key doesn't count.</span>
        </div>
      )}
      <SoundSelect />
      <Toggle label="Hear the notes" description="Play the map's notes during playback" checked={hearNotes} onChange={(v) => updateEditorPrefs({ hearNotes: v })} />
      <Slider label="Metronome volume" value={metronomeVolume} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateEditorPrefs({ metronomeVolume: v })} />
    </Section>
  );
}

function AudioSection({ editor }: { editor: Editor | null }) {
  const track = useEditor((s) => s.doc?.audio ?? null);
  const status = useEditor((s) => s.audio);
  const clip = useEditor((s) => (s.doc ? (clipById(s.doc, s.selectedClipId) ?? null) : null));
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <Section title="Audio track">
      {status.status === 'loading' && <p className="muted">Reading the audio file…</p>}
      {status.status === 'error' && <p className="ed-error-text">{status.message}</p>}
      {status.status === 'missing' && track && <p className="ed-error-text">“{track.fileName}” isn't loaded in this browser. Load it again to hear it; your clip edits are kept.</p>}
      {track && status.status !== 'missing' && (
        <div>
          <div className="song-title ed-file">{track.fileName}</div>
          <div className="hint">
            {formatTime(track.sourceDurationMs)} · {track.clips.length} clip{track.clips.length === 1 ? '' : 's'}
            {status.stretching && ' · changing speed…'}
          </div>
        </div>
      )}
      <div className="ed-actions">
        <button className="btn-soft" onClick={() => fileRef.current?.click()} disabled={!editor || status.status === 'loading'}>
          {track ? (status.status === 'missing' ? 'Load it again…' : 'Replace audio…') : 'Load audio…'}
        </button>
        {track && (
          <button className="btn-text" onClick={() => editor?.removeAudioTrack()}>
            Remove
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.mp3,.ogg,.wav,.m4a,.flac"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file && editor) void editor.loadAudio(file, file.name);
          }}
        />
      </div>

      {track && (
        <>
          <Slider label="Volume" value={track.gain} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(gain) => editor?.setAudioMix({ gain })} />
          <Toggle label="Mute" checked={track.muted} onChange={(muted) => editor?.setAudioMix({ muted })} />
        </>
      )}

      {track && clip && editor && (
        <div className="ed-clip">
          <div className="label-k">Selected clip</div>
          <div className="ed-grid2">
            <label className="ed-field ed-span2">
              <span>Starts at (s)</span>
              <div className="ed-inline">
                <button className="btn-soft ed-nudge" title="10 ms earlier" onClick={() => editor.setClipStart(clip.id, clip.startMs - 10)}>
                  −
                </button>
                <NumberField value={clip.startMs / 1000} decimals={3} step={0.01} min={0} onCommit={(v) => editor.setClipStart(clip.id, v * 1000)} ariaLabel="Clip start in seconds" />
                <button className="btn-soft ed-nudge" title="10 ms later" onClick={() => editor.setClipStart(clip.id, clip.startMs + 10)}>
                  +
                </button>
              </div>
            </label>
            <label className="ed-field">
              <span>Speed (%)</span>
              <NumberField value={Math.round(clip.rate * 1000) / 10} min={MIN_RATE * 100} max={MAX_RATE * 100} step={1} onCommit={(v) => editor.setClipSpeed(clip.id, v / 100)} ariaLabel="Clip speed in percent" />
            </label>
            <label className="ed-field">
              <span>From (s in file)</span>
              <NumberField value={clip.sourceStartMs / 1000} decimals={3} step={0.01} min={0} onCommit={(v) => editor.setClipIn(clip.id, v * 1000)} ariaLabel="Trim start in seconds" />
            </label>
            <label className="ed-field">
              <span>To (s in file)</span>
              <NumberField
                value={clip.sourceEndMs / 1000}
                decimals={3}
                step={0.01}
                max={track.sourceDurationMs / 1000}
                onCommit={(v) => editor.setClipOut(clip.id, v * 1000)}
                ariaLabel="Trim end in seconds"
              />
            </label>
          </div>
          <p className="hint">
            Plays {formatTime(clipDurationMs(clip))} on the timeline{clip.rate !== 1 ? ', pitch kept' : ''}.
          </p>
          <div className="ed-actions">
            <button className="btn-soft" onClick={() => editor.splitClipAtPlayhead()} title="Cut the clip at the start marker, or at the play cursor while playing (B)">
              Split at cursor
            </button>
            <button className="btn-text" onClick={() => editor.deleteSelection()} title="Delete the clip (Delete)">
              Delete clip
            </button>
          </div>
        </div>
      )}

      <p className="hint">
        {track
          ? 'Drag a clip to line its beats up with the grid; drag its ends to trim, Alt+drag an end to stretch. Hold Shift to snap to the grid. Split (B) and delete parts to make a shorter version.'
          : 'Add the song you are mapping (MP3, OGG, WAV) to hear it while you record or place notes. You can also drop the file on the timeline.'}
      </p>
    </Section>
  );
}

const SELECTION_HANDS = [
  { value: 'L', label: 'Left' },
  { value: 'R', label: 'Right' },
] as const;

function SelectionSection({ editor }: { editor: Editor | null }) {
  const selection = useEditor((s) => s.selection);
  if (selection.count === 0 || !editor) return null;

  return (
    <Section title="Selection">
      <p className="muted">
        {selection.count} note{selection.count === 1 ? '' : 's'} selected
      </p>
      <div className="ed-field">
        <span>Hand</span>
        <Choices label="Hand of selected notes" options={SELECTION_HANDS} value={selection.hand === 'L' || selection.hand === 'R' ? selection.hand : ('' as 'L')} onChange={(hand) => editor.setSelectionHand(hand)} />
      </div>
      <span className="hint">
        {selection.hand === 'mixed' ? 'Both hands (or accompaniment) selected. ' : ''}
        Keys: <kbd>[</kbd> left hand, <kbd>]</kbd> right hand.
      </span>
      <div className="ed-actions">
        <button className="btn-soft" onClick={() => editor.quantizeSelection()} title="Snap starts and ends to the grid (Q)">
          Quantize
        </button>
        <button className="btn-soft" onClick={() => editor.duplicate()} title="Copy the notes to right after themselves (Ctrl+D)">
          Duplicate
        </button>
        <button className="btn-text" onClick={() => editor.deleteSelection()} title="Delete">
          Delete
        </button>
      </div>
    </Section>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Space', 'Play from the start marker / stop (back to it)'],
  ['Shift+Space', 'Pause here (the start marker moves)'],
  ['R', 'Record'],
  ['M', 'Metronome'],
  ['Q', 'Quantize selection'],
  ['B', 'Split clip at the cursor'],
  ['[ ]', 'Selected notes to the left / right hand'],
  ['← →', 'Move notes (or the start marker) one grid step'],
  ['↑ ↓', 'Up / down a semitone (Shift: octave)'],
  ['Del', 'Delete'],
  ['Ctrl Z / Y', 'Undo / redo'],
  ['Ctrl C / V / D', 'Copy / paste at the cursor / duplicate'],
  ['Ctrl+wheel', 'Zoom in time'],
  ['Alt+wheel', 'Taller / shorter rows'],
  ['Alt+drag', 'Ignore the grid (notes can be shorter than a grid step)'],
];

function HelpSection() {
  return (
    <Section title="How to edit">
      <p className="muted ed-help">
        Double-click the grid to add a note in that lane. Drag a note to move it (up or down changes its lane), drag its right edge to resize it, right-click to
        delete it. Drag on empty grid to select a box of notes; <kbd>[</kbd> and <kbd>]</kbd> put them in the left or right hand.
      </p>
      <p className="muted ed-help">
        To record, click the bar numbers to set the start marker (the violet flag) and press <kbd>R</kbd>. After a bar of clicks, play along: notes land where
        you play them. Stop (<kbd>R</kbd> or <kbd>Space</kbd>) and the cursor jumps back to the start marker, ready for another take. The new notes come in
        selected, so <kbd>Q</kbd> snaps them to the grid.
      </p>
      <details className="ed-shortcuts">
        <summary>Keyboard shortcuts</summary>
        <dl>
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys}>
              <dt>{keys}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <p className="hint">The computer keyboard also plays piano (A–', Z/X octave), so you can record without a MIDI keyboard.</p>
      </details>
    </Section>
  );
}
