import { Menu } from '@base-ui/react/menu';
import type { CSSProperties } from 'react';
import type { Editor } from '@/engine/editor/Editor';
import { KEYS_WIDTH, PEDAL_HEIGHT, PEDAL_TOP } from '@/engine/editor/viewport';
import { useEditor } from '@/app/hooks/useEditor';

/**
 * The label of the pedal lane, with a menu to remove a recorded pedal. The
 * canvas draws the presses and the Editor edits them (drag a press or its
 * ends, double-click to add, right-click to delete). Without a recorded
 * pedal, or with no presses, the lane says how notes ring and how to add one.
 */
export function PedalLane({ editor }: { editor: Editor }) {
  const pedal = useEditor((s) => s.doc?.pedal ?? null);
  const recording = useEditor((s) => s.transport === 'recording' || s.transport === 'count-in');
  const style = { '--lane-top': `${PEDAL_TOP}px`, '--lane-h': `${PEDAL_HEIGHT - 1}px`, '--lane-head': `${KEYS_WIDTH}px` } as CSSProperties;

  return (
    <div className="lane" style={style}>
      <div className="lane-head">
        <div className="lane-title">
          <span>Pedal</span>
          {pedal && <PedalMenu editor={editor} presses={pedal.length} />}
        </div>
      </div>
      {!recording && !pedal && (
        <div className="pedal-hint">
          No pedal recorded, so notes ring a little by themselves. Record with your sustain pedal, or double-click here to add presses: then only those sustain.
        </div>
      )}
      {!recording && pedal?.length === 0 && <div className="pedal-hint">No presses, so notes play as written. Double-click here to add one.</div>}
    </div>
  );
}

function PedalMenu({ editor, presses }: { editor: Editor; presses: number }) {
  return (
    <Menu.Root>
      <Menu.Trigger className="lane-menu-btn pedal-menu-btn" aria-label="Sustain pedal" title="Sustain pedal: how to edit it, or remove it">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="3.5" cy="8" r="1.4" />
          <circle cx="8" cy="8" r="1.4" />
          <circle cx="12.5" cy="8" r="1.4" />
        </svg>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="sel-positioner" side="bottom" align="start" sideOffset={6} collisionPadding={10}>
          <Menu.Popup className="sel-popup lane-menu">
            <div className="lane-menu-head">
              <div className="lane-menu-file">Sustain pedal</div>
              <div className="hint">
                {presses === 0 ? 'Never pressed: notes play as written' : `${presses} press${presses === 1 ? '' : 'es'}, played back as recorded`}
              </div>
              <div className="hint pedal-menu-note">
                Drag a press or its ends to adjust it, double-click the lane to add one, right-click to delete. Recording with the pedal replaces it where you
                play.
              </div>
            </div>
            <Menu.Separator className="lane-menu-sep" />
            <Menu.Item className="sel-item lane-menu-item lane-menu-danger" onClick={() => editor.clearPedal()}>
              Remove pedal
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
