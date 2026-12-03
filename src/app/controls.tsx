import { Slider as BaseSlider } from '@base-ui/react/slider';
import type { KeyboardEvent, ReactNode } from 'react';

/** Small controls shared by song select, the pause menu, settings and the editor. */

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel">
      <h3 className="panel-title">{title}</h3>
      {children}
    </section>
  );
}

/** Keys a focused slider uses; they don't also reach the editor (arrows would move the selected notes). */
const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** A labelled slider with its value on the right (Base UI Slider: drag, click the track, or arrows). */
export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <BaseSlider.Root
      className="field slider"
      value={props.value}
      min={props.min}
      max={props.max}
      step={props.step}
      onValueChange={(v) => props.onChange(Array.isArray(v) ? v[0]! : v)}
      onKeyDown={(e: KeyboardEvent) => {
        if (SLIDER_KEYS.has(e.key)) e.stopPropagation();
      }}
    >
      <span className="field-label">
        <BaseSlider.Label className="slider-label">{props.label}</BaseSlider.Label>
        <span className="field-value">{props.format(props.value)}</span>
      </span>
      <BaseSlider.Control className="slider-control">
        <BaseSlider.Track className="slider-track">
          <BaseSlider.Indicator className="slider-fill" />
          <BaseSlider.Thumb className="slider-thumb" getAriaValueText={(_formatted, value) => props.format(value)} />
        </BaseSlider.Track>
      </BaseSlider.Control>
    </BaseSlider.Root>
  );
}

export function Toggle(props: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true">
        <span className="toggle-thumb" />
      </span>
      <span className="toggle-text">
        <span>{props.label}</span>
        {props.description && <span className="hint">{props.description}</span>}
      </span>
    </label>
  );
}

/** One choice out of a few, as words; the chosen one is underlined. */
export function Choices<T extends string>(props: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="choices" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={props.value === o.value}
          className={`choice ${props.value === o.value ? 'choice-on' : ''}`}
          disabled={props.disabled}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A value with ‹ › on either side to step it down or up. */
export function Stepper(props: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  const set = (v: number) => props.onChange(Math.round(Math.min(props.max, Math.max(props.min, v)) / props.step) * props.step);
  return (
    <div className="stepper" role="group" aria-label={props.label}>
      <button type="button" className="stepper-arrow" aria-label={`Less ${props.label.toLowerCase()}`} disabled={props.value <= props.min} onClick={() => set(props.value - props.step)}>
        ‹
      </button>
      <span className="stepper-value">{props.format(props.value)}</span>
      <button type="button" className="stepper-arrow" aria-label={`More ${props.label.toLowerCase()}`} disabled={props.value >= props.max} onClick={() => set(props.value + props.step)}>
        ›
      </button>
    </div>
  );
}

/** An on/off switch without a text label of its own. */
export function Switch(props: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={props.checked} aria-label={props.label} className={`switch ${props.checked ? 'switch-on' : ''}`} onClick={() => props.onChange(!props.checked)} />
  );
}

/** A small key cap, for keyboard hints. */
export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>;

/** m:ss */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
