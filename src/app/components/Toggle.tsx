/** A checkbox drawn as a switch, with a label and an optional hint under it. */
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
