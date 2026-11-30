import { useRef } from 'react';
import type { Editor } from '../engine/editor/Editor';
import { bpmOf, clipById, clipDurationMs, MAX_BPM, MAX_RATE, meterOf, MIN_BPM, MIN_RATE } from '../engine/editor/doc';
import type { MapLicense } from '../engine/map/types';
import { editorStore } from '../state/editorStore';
import { formatTime, NumberField } from './editorControls';
import { Panel, Slider, Toggle } from './Sidebar';
import { useEditor } from './useEditor';

interface Props {
  editor: Editor | null;
  onPlay: () => void;
  onSave: () => void;
  onOpen: (file: File) => void;
  onNew: () => void;
}

export function EditorSidebar(props: Props) {
  return (
    <aside className="sidebar">
      <SongPanel {...props} />
      <TempoPanel editor={props.editor} />
      <AudioPanel editor={props.editor} />
      <SelectionPanel editor={props.editor} />
      <HelpPanel />
    </aside>
  );
}

const LICENSES: { value: MapLicense; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'public-domain', label: 'Public domain' },
  { value: 'cc-by', label: 'CC BY' },
  { value: 'cc-by-sa', label: 'CC BY-SA' },
  { value: 'unknown', label: 'Unknown' },
];

function SongPanel({ editor, onPlay, onSave, onOpen, onNew }: Props) {
  const meta = useEditor((s) => s.doc?.meta);
  const noteCount = useEditor((s) => s.doc?.notes.length ?? 0);
  const error = useEditor((s) => s.error);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <Panel title="Song">
      <label className="field">
        <span className="field-label">Title</span>
        <input className="text" value={meta?.title ?? ''} onChange={(e) => editor?.setMeta({ title: e.target.value })} disabled={!editor} />
      </label>
      <label className="field">
        <span className="field-label">Composer</span>
        <input
          className="text"
          value={meta?.composer ?? ''}
          placeholder="Optional"
          onChange={(e) => editor?.setMeta({ composer: e.target.value || undefined })}
          disabled={!editor}
        />
      </label>
      <label className="field">
        <span className="field-label">License</span>
        <select className="text" value={meta?.license ?? 'original'} onChange={(e) => editor?.setMeta({ license: e.target.value as MapLicense })}>
          {LICENSES.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <div className="chips">
        <span className="chip">{noteCount} notes</span>
      </div>
      <div className="row">
        <button className="btn btn-sm btn-primary" onClick={onPlay} disabled={!editor || noteCount === 0} title="Load this map in the game and play it">
          Play it
        </button>
        <button className="btn btn-sm" onClick={onSave} disabled={!editor} title="Download the map as a .klavi.json file">
          Save…
        </button>
        <button className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={!editor}>
          Open…
        </button>
        <button className="btn btn-sm btn-ghost" onClick={onNew} disabled={!editor}>
          New
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,.mid,.midi,audio/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onOpen(file);
          }}
        />
      </div>
      <p className="hint">Open a .mid to start from it, or a saved .klavi.json. Your work is kept in this browser as you go.</p>
      {error && (
        <div className="ed-error" role="alert">
          <span>{error}</span>
          <button className="link" onClick={() => editorStore.setState({ error: null })}>
            Dismiss
          </button>
        </div>
      )}
    </Panel>
  );
}

const BEATS = [2, 3, 4, 5, 6, 7, 9, 12];
const FOUR_FOUR = [4, 4] as const;
const UNITS = [2, 4, 8, 16];

