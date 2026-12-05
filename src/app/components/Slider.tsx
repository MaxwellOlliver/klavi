import { Slider as BaseSlider } from '@base-ui/react/slider';
import type { KeyboardEvent } from 'react';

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
  /** Extra class on the root, to restyle the track (the map colour sliders draw a rainbow). */
  className?: string;
}) {
  return (
    <BaseSlider.Root
      className={props.className ? `field slider ${props.className}` : 'field slider'}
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
