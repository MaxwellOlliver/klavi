import { Modal } from './Modal';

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

/** How to edit and record, and the keyboard shortcuts (the editor header's ? button). */
export function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How to edit" className="help" onClose={onClose}>
      <div className="help-body">
        <p className="muted ed-help">
          Double-click the grid to add a note in that lane. Drag a note to move it (up or down changes its lane), drag its right edge to resize it,
          right-click to delete it. Drag on empty grid to select a box of notes; <kbd>[</kbd> and <kbd>]</kbd> put them in the left or right hand.
        </p>
        <p className="muted ed-help">
          To record, click the bar numbers to set the start marker (the violet flag) and press <kbd>R</kbd>. After a bar of clicks, play along: notes land
          where you play them. Stop (<kbd>R</kbd> or <kbd>Space</kbd>) and the cursor jumps back to the start marker, ready for another take. The new notes come
          in selected, so <kbd>Q</kbd> snaps them to the grid.
        </p>
        <p className="muted ed-help">
          <strong>Tone</strong> (in the header) sets the instrument and the effects the notes play through. Both are saved in the map, so the song sounds
          the same in song select and in the game.
        </p>
        <h3 className="label-k">Keyboard shortcuts</h3>
        <dl className="help-keys">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys}>
              <dt>{keys}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <p className="hint">The computer keyboard also plays piano (A–', Z/X octave), so you can record without a MIDI keyboard.</p>
      </div>
    </Modal>
  );
}
