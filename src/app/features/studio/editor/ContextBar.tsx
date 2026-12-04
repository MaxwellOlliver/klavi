import { clipById, clipDurationMs, MAX_RATE, MIN_RATE } from '@/engine/editor/doc';
import type { Editor } from '@/engine/editor/Editor';
import { Choices } from '@/app/components/Choices';
import { NumberField } from '@/app/components/NumberField';
import { useEditor } from '@/app/hooks/useEditor';
import { formatTime } from '@/app/lib/format';

const HANDS = [
  { value: 'L', label: 'Left' },
  { value: 'R', label: 'Right' },
] as const;

/**
 * A bar floating over the bottom of the piano roll with what you can do to
 * the current selection: notes (hand, quantize, duplicate, delete) or an
 * audio clip (start, speed, trim, split, delete). Hidden with nothing selected.
 */
export function ContextBar({ editor }: { editor: Editor }) {
  const hasClip = useEditor((s) => s.doc !== null && clipById(s.doc, s.selectedClipId) !== undefined);
  const noteCount = useEditor((s) => s.selection.count);
  if (hasClip) return <ClipBar editor={editor} />;
  if (noteCount > 0) return <NotesBar editor={editor} />;
  return null;
}

function NotesBar({ editor }: { editor: Editor }) {
  const selection = useEditor((s) => s.selection);
  return (
    <div className="ctx-bar" role="toolbar" aria-label="Selected notes">
      <span className="ctx-what">
        {selection.count} note{selection.count === 1 ? '' : 's'}
      </span>
      <div className="ctx-group" title="Hand of the selected notes ([ and ])">
        <span className="label-k">Hand</span>
        <Choices
          label="Hand of selected notes"
          options={HANDS}
          value={selection.hand === 'L' || selection.hand === 'R' ? selection.hand : ('' as 'L')}
          onChange={(hand) => editor.setSelectionHand(hand)}
        />
        {selection.hand === 'mixed' && <span className="hint">mixed</span>}
      </div>
      <div className="ctx-actions">
        <button type="button" className="btn-soft" onClick={() => editor.quantizeSelection()} title="Snap starts and ends to the grid (Q)">
          Quantize
        </button>
        <button type="button" className="btn-soft" onClick={() => editor.duplicate()} title="Copy the notes to right after themselves (Ctrl+D)">
          Duplicate
        </button>
        <button type="button" className="btn-text ctx-delete" onClick={() => editor.deleteSelection()} title="Delete the notes (Del)">
          Delete
        </button>
      </div>
    </div>
  );
}

function ClipBar({ editor }: { editor: Editor }) {
  const clip = useEditor((s) => (s.doc ? (clipById(s.doc, s.selectedClipId) ?? null) : null));
  const sourceDurationMs = useEditor((s) => s.doc?.audio?.sourceDurationMs ?? 0);
  const stretching = useEditor((s) => s.audio.stretching);
  if (!clip) return null;
  return (
    <div className="ctx-bar" role="toolbar" aria-label="Selected clip">
      <span className="ctx-what">Clip</span>
      <div className="ctx-group">
        <span className="label-k">Start</span>
        <NumberField
          value={clip.startMs / 1000}
          decimals={3}
          step={0.01}
          min={0}
          onCommit={(v) => editor.setClipStart(clip.id, v * 1000)}
          ariaLabel="Clip start in seconds"
          buttons={{ less: '10 ms earlier', more: '10 ms later' }}
          unit="s"
          className="ctx-num-wide"
        />
      </div>
      <div className="ctx-group">
        <span className="label-k">Speed</span>
        <NumberField
          value={Math.round(clip.rate * 1000) / 10}
          min={MIN_RATE * 100}
          max={MAX_RATE * 100}
          step={1}
          onCommit={(v) => editor.setClipSpeed(clip.id, v / 100)}
          ariaLabel="Clip speed in percent"
          unit="%"
          className="ctx-num"
        />
      </div>
      <div className="ctx-group" title="The part of the audio file this clip plays">
        <span className="label-k">Trim</span>
        <NumberField value={clip.sourceStartMs / 1000} decimals={3} step={0.01} min={0} onCommit={(v) => editor.setClipIn(clip.id, v * 1000)} ariaLabel="Trim start in seconds" className="ctx-num" />
        <span className="hint">–</span>
        <NumberField
          value={clip.sourceEndMs / 1000}
          decimals={3}
          step={0.01}
          max={sourceDurationMs / 1000}
          onCommit={(v) => editor.setClipOut(clip.id, v * 1000)}
          ariaLabel="Trim end in seconds"
          unit="s"
          className="ctx-num"
        />
      </div>
      <span className="hint ctx-info">
        Plays {formatTime(clipDurationMs(clip))}
        {clip.rate !== 1 ? (stretching ? ', changing speed…' : ', pitch kept') : ''}
      </span>
      <div className="ctx-actions">
        <button type="button" className="btn-soft" onClick={() => editor.splitClipAtPlayhead()} title="Cut the clip at the start marker, or at the play cursor while playing (B)">
          Split
        </button>
        <button type="button" className="btn-text ctx-delete" onClick={() => editor.deleteSelection()} title="Delete the clip (Del)">
          Delete
        </button>
      </div>
    </div>
  );
}
