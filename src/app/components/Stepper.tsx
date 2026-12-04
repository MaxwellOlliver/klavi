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
