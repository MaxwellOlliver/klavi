import { useEffect, useRef } from 'react';
import type { Editor } from '../engine/editor/Editor';
import { SNAP_CHOICES, type SnapDivision } from '../engine/editor/grid';
import { updateEditorPrefs, type EditorMode, type HandChoice } from '../state/editorStore';
import { formatTime, ToolButton } from './editorControls';
import { useEditor } from './useEditor';

const MODES: { value: EditorMode; label: string; hint: string }[] = [
  { value: 'record', label: 'Record', hint: 'Play along and your notes are recorded where you play them' },
  { value: 'place', label: 'Place', hint: 'Click notes onto the grid' },
];

const HANDS: { value: HandChoice; label: string; hint: string }[] = [
  { value: 'auto', label: 'Auto', hint: 'New notes from middle C up go to the right hand, below it to the left' },
  { value: 'L', label: 'L', hint: 'New notes go to the left hand' },
  { value: 'R', label: 'R', hint: 'New notes go to the right hand' },
];

const LENGTHS: { value: SnapDivision; label: string }[] = [
  { value: 0, label: '= Grid' },
  ...SNAP_CHOICES.filter((c) => c.value !== 0),
];

export function EditorToolbar({ editor }: { editor: Editor | null }) {
  const prefs = useEditor((s) => s.prefs);
  const transport = useEditor((s) => s.transport);
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);
  const barRef = useRef<HTMLSpanElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);

  // The playhead moves every frame while playing: write it straight into the DOM, no re-render.
  useEffect(() => {
    if (!editor) return;
    editor.onPosition((ms, bar, beat) => {
      if (barRef.current) barRef.current.textContent = `${bar}.${beat}`;
      if (timeRef.current) timeRef.current.textContent = formatTime(ms);
    });
    return () => editor.onPosition(null);
  }, [editor]);

  const playing = transport !== 'stopped';
  const recording = transport === 'recording' || transport === 'count-in';

  return (
    <div className="ed-toolbar" role="toolbar" aria-label="Editor">
      <div className="segmented ed-modes" role="radiogroup" aria-label="Mode">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={prefs.mode === m.value}
            className={`segment ${prefs.mode === m.value ? 'segment-on' : ''} ed-mode-${m.value}`}
            title={m.hint}
            onClick={() => updateEditorPrefs({ mode: m.value })}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="ed-group">
        <ToolButton icon="start" label="Back to the start (Home)" onClick={() => editor?.toStart()} disabled={!editor} />
        <ToolButton
          icon={playing && !recording ? 'pause' : 'play'}
          label={playing ? 'Pause (Space)' : 'Play from the playhead (Space)'}
          onClick={() => (recording ? editor?.pause() : editor?.togglePlay())}
          disabled={!editor}
          className="tool-play"
        />
        <ToolButton
          icon="record"
          label={recording ? 'Stop recording (R)' : 'Record from the playhead (R)'}
          onClick={() => void editor?.toggleRecord()}
          disabled={!editor}
          pressed={recording}
          className="tool-record"
        >
          <span className="tool-text">{transport === 'count-in' ? 'Count-in…' : recording ? 'Stop' : 'Rec'}</span>
        </ToolButton>
        <div className="ed-position" aria-label="Playhead position">
          <span ref={barRef} className="ed-bar">
            1.1
          </span>
          <span ref={timeRef} className="ed-time">
            0:00.0
          </span>
        </div>
      </div>

      <div className="ed-group">
        <ToolButton
          icon="metronome"
          label={`Metronome ${prefs.metronome ? 'on' : 'off'} (M)`}
          onClick={() => updateEditorPrefs({ metronome: !prefs.metronome })}
          pressed={prefs.metronome}
        />
        {prefs.mode === 'record' && (
          <button
            type="button"
            className={`tool tool-text-only ${prefs.countIn ? 'tool-on' : ''}`}
            aria-pressed={prefs.countIn}
            title="Play one bar of clicks before recording starts"
            onClick={() => updateEditorPrefs({ countIn: !prefs.countIn })}
          >
            Count-in
          </button>
        )}
      </div>

      <label className="ed-select">
        <span>Grid</span>
        <select value={prefs.snap} onChange={(e) => updateEditorPrefs({ snap: Number(e.target.value) as SnapDivision })}>
          {SNAP_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      {prefs.mode === 'place' && (
        <label className="ed-select">
          <span>Length</span>
          <select value={prefs.noteLength} onChange={(e) => updateEditorPrefs({ noteLength: Number(e.target.value) as SnapDivision })}>
            {LENGTHS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="ed-hand">
        <span className="ed-label">Hand</span>
        <div className="segmented" role="radiogroup" aria-label="Hand for new notes">
          {HANDS.map((h) => (
            <button
              key={h.value}
              type="button"
              role="radio"
              aria-checked={prefs.hand === h.value}
              className={`segment ${prefs.hand === h.value ? 'segment-on' : ''} segment-${h.value === 'auto' ? 'both' : h.value}`}
              title={h.hint}
              onClick={() => updateEditorPrefs({ hand: h.value })}
            >
              {h.label}
            </button>
          ))}
        </div>
      </div>

      <div className="topbar-spacer" />

      <div className="ed-group">
        <ToolButton icon="undo" label="Undo (Ctrl+Z)" onClick={() => editor?.undo()} disabled={!canUndo} />
        <ToolButton icon="redo" label="Redo (Ctrl+Shift+Z)" onClick={() => editor?.redo()} disabled={!canRedo} />
      </div>
      <div className="ed-group">
        <ToolButton icon="zoomOut" label="Zoom out (−)" onClick={() => editor?.zoom(0.8)} disabled={!editor} />
        <ToolButton icon="zoomIn" label="Zoom in (+)" onClick={() => editor?.zoom(1.25)} disabled={!editor} />
      </div>
    </div>
  );
}
