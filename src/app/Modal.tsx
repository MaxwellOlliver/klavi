import { Dialog } from '@base-ui/react/dialog';
import { useRef, type ReactNode } from 'react';

/**
 * A dialog over the screen (Base UI Dialog): Escape, the × or a click on the
 * backdrop closes it, focus stays inside while it's open and goes back to
 * whatever opened it. Popups inside it (a select's list) close first on
 * Escape. Other keys still reach the editor, so Space plays and the computer
 * keyboard plays piano while it's open.
 *
 * Render it only while open; closing calls onClose.
 */
export function Modal(props: { title: string; onClose: () => void; className?: string; header?: ReactNode; children: ReactNode }) {
  const popupRef = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="modal-backdrop" />
        <Dialog.Viewport className="modal-viewport">
          {/* The dialog itself takes focus, not its first control: Space should play, not open the preset list. */}
          <Dialog.Popup ref={popupRef} className={`modal ${props.className ?? ''}`} initialFocus={popupRef}>
            <header className="modal-head">
              <Dialog.Title className="modal-title">{props.title}</Dialog.Title>
              {props.header}
              <Dialog.Close className="modal-close" aria-label="Close" title="Close (Esc)">
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                  <path d="m3 3 8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </Dialog.Close>
            </header>
            {props.children}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