function TempoPanel({ editor }: { editor: Editor | null }) {
  const bpm = useEditor((s) => (s.doc ? bpmOf(s.doc) : 120));
  const [beats, unit] = useEditor((s) => (s.doc ? meterOf(s.doc) : FOUR_FOUR));
  const tempoChanges = useEditor((s) => (s.doc?.tempo.length ?? 1) - 1);
  const taps = useEditor((s) => s.taps);

  return (
    <Panel title="Tempo & grid">
      <div className="ed-row">
        <label className="field ed-grow">
          <span className="field-label">Tempo (bpm)</span>
          <NumberField value={bpm} min={MIN_BPM} max={MAX_BPM} step={1} onCommit={(v) => editor?.setBpm(v)} ariaLabel="Tempo in bpm" disabled={!editor} />
        </label>
        <button
          className="btn btn-sm ed-tap"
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
      <label className="field">
        <span className="field-label">Time signature</span>
        <div className="ed-row">
          <select className="text" value={beats} aria-label="Beats per bar" onChange={(e) => editor?.setMeter(Number(e.target.value), unit)}>
            {BEATS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <span className="muted">/</span>
          <select className="text" value={unit} aria-label="Beat unit" onChange={(e) => editor?.setMeter(beats, Number(e.target.value))}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
      </label>
      {tempoChanges > 0 && (
        <p className="hint">
          This song has {tempoChanges} tempo change{tempoChanges === 1 ? '' : 's'} (from its MIDI file). The grid follows them; the field sets the starting tempo.
        </p>
      )}
      <p className="hint">Changing the tempo keeps notes on their beats. The audio stays where it is, so set the tempo before placing notes.</p>
    </Panel>
  );
}

function AudioPanel({ editor }: { editor: Editor | null }) {
  const track = useEditor((s) => s.doc?.audio ?? null);
  const status = useEditor((s) => s.audio);
  const clip = useEditor((s) => (s.doc ? (clipById(s.doc, s.selectedClipId) ?? null) : null));
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <Panel title="Audio track">
      {status.status === 'loading' && <p className="muted">Reading the audio file…</p>}
      {status.status === 'error' && <p className="ed-error-text">{status.message}</p>}
      {status.status === 'missing' && track && (
        <p className="ed-error-text">“{track.fileName}” isn't loaded in this browser. Load it again to hear it; your clip edits are kept.</p>
      )}
      {track && status.status !== 'missing' && (
        <div className="song">
          <div className="song-title ed-file">{track.fileName}</div>
          <div className="muted">
            {formatTime(track.sourceDurationMs)} · {track.clips.length} clip{track.clips.length === 1 ? '' : 's'}
            {status.stretching && ' · changing speed…'}
          </div>
        </div>
      )}
      <div className="row">
        <button className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={!editor || status.status === 'loading'}>
          {track ? (status.status === 'missing' ? 'Load it again…' : 'Replace audio…') : 'Load audio…'}
        </button>
        {track && (
          <button className="btn btn-sm btn-ghost" onClick={() => editor?.removeAudioTrack()}>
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
          <div className="ed-clip-title">Selected clip</div>
          <div className="ed-grid2">
            <label className="field ed-span2">
              <span className="field-label">Starts at (s)</span>
              <div className="ed-row">
                <button className="btn btn-sm ed-nudge" title="10 ms earlier" onClick={() => editor.setClipStart(clip.id, clip.startMs - 10)}>
                  −
                </button>
                <NumberField value={clip.startMs / 1000} decimals={3} step={0.01} min={0} onCommit={(v) => editor.setClipStart(clip.id, v * 1000)} ariaLabel="Clip start in seconds" />
                <button className="btn btn-sm ed-nudge" title="10 ms later" onClick={() => editor.setClipStart(clip.id, clip.startMs + 10)}>
                  +
                </button>
              </div>
            </label>
            <label className="field">
              <span className="field-label">Speed (%)</span>
              <NumberField
                value={Math.round(clip.rate * 1000) / 10}
                min={MIN_RATE * 100}
                max={MAX_RATE * 100}
                step={1}
                onCommit={(v) => editor.setClipSpeed(clip.id, v / 100)}
                ariaLabel="Clip speed in percent"
              />
            </label>
            <label className="field">
              <span className="field-label">From (s in file)</span>
              <NumberField value={clip.sourceStartMs / 1000} decimals={3} step={0.01} min={0} onCommit={(v) => editor.setClipIn(clip.id, v * 1000)} ariaLabel="Trim start in seconds" />
            </label>
            <label className="field">
              <span className="field-label">To (s in file)</span>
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
          <div className="row">
            <button className="btn btn-sm" onClick={() => editor.splitClipAtPlayhead()} title="Cut the clip at the playhead (B)">
              Split at playhead
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => editor.deleteSelection()} title="Delete the clip (Delete)">
              Delete clip
            </button>
          </div>
        </div>
      )}

      <p className="hint">
        {track
          ? 'Drag a clip to line its beats up with the grid; drag its ends to trim, Alt+drag an end to stretch. Hold Shift to snap to the grid. Split (B) and delete parts to make a shorter version.'
          : 'Add the song you are mapping (MP3, OGG, WAV) to hear it while you record or place notes.'}
      </p>
    </Panel>
  );
}

