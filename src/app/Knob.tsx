import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';

/** Pixels of vertical drag for the whole travel; Shift drags five times finer. */
const DRAG_PX = 180;
const FINE = 5;
/** The arc runs from 7:30 to 4:30, like a hardware knob. */
const SWEEP = 270;
const START = -135;

interface Props {
  label: string;
  /** Where the knob points, 0…1. */
  position: number;
  /** Where double-click puts it back. */
  defaultPosition: number;
  onChange: (position: number) => void;
  /** The value as shown under the knob, e.g. "2.4 dB". */
  display: string;
  /** Draw the arc from the top (EQ gains, which are ± around 0). */
  bipolar?: boolean;
  /** Snap to this many positions (e.g. note values), 0 = continuous. */
  steps?: number;
  /** Shown dim, like a bypassed pedal (still turns). */
  dim?: boolean;
  /** Neon colour of the arc. */
  color: string;
  title?: string;
  /** 'small': a compact dial without text under it; the value shows in a bubble while you hover or turn it. */
  size?: 'normal' | 'small';
}

/**
 * A plugin-style knob: drag up and down (Shift for fine), scroll, or use the
 * arrow keys; double-click resets it. Purely presentational: the caller maps
 * position ↔ value.
 */
export function Knob(props: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; from: number } | null>(null);
  const [active, setActive] = useState(false);
  const bodyId = `knob-body${useId().replace(/[^\w-]/g, '')}`;
  const latest = useRef(props);
  latest.current = props;

  const snap = (p: number) => {
    const clamped = Math.min(1, Math.max(0, p));
    const { steps = 0 } = latest.current;
    return steps > 1 ? Math.round(clamped * (steps - 1)) / (steps - 1) : clamped;
  };
  const set = (p: number) => {
    const next = snap(p);
    if (next !== latest.current.position) latest.current.onChange(next);
  };
  const stepSize = (coarse: boolean) => {
    const { steps = 0 } = latest.current;
    if (steps > 1) return 1 / (steps - 1);
    return coarse ? 0.1 : 0.01;
  };

  // Wheel needs a non-passive listener to keep the page (or the modal) from scrolling.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const dir = e.deltaY < 0 ? 1 : -1;
      set(latest.current.position + dir * stepSize(false) * (e.shiftKey ? 1 : 2));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []); // set() and stepSize() read the latest props through the ref

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, from: props.position };
    setActive(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (e.shiftKey) {
      // Switching to fine mid-drag continues from here instead of jumping.
      const p = d.from + (d.y - e.clientY) / (DRAG_PX * FINE);
      set(p);
      drag.current = { y: e.clientY, from: snap(p) };
      return;
    }
    set(d.from + (d.y - e.clientY) / DRAG_PX);
  };
  const endDrag = () => {
    drag.current = null;
    setActive(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = props.position + stepSize(e.shiftKey);
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        next = props.position - stepSize(e.shiftKey);
        break;
      case 'PageUp':
        next = props.position + stepSize(true);
        break;
      case 'PageDown':
        next = props.position - stepSize(true);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = 1;
        break;
    }
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation(); // arrows would also move the selected notes in the editor
    set(next);
  };

  const angle = START + props.position * SWEEP;
  const from = props.bipolar ? 0 : START;
  return (
    <div className={`knob knob-${props.size ?? 'normal'} ${props.dim ? 'knob-dim' : ''} ${active ? 'knob-active' : ''}`} style={{ '--knob': props.color } as CSSProperties}>
      <div
        ref={ref}
        className="knob-dial"
        role="slider"
        tabIndex={0}
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(props.position * 100)}
        aria-valuetext={props.display}
        title={props.title ?? `${props.label}: drag up or down (Shift: fine), scroll, or double-click to reset`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onDoubleClick={() => set(props.defaultPosition)}
        onKeyDown={onKeyDown}
      >
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <path className="knob-track" d={arc(START, START + SWEEP)} />
          {Math.abs(angle - from) > 0.5 && <path className="knob-value" d={arc(Math.min(from, angle), Math.max(from, angle))} />}
          <defs>
            <radialGradient id={bodyId} cx="38%" cy="28%" r="80%">
              <stop offset="0" stopColor="#3a3a58" />
              <stop offset="0.55" stopColor="#1c1c2f" />
              <stop offset="1" stopColor="#0f0f1a" />
            </radialGradient>
          </defs>
          <circle className="knob-body" cx="32" cy="32" r="19" fill={`url(#${bodyId})`} />
          <circle className="knob-rim" cx="32" cy="32" r="19" />
          <g transform={`rotate(${angle} 32 32)`}>
            <line className="knob-pointer" x1="32" y1="18" x2="32" y2="24.5" />
          </g>
        </svg>
      </div>
      <span className="knob-display">{props.display}</span>
      {props.size !== 'small' && <span className="knob-label">{props.label}</span>}
    </div>
  );
}

const R = 27;

/** An SVG arc on the knob's ring between two angles (degrees, 0 = up, clockwise). */
function arc(fromDeg: number, toDeg: number): string {
  const point = (deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return `${(32 + R * Math.cos(rad)).toFixed(2)} ${(32 + R * Math.sin(rad)).toFixed(2)}`;
  };
  const large = toDeg - fromDeg > 180 ? 1 : 0;
  return `M ${point(fromDeg)} A ${R} ${R} 0 ${large} 1 ${point(toDeg)}`;
}

/** Maps a numeric range onto a knob's 0…1 travel, linearly or (for Hz, ms, rates) logarithmically. */
export function knobScale(range: { min: number; max: number; scale?: 'log' }) {
  const { min, max } = range;
  if (range.scale === 'log') {
    const ratio = Math.log(max / min);
    return {
      toPosition: (v: number) => Math.log(Math.min(max, Math.max(min, v)) / min) / ratio,
      fromPosition: (p: number) => min * Math.exp(p * ratio),
    };
  }
  return {
    toPosition: (v: number) => (Math.min(max, Math.max(min, v)) - min) / (max - min),
    fromPosition: (p: number) => min + p * (max - min),
  };
}
