import { Modal } from '@/app/components/Modal';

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
          <strong>Pedal:</strong> play your MIDI keyboard&apos;s sustain pedal while recording and it&apos;s kept too, in the lane under the audio. The song
          then sounds the way you pedalled it in Studio, song select and the game; a take that uses the pedal replaces the pedal where it plays. Drag a
          press to move it, or drag its ends to change when the pedal goes down and comes up (Alt ignores the grid); double-click the lane to add a press
          and right-click one to delete it. Without a recorded pedal, notes ring a little by themselves; the &middot;&middot;&middot; next to the
          lane&apos;s label goes back to that. It never affects scoring.
        </p>
        <p className="muted ed-help">
          <strong>Events:</strong> the lane under the pedal holds the song&apos;s run events. A <strong>Spotlight</strong> doubles the score of the notes
          inside it, for a solo or a big moment. In a <strong>Freestyle</strong> the player plays whatever they like: its notes fall as faint ghosts for
          anyone who wants to play them as written, and nothing in it is judged. Double-click the lane to add a Spotlight two bars long, double-click an
          event to switch it to a Freestyle and back, drag it or its ends to move or resize it, and right-click to delete it. Changing events resets the
          song&apos;s personal bests, since they change how it&apos;s scored.
        </p>
        <p className="muted ed-help">
          <strong>Audio:</strong> drop the song on the timeline, or use Load audio in the audio lane. Drag a clip to line its beats up with the grid; drag its
          ends to trim, Alt+drag an end to stretch, and hold Shift to snap to the grid. Split (<kbd>B</kbd>) and delete parts to make a shorter version.
          Click a clip to set its start, speed and trim exactly in the bar at the bottom. The knob and speaker next to the lane&apos;s label set its volume
          and mute it.
        </p>
        <p className="muted ed-help">
          <strong>Tempo:</strong> hover the metronome button to set the tempo (or tap it), the time signature and the count-in before recording. Changing the tempo keeps notes on their
          beats but leaves the audio where it is, so set it before placing notes. The cover and title in the header open the map&apos;s details.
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
