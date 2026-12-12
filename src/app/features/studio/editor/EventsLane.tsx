import { Menu } from '@base-ui/react/menu';
import type { CSSProperties } from 'react';
import type { Editor } from '@/engine/editor/Editor';
import { EVENTS_HEIGHT, EVENTS_TOP, KEYS_WIDTH } from '@/engine/editor/viewport';
import { useEditor } from '@/app/hooks/useEditor';

/**
 * The label of the run events lane, with a menu to add a Spotlight or a
 * Freestyle at the start marker or remove them all. The canvas draws the
 * events and the Editor edits them (drag one or its ends, double-click empty
 * lane to add a Spotlight, double-click one to switch its kind, right-click
 * to delete). Without any, the lane says how to add one.
 */
export function EventsLane({ editor }: { editor: Editor }) {
  const events = useEditor((s) => s.doc?.events?.length ?? 0);
  const recording = useEditor((s) => s.transport === 'recording' || s.transport === 'count-in');
  const style = { '--lane-top': `${EVENTS_TOP}px`, '--lane-h': `${EVENTS_HEIGHT - 1}px`, '--lane-head': `${KEYS_WIDTH}px` } as CSSProperties;

  return (
    <div className="lane" style={style}>
      <div className="lane-head">
        <div className="lane-title events-title">
          <span>Events</span>
          <EventsMenu editor={editor} events={events} />
        </div>
      </div>
      {!recording && events === 0 && (
        <div className="events-hint">
          Double-click here to add a Spotlight (double points), then double-click it to make it a Freestyle (play anything, nothing judged).
        </div>
      )}
    </div>
  );
}

function EventsMenu({ editor, events }: { editor: Editor; events: number }) {
  return (
    <Menu.Root>
      <Menu.Trigger className="lane-menu-btn events-menu-btn" aria-label="Run events" title="Run events: add a Spotlight or a Freestyle">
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
              <div className="lane-menu-file">Run events</div>
              <div className="hint">{events === 0 ? 'None yet: the whole song plays by the usual rules' : `${events} event${events === 1 ? '' : 's'}`}</div>
              <div className="hint events-menu-note">
                A Spotlight doubles the score of its notes. In a Freestyle the player plays whatever they like: its notes fall as ghosts and nothing is
                judged. Drag an event or its ends to adjust it, double-click one to switch its kind, right-click to delete.
              </div>
            </div>
            <Menu.Separator className="lane-menu-sep" />
            <Menu.Item className="sel-item lane-menu-item" onClick={() => editor.addEventAtCursor('spotlight')}>
              Add a Spotlight at the start marker
            </Menu.Item>
            <Menu.Item className="sel-item lane-menu-item" onClick={() => editor.addEventAtCursor('freestyle')}>
              Add a Freestyle at the start marker
            </Menu.Item>
            {events > 0 && (
              <>
                <Menu.Separator className="lane-menu-sep" />
                <Menu.Item className="sel-item lane-menu-item lane-menu-danger" onClick={() => editor.clearEvents()}>
                  Remove all events
                </Menu.Item>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
