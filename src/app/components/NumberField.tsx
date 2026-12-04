import { NumberField as BaseNumberField } from '@base-ui/react/number-field';
import { useEffect, useState, type KeyboardEvent } from 'react';

/**
 * A number field (Base UI NumberField) that edits a draft and commits it on
 * Enter or blur, so typing "1" on the way to "120" doesn't set the tempo to 1.
 * The arrow keys, the − / + buttons and dragging the unit commit as they go
 * (dragging commits on release).
 */
export function NumberField(props: {
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Shown with this many decimals. */
  decimals?: number;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  /** − and + buttons on either side, stepping by `step`. */
  buttons?: { less: string; more: string };
  /** A unit after the field ("bpm"); drag it sideways to change the value. */
  unit?: string;
}) {
  const [draft, setDraft] = useState<number | null>(props.value);
  const [commits, setCommits] = useState(0);
  // Follow the value from outside, and snap back to it after a commit the editor clamped or refused.
  useEffect(() => setDraft(props.value), [props.value, commits]);
  const step = props.step ?? 1;
  const format: Intl.NumberFormatOptions =
    props.decimals !== undefined
      ? { minimumFractionDigits: props.decimals, maximumFractionDigits: props.decimals, useGrouping: false }
      : { maximumFractionDigits: 3, useGrouping: false };

  return (
    <BaseNumberField.Root
      className={`nf ${props.className ?? ''}`}
      value={draft}
      min={props.min}
      max={props.max}
      step={step}
      smallStep={step / 10}
      largeStep={step * 10}
      format={format}
      locale="en-US"
      disabled={props.disabled}
      onValueChange={(v) => setDraft(v)}
      onValueCommitted={(v) => {
        if (v !== null && Number.isFinite(v)) props.onCommit(v);
        setCommits((n) => n + 1);
      }}
    >
      <BaseNumberField.Group className="nf-group">
        {props.buttons && (
          <BaseNumberField.Decrement className="nf-step" aria-label={props.buttons.less} title={props.buttons.less}>
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="M2 5h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </BaseNumberField.Decrement>
        )}
        <BaseNumberField.Input
          className="nf-input"
          aria-label={props.ariaLabel}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        {props.buttons && (
          <BaseNumberField.Increment className="nf-step" aria-label={props.buttons.more} title={props.buttons.more}>
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="M2 5h6M5 2v6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </BaseNumberField.Increment>
        )}
      </BaseNumberField.Group>
      {props.unit && (
        <BaseNumberField.ScrubArea className="nf-unit" title={`Drag sideways to change (${props.unit})`}>
          {props.unit}
          <BaseNumberField.ScrubAreaCursor className="nf-scrub-cursor">
            <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true">
              <path d="M6 2 2 6l4 4M16 2l4 4-4 4M2 6h18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </BaseNumberField.ScrubAreaCursor>
        </BaseNumberField.ScrubArea>
      )}
    </BaseNumberField.Root>
  );
}
