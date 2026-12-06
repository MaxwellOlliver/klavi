import { useState, type ReactNode } from 'react';

/**
 * One choice out of a few, as icons in a row. The chosen one's name shows by
 * the label, and pointing at (or focusing) another shows its name instead, so
 * the icons never need a legend.
 */
export function IconChoices<T extends string>(props: {
  label: string;
  options: readonly { value: T; label: string; icon: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  /** The option pointed at or focused, or null once it's left: lets a screen preview what it does. */
  onPreview?: (value: T | null) => void;
  className?: string;
}) {
  const [pointed, setPointed] = useState<T | null>(null);
  const shown = props.options.find((o) => o.value === (pointed ?? props.value));
  const previewing = pointed !== null && pointed !== props.value;
  const point = (value: T | null) => {
    setPointed(value);
    props.onPreview?.(value);
  };

  return (
    <div className={`ich ${props.className ?? ''}`}>
      <span className="label-k ich-label">
        {props.label}
        <span className={`ich-name ${previewing ? 'ich-name-preview' : ''}`}>{shown?.label}</span>
      </span>
      <div className="ich-row" role="radiogroup" aria-label={props.label} onPointerLeave={() => point(null)}>
        {props.options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={props.value === o.value}
            aria-label={o.label}
            className={`ich-opt ${props.value === o.value ? 'ich-opt-on' : ''}`}
            onClick={() => props.onChange(o.value)}
            onPointerEnter={() => point(o.value)}
            onFocus={() => point(o.value)}
            onBlur={() => point(null)}
          >
            {o.icon}
          </button>
        ))}
      </div>
    </div>
  );
}
