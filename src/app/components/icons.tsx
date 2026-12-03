/** Icons shared across screens. One-off icons stay next to the component that draws them. */

/** The toolbar icon set (20 × 20 viewBox, filled), drawn by name. */
const ICONS = {
  play: <path d="M5 3.5v13l11-6.5z" />,
  pause: <path d="M5 3h3.5v14H5zM11.5 3H15v14h-3.5z" />,
  stop: <path d="M4.5 4.5h11v11h-11z" />,
  record: <circle cx="10" cy="10" r="5.5" />,
  start: <path d="M4 3h2.5v14H4zM16 3.5v13L7.5 10z" />,
  undo: <path d="M7.5 5V2L2 7l5.5 5V9c4 0 6.5 1.5 8 5-.5-5-3-8.5-8-9z" />,
  redo: <path d="M12.5 5V2L18 7l-5.5 5V9c-4 0-6.5 1.5-8 5 .5-5 3-8.5 8-9z" />,
  zoomIn: <path d="M8.5 3a5.5 5.5 0 014.4 8.8l4 4-1.1 1.1-4-4A5.5 5.5 0 118.5 3zm0 1.6a3.9 3.9 0 100 7.8 3.9 3.9 0 000-7.8zM7.7 6h1.6v1.7H11v1.6H9.3V11H7.7V9.3H6V7.7h1.7z" />,
  zoomOut: <path d="M8.5 3a5.5 5.5 0 014.4 8.8l4 4-1.1 1.1-4-4A5.5 5.5 0 118.5 3zm0 1.6a3.9 3.9 0 100 7.8 3.9 3.9 0 000-7.8zM6 7.7h5v1.6H6z" />,
  metronome: <path d="M8 2h4l3.6 15H4.4zM9 3.6 6.4 15.4h7.2l-1.1-4.6-3.3 2.9-1-1.1 3.9-3.4L11 3.6z" />,
  help: <path d="M10 2a8 8 0 110 16 8 8 0 010-16zm0 1.6a6.4 6.4 0 100 12.8 6.4 6.4 0 000-12.8zm-.1 9.3a1 1 0 110 2 1 1 0 010-2zM10 5.2c1.7 0 2.9 1 2.9 2.4 0 1-.5 1.6-1.4 2.2-.6.4-.7.6-.7 1.1v.3H9.2v-.4c0-1 .4-1.6 1.2-2.1.6-.4.8-.7.8-1.1 0-.5-.5-.9-1.2-.9-.7 0-1.2.4-1.3 1.1H7.1C7.2 6.3 8.4 5.2 10 5.2z" />,
  knob: <path d="M10 3.2a6.8 6.8 0 110 13.6 6.8 6.8 0 010-13.6zm0 1.6a5.2 5.2 0 100 10.4 5.2 5.2 0 000-10.4zm-.8 1h1.6v4.4H9.2zM3.6 2.7l1.2-1 1.5 1.8-1.2 1zm12.8 0-1.5 1.8-1.2-1 1.5-1.8zM1 10.8V9.2h2.2v1.6zm15.8 0V9.2H19v1.6z" />,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" width="16" height="16" fill="currentColor" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

/** A magnifier, for search fields. */
export const SearchIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);

/** An arrow out of a tray, for import buttons. */
export const UploadIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 15V4" />
    <path d="m7 9 5-5 5 5" />
    <path d="M5 20h14" />
  </svg>
);