function SelectionPanel({ editor }: { editor: Editor | null }) {
  const selection = useEditor((s) => s.selection);
  if (selection.count === 0 || !editor) return null;

  return (
    <Panel title="Selection">
      <div className="muted">
        {selection.count} note{selection.count === 1 ? '' : 's'} selected
      </div>
      <div className="field">
        <span className="field-label">Hand</span>
        <div className="segmented ed-two" role="radiogroup" aria-label="Hand of selected notes">
          {(['L', 'R'] as const).map((hand) => (
            <button
              key={hand}
              type="button"
              role="radio"
              aria-checked={selection.hand === hand}
              className={`segment ${selection.hand === hand ? 'segment-on' : ''} segment-${hand}`}
              onClick={() => editor.setSelectionHand(hand)}
            >
              {hand === 'L' ? 'Left' : 'Right'}
            </button>
          ))}
        </div>
        {selection.hand === 'mixed' && <span className="hint">Both hands (or accompaniment) selected.</span>}
      </div>
      <div className="row">
        <button className="btn btn-sm" onClick={() => editor.quantizeSelection()} title="Snap starts and ends to the grid (Q)">
          Quantize
        </button>
        <button className="btn btn-sm" onClick={() => editor.duplicate()} title="Copy the notes to right after themselves (Ctrl+D)">
          Duplicate
        </button>
        <button className="btn btn-sm btn-ghost" onClick={() => editor.deleteSelection()} title="Delete">
          Delete
        </button>
      </div>
    </Panel>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Space', 'Play / pause'],
  ['R', 'Record'],
  ['M', 'Metronome'],
  ['Q', 'Quantize selection'],
  ['B', 'Split clip at playhead'],
  ['← →', 'Move by one grid step'],
  ['↑ ↓', 'Up / down a semitone (Shift: octave)'],
  ['Del', 'Delete'],
  ['Ctrl Z / Y', 'Undo / redo'],
  ['Ctrl C / V / D', 'Copy / paste at playhead / duplicate'],
  ['Ctrl+wheel', 'Zoom in time'],
  ['Alt+wheel', 'Taller / shorter rows'],
  ['Alt+drag', 'Ignore the grid'],
];

function HelpPanel() {
  const mode = useEditor((s) => s.prefs.mode);
  return (
    <Panel title={mode === 'record' ? 'Recording' : 'Placing notes'}>
      {mode === 'record' ? (
        <p className="muted ed-help">
          Put the playhead where you want to start (click the bar numbers) and press <kbd>R</kbd>. After a bar of clicks, play along: notes land where you
          play them. The new notes come in selected, so <kbd>Q</kbd> snaps them to the grid. Record again to add the other hand.
        </p>
      ) : (
        <p className="muted ed-help">
          Click the grid to add a note, drag right to make it longer. Drag notes to move them, drag their right edge to resize, right-click to delete.
          Shift+drag selects a box of notes.
        </p>
      )}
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
    </Panel>
  );
}
