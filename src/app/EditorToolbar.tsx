import { useEffect, useRef } from 'react';
import type { Editor } from '../engine/editor/Editor';
import { SNAP_CHOICES, type SnapDivision } from '../engine/editor/grid';
import { updateEditorPrefs, type EditorMode, type HandChoice } from '../state/editorStore';
import { Choices } from './controls';
import { formatTime, ToolButton } from './editorControls';
import { useEditor } from './useEditor';

const MODES: { value: EditorMode; label: string }[] = [
  { value: 'record', label: 'Record' },
  { value: 'place', label: 'Place' },
];

const HANDS: { value: HandChoice; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'L', label: 'L' },
  { value: 'R', label: 'R' },
];

const LENGTHS: { value: SnapDivision; label: string }[] = [
  { value: 0, label: '= Grid' },
  ...SNAP_CHOICES.filter((c) => c.value !== 0),
];

export function EditorToolbar({ editor }: { editor: Editor | null }) {
  const prefs = useEditor((s) => s.prefs);
  const transport = useEditor((s) => s.transport);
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
      <div title={prefs.mode === 'record' ? 'Play along and your notes are recorded where you play them' : 'Click notes onto the grid'}>
        <Choices label="Mode" options={MODES} value={prefs.mode} onChange={(mode) => updateEditorPrefs({ mode })} />
      </div>

      <div className="ed-group">
        <ToolButton icon="start" label="Start marker to the beginning (Home)" onClick={() => editor?.toStart()} disabled={!editor} />
        <ToolButton
          icon={playing ? 'stop' : 'play'}
          label={playing ? 'Stop and go back to the start marker (Space). Shift+Space pauses here.' : 'Play from the start marker (Space)'}
          onClick={() => (playing ? editor?.stop() : editor?.togglePlay())}
          disabled={!editor}
          className="tool-play"
        />
        <button
          type="button"
          className={`rec-btn ${recording ? 'rec-on' : ''}`}
          title={recording ? 'Stop recording and go back to the start marker (R)' : 'Record from the start marker (R)'}
          aria-pressed={recording}
          disabled={!editor}
          onClick={() => void editor?.toggleRecord()}
        >
          <i aria-hidden="true" />
          {transport === 'count-in' ? 'Count-in…' : recording ? 'Stop' : 'Rec'}
        </button>
        <div className="ed-position" aria-label="Play cursor position">
          <span ref={barRef} className="ed-bar">
            1.1
          </span>
          <span ref={timeRef} className="ed-time">
            0:00.0
          </span>
        </div>
      </div>

      <div className="ed-group">
        <ToolButton icon="metronome" label={`Metronome ${prefs.metronome ? 'on' : 'off'} (M)`} onClick={() => updateEditorPrefs({ metronome: !prefs.metronome })} pressed={prefs.metronome} />
        {prefs.mode === 'record' && (
          <button
            type="button"
            className={`tool-word ${prefs.countIn ? 'tool-word-on' : ''}`}
            aria-pressed={prefs.countIn}
            title="Play one bar of clicks before recording starts"
            onClick={() => updateEditorPrefs({ countIn: !prefs.countIn })}
          >
            Count-in
          </button>
        )}
      </div>

      <label className="ed-select">
        <span className="label-k">Grid</span>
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
          <span className="label-k">Length</span>
          <select value={prefs.noteLength} onChange={(e) => updateEditorPrefs({ noteLength: Number(e.target.value) as SnapDivision })}>
            {LENGTHS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="ed-select" title="Which hand new notes go to. Auto: from middle C up to the right hand, below it to the left.">
        <span className="label-k">Hand</span>
        <Choices label="Hand for new notes" options={HANDS} value={prefs.hand} onChange={(hand) => updateEditorPrefs({ hand })} />
      </div>

      <div className="spacer" />

      <div className="ed-group">
        <ToolButton icon="zoomOut" label="Zoom out (−)" onClick={() => editor?.zoom(0.8)} disabled={!editor} />
        <ToolButton icon="zoomIn" label="Zoom in (+)" onClick={() => editor?.zoom(1.25)} disabled={!editor} />
      </div>
    </div>
  );
}
