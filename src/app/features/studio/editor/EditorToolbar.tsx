import { Popover } from '@base-ui/react/popover';
import { useEffect, useRef, useState } from 'react';
import { bpmOf, MAX_BPM, meterOf, MIN_BPM, pickupMeterOf } from '@/engine/editor/doc';
import type { Editor } from '@/engine/editor/Editor';
import { SNAP_CHOICES, type SnapDivision } from '@/engine/editor/grid';
import { updateEditorPrefs, type HandChoice } from '@/state/editorStore';
import { Choices } from '@/app/components/Choices';
import { Icon } from '@/app/components/icons';
import { NumberField } from '@/app/components/NumberField';
import { Select } from '@/app/components/Select';
import { Slider } from '@/app/components/Slider';
import { Toggle } from '@/app/components/Toggle';
import { ToolButton } from '@/app/components/ToolButton';
import { useEditor } from '@/app/hooks/useEditor';
import { formatTime } from '@/app/lib/format';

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
          title={recording ? 'Stop recording and go back to the start marker (R)' : `Record from the start marker (R)${prefs.countIn ? ', after a bar of clicks' : ''}`}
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
        <MetronomeButton editor={editor} on={prefs.metronome} />
      </div>

      <div className="ed-select">
        <span className="label-k" aria-hidden="true">
          Grid
        </span>
        <Select variant="bare" ariaLabel="Grid" value={prefs.snap} options={SNAP_CHOICES} onChange={(snap: SnapDivision) => updateEditorPrefs({ snap })} />
      </div>

      <div className="ed-select" title="Length of notes you add with a double-click">
        <span className="label-k" aria-hidden="true">
          Length
        </span>
        <Select variant="bare" ariaLabel="Length of new notes" value={prefs.noteLength} options={LENGTHS} onChange={(noteLength: SnapDivision) => updateEditorPrefs({ noteLength })} />
      </div>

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

const asOptions = (values: number[]) => values.map((v) => ({ value: v, label: String(v) }));
const BEATS = asOptions([2, 3, 4, 5, 6, 7, 9, 12]);
const UNITS = asOptions([2, 4, 8, 16]);
const FOUR_FOUR = [4, 4] as const;

/**
 * The metronome button: a click turns the clicks on or off (M); hovering it
 * (or focusing it) opens the tempo, time signature, metronome volume and count-in. The
 * button shows the tempo and meter, since nothing else on screen does. Once
 * you click or type inside the popover it stays open until you click away
 * or press Escape, so moving the pointer off it doesn't lose your edit.
 */
function MetronomeButton({ editor, on }: { editor: Editor | null; on: boolean }) {
  const bpm = useEditor((s) => (s.doc ? bpmOf(s.doc) : 120));
  const [beats, unit] = useEditor((s) => (s.doc ? meterOf(s.doc) : FOUR_FOUR));
  const pickup = useEditor((s) => (s.doc ? pickupMeterOf(s.doc) : null));
  const tempoChanges = useEditor((s) => (s.doc?.tempo.length ?? 1) - 1);
  const taps = useEditor((s) => s.taps);
  const volume = useEditor((s) => s.prefs.metronomeVolume);
  const countIn = useEditor((s) => s.prefs.countIn);
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next, details) => {
        if (details.reason === 'trigger-press') return; // a click is the metronome switch
        if (!next && pinned.current && details.reason === 'trigger-hover') return;
        if (!next) pinned.current = false;
        setOpen(next);
      }}
    >
      <Popover.Trigger
        openOnHover
        delay={180}
        closeDelay={220}
        className={`tool tool-metro ${on ? 'tool-on' : ''}`}
        aria-pressed={on}
        aria-label={`Metronome ${on ? 'on' : 'off'} (M). ${Math.round(bpm)} bpm, ${beats}/${unit}`}
        onClick={() => updateEditorPrefs({ metronome: !on })}
      >
        <Icon name="metronome" />
        <span className="tool-metro-text">
          {Math.round(bpm)}
          <span className="tool-metro-meter">
            {beats}/{unit}
          </span>
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="pop-positioner" side="bottom" align="start" sideOffset={8} collisionPadding={10}>
          <Popover.Popup
            className="pop tempo-pop"
            onPointerDown={() => (pinned.current = true)}
            onFocus={() => (pinned.current = true)}
          >
            <Popover.Title className="label-k">Tempo and metronome</Popover.Title>
            <div className="ed-field">
              <span>Tempo</span>
              <div className="ed-inline">
                <NumberField value={bpm} min={MIN_BPM} max={MAX_BPM} step={1} onCommit={(v) => editor?.setBpm(v)} ariaLabel="Tempo in bpm" disabled={!editor} className="ed-bpm" unit="bpm" />
                <button
                  type="button"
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
                <Select ariaLabel="Beats per bar" className="ed-narrow" value={beats} options={BEATS} onChange={(b: number) => editor?.setMeter(b, unit)} disabled={!editor} />
                <span className="hint">/</span>
                <Select ariaLabel="Beat unit" className="ed-narrow" value={unit} options={UNITS} onChange={(u: number) => editor?.setMeter(beats, u)} disabled={!editor} />
              </div>
            </div>
            {pickup && (
              <p className="hint">
                The song starts with a {pickup[0]}/{pickup[1]} pickup bar. The time signature is the one after it, and changing it keeps the pickup.
              </p>
            )}
            <Slider label="Metronome volume" value={volume} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateEditorPrefs({ metronomeVolume: v })} />
            <Toggle label="Count-in" description="One bar of clicks before recording starts" checked={countIn} onChange={(v) => updateEditorPrefs({ countIn: v })} />
            {tempoChanges > 0 && (
              <p className="hint">
                This song has {tempoChanges} tempo change{tempoChanges === 1 ? '' : 's'} (from its MIDI file). The grid follows them; the field sets the starting tempo.
              </p>
            )}
            <p className="hint">Changing the tempo keeps notes on their beats. The audio stays where it is, so set the tempo before placing notes.</p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
