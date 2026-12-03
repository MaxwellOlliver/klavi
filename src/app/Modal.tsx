import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * A dialog over the screen: Escape, the × or a click on the backdrop closes
 * it, and focus goes back to whatever opened it. Keys other than Escape still
 * reach the editor, so Space plays and the computer keyboard plays piano while
 * it's open.
 */
export function Modal(props: { title: string; onClose: () => void; className?: string; header?: ReactNode; children: ReactNode }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation(); // Escape is the dialog's, not the editor's
      onClose.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      opener?.focus();
    };
  }, []);

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div ref={dialogRef} className={`modal ${props.className ?? ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <header className="modal-head">
          <h2 id={titleId} className="modal-title">
            {props.title}
          </h2>
          {props.header}
          <button type="button" className="modal-close" onClick={props.onClose} aria-label="Close" title="Close (Esc)">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="m3 3 8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        {props.children}
      </div>
    </div>
  );
}
