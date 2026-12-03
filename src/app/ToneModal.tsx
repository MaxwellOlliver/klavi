import type { CSSProperties, ReactNode } from 'react';
import type { Editor } from '../engine/editor/Editor';
import { bpmOf } from '../engine/editor/doc';
import {
  DEFAULT_TONE,
  DELAY_DIVISIONS,
  delaySeconds,
  presetOf,
  TONE_PRESETS,
  TONE_RANGES,
  type DelayDivision,
  type MapTone,
  type ToneModule,
  type ToneRange,
  withSound,
} from '../engine/map/tone';
import { editorStore, updateEditorPrefs } from '../state/editorStore';
import { Slider, Toggle } from './controls';
import { Icon } from './editorControls';
import { Knob, knobScale } from './Knob';
import { Modal } from './Modal';
import { soundInfo } from '../engine/audio/sounds';
import { SoundPicker } from './SoundSelect';
import { useEditor } from './useEditor';
import { useKlavi } from './useKlavi';

/** Each module's neon, also used by the LEDs on the header's Tone button. */
export const TONE_COLORS: Record<ToneModule, string> = {
  eq: 'var(--accent)',
  chorus: 'var(--right)',
  delay: 'var(--left)',
  reverb: 'var(--primary-text)',
};

export const TONE_ORDER: readonly ToneModule[] = ['eq', 'chorus', 'delay', 'reverb'];

const MODULE_INFO: Record<ToneModule, { name: string; blurb: string }> = {
  eq: { name: 'EQ', blurb: 'Warmer, brighter or thinner' },
  chorus: { name: 'Chorus', blurb: 'Width and a gentle shimmer' },
  delay: { name: 'Delay', blurb: 'Echoes in time with the song' },
  reverb: { name: 'Reverb', blurb: 'The room around the piano' },
};

const percent = (v: number) => `${Math.round(v * 100)}%`;
const db = (v: number) => (Math.abs(v) < 0.05 ? '0 dB' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} dB`);
const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} kHz` : `${Math.round(v)} Hz`);
const rate = (v: number) => `${v < 1 ? v.toFixed(2) : v.toFixed(1)} Hz`;
const ms = (v: number) => `${Math.round(v)} ms`;

interface KnobSpec<M extends ToneModule> {
  key: keyof MapTone[M] & string;
  label: string;
  format: (v: number) => string;
  /** Rounds what the knob sets, so the map keeps tidy numbers. */
  round: (v: number) => number;
  bipolar?: boolean;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r1 = (v: number) => Math.round(v * 10) / 10;

const EQ_KNOBS: KnobSpec<'eq'>[] = [
  { key: 'low', label: 'Low', format: db, round: r1, bipolar: true },
  { key: 'mid', label: 'Mid', format: db, round: r1, bipolar: true },
  { key: 'high', label: 'High', format: db, round: r1, bipolar: true },
];
const CHORUS_KNOBS: KnobSpec<'chorus'>[] = [
  { key: 'mix', label: 'Mix', format: percent, round: r2 },
  { key: 'rate', label: 'Rate', format: rate, round: r2 },
  { key: 'depth', label: 'Depth', format: percent, round: r2 },
];
const DELAY_KNOBS: KnobSpec<'delay'>[] = [
  { key: 'mix', label: 'Mix', format: percent, round: r2 },
  { key: 'feedback', label: 'Feedback', format: percent, round: r2 },
  { key: 'highCut', label: 'High cut', format: hz, round: (v) => Math.round(v / 10) * 10 },
];
const REVERB_KNOBS: KnobSpec<'reverb'>[] = [
  { key: 'mix', label: 'Mix', format: percent, round: r2 },
  { key: 'size', label: 'Size', format: percent, round: r2 },
  { key: 'damping', label: 'Damping', format: percent, round: r2 },
  { key: 'preDelayMs', label: 'Pre-delay', format: ms, round: Math.round },
];

/** Synced delay times from shortest to longest, the order the Time knob turns through. */
const SYNCED = DELAY_DIVISIONS.filter((d) => d.value !== 'free').sort((a, b) => a.beats - b.beats);
const shortDivision = (d: DelayDivision) => d.replace('t', 'T');

/** The map's tone. */
const currentTone = (): MapTone => editorStore.getState().doc?.tone ?? DEFAULT_TONE;

/**
 * Studio's tone window, styled like an effects plugin: the instrument, a
 * preset, and four modules (EQ → chorus → delay → reverb) with knobs. The
 * instrument and effects are saved in the map, so the song sounds this way in
 * song select and in the game too. The monitor settings are Studio's own.
 */
export function ToneModal({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const tone = useEditor((s) => s.doc?.tone) ?? DEFAULT_TONE;
  const bpm = useEditor((s) => (s.doc ? bpmOf(s.doc) : 120));
  const preset = presetOf(tone);

  /** Change one module. Turning a knob wakes a module that's off, so you hear what you turn. */
  const change = <M extends ToneModule>(module: M, patch: Partial<MapTone[M]>, coalesce?: string) => {
    const t = currentTone();
    editor.setTone({ ...t, [module]: { ...t[module], ...patch } }, coalesce);
  };

  return (
    <Modal
      title="Tone"
      className="tone"
      onClose={onClose}
      header={
        <div className="tone-head">
          <label className="tone-preset">
            <span className="label-k">Preset</span>
            <select
              className="text"
              value={preset?.id ?? 'custom'}
              onChange={(e) => {
                const chosen = TONE_PRESETS.find((p) => p.id === e.target.value);
                if (chosen) editor.setTone(withSound(chosen.tone, currentTone().sound ?? null)); // a preset is effects: the instrument stays
              }}
            >
              {!preset && <option value="custom">Custom</option>}
              {TONE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <span className="tone-saved" title="The instrument and effects travel with the map: Play it, song select, Export and .klavi files">
            Saved in this map
          </span>
        </div>
      }
    >
      <section className="tone-instrument">
        <Instrument editor={editor} />
        <button type="button" className="btn-soft tone-try" onClick={() => void editor.tryTone()} title="Play a short phrase through the tone">
          <Icon name="play" />
          Try it
        </button>
      </section>

      <div className="tone-rack">
        <Module module="eq" tone={tone} onToggle={(on) => change('eq', { on })}>
          {EQ_KNOBS.map((k) => (
            <RangeKnob key={k.key} module="eq" spec={k} tone={tone} change={change} />
          ))}
        </Module>
        <Module module="chorus" tone={tone} onToggle={(on) => change('chorus', { on })}>
          {CHORUS_KNOBS.map((k) => (
            <RangeKnob key={k.key} module="chorus" spec={k} tone={tone} change={change} />
          ))}
        </Module>
        <Module
          module="delay"
          tone={tone}
          onToggle={(on) => change('delay', { on })}
          extras={
            <>
              <Pill
                label="Sync"
                title="Echoes on note values of the song's tempo; off: a time in ms"
                on={tone.delay.division !== 'free'}
                onChange={(sync) => change('delay', sync ? { division: nearestDivision(tone.delay.timeMs, bpm), on: true } : { division: 'free', timeMs: freeTime(tone, bpm), on: true })}
              />
              <Pill label="Ping-pong" title="Echoes bounce between left and right" on={tone.delay.pingPong} onChange={(pingPong) => change('delay', { pingPong, on: true })} />
            </>
          }
        >
          <RangeKnob module="delay" spec={DELAY_KNOBS[0]!} tone={tone} change={change} />
          <DelayTimeKnob tone={tone} bpm={bpm} change={change} />
          <RangeKnob module="delay" spec={DELAY_KNOBS[1]!} tone={tone} change={change} />
          <RangeKnob module="delay" spec={DELAY_KNOBS[2]!} tone={tone} change={change} />
        </Module>
        <Module module="reverb" tone={tone} onToggle={(on) => change('reverb', { on })}>
          {REVERB_KNOBS.map((k) => (
            <RangeKnob key={k.key} module="reverb" spec={k} tone={tone} change={change} />
          ))}
        </Module>
      </div>

      <Monitor />
    </Modal>
  );
}

type Change = <M extends ToneModule>(module: M, patch: Partial<MapTone[M]>, coalesce?: string) => void;

function Module(props: { module: ToneModule; tone: MapTone; onToggle: (on: boolean) => void; extras?: ReactNode; children: ReactNode }) {
  const on = props.tone[props.module].on;
  const info = MODULE_INFO[props.module];
  const index = TONE_ORDER.indexOf(props.module) + 1;
  return (
    <section className={`tone-module ${on ? 'tone-module-on' : ''}`} style={{ '--mod': TONE_COLORS[props.module] } as CSSProperties} aria-label={info.name}>
      <header className="tone-module-head">
        <span className="tone-index">{String(index).padStart(2, '0')}</span>
        <div className="tone-module-name">
          <h3>{info.name}</h3>
          <span>{info.blurb}</span>
        </div>
        {props.extras && <div className="tone-extras">{props.extras}</div>}
        <button
          type="button"
          className="tone-power"
          role="switch"
          aria-checked={on}
          aria-label={`${info.name} ${on ? 'on' : 'off'}`}
          title={`Turn ${info.name.toLowerCase()} ${on ? 'off' : 'on'}`}
          onClick={() => props.onToggle(!on)}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 1.8v5.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M4.6 4a5.2 5.2 0 1 0 6.8 0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <div className="tone-knobs">{props.children}</div>
    </section>
  );
}

function RangeKnob<M extends ToneModule>({ module, spec, tone, change }: { module: M; spec: KnobSpec<M>; tone: MapTone; change: Change }) {
  const range = (TONE_RANGES[module] as Record<string, ToneRange>)[spec.key]!;
  const scale = knobScale(range);
  const value = tone[module][spec.key] as number;
  return (
    <Knob
      label={spec.label}
      position={scale.toPosition(value)}
      defaultPosition={scale.toPosition(range.default)}
      display={spec.format(value)}
      bipolar={spec.bipolar}
      dim={!tone[module].on}
      color={TONE_COLORS[module]}
      onChange={(p) => change(module, { [spec.key]: spec.round(scale.fromPosition(p)), on: true } as Partial<MapTone[M]>, `tone.${module}.${spec.key}`)}
    />
  );
}

/** Delay time: note values of the song's tempo when synced (the knob clicks through them), else free ms. */
function DelayTimeKnob({ tone, bpm, change }: { tone: MapTone; bpm: number; change: Change }) {
  const delay = tone.delay;
  const seconds = delaySeconds(delay, bpm);
  if (delay.division !== 'free') {
    const index = Math.max(0, SYNCED.findIndex((d) => d.value === delay.division));
    const defaultIndex = SYNCED.findIndex((d) => d.value === DEFAULT_TONE.delay.division);
    const division = SYNCED[index]!;
    return (
      <Knob
        label="Time"
        position={index / (SYNCED.length - 1)}
        defaultPosition={defaultIndex / (SYNCED.length - 1)}
        steps={SYNCED.length}
        display={shortDivision(division.value)}
        title={`Time: ${division.label} at ${Math.round(bpm)} bpm = ${Math.round(seconds * 1000)} ms. Drag, scroll or use the arrows; double-click to reset.`}
        dim={!delay.on}
        color={TONE_COLORS.delay}
        onChange={(p) => change('delay', { division: SYNCED[Math.round(p * (SYNCED.length - 1))]!.value, on: true }, 'tone.delay.time')}
      />
    );
  }
  const range = TONE_RANGES.delay.timeMs;
  const scale = knobScale(range);
  return (
    <Knob
      label="Time"
      position={scale.toPosition(delay.timeMs)}
      defaultPosition={scale.toPosition(range.default)}
      display={ms(delay.timeMs)}
      dim={!delay.on}
      color={TONE_COLORS.delay}
      onChange={(p) => change('delay', { timeMs: Math.round(scale.fromPosition(p)), on: true }, 'tone.delay.time')}
    />
  );
}

/** The note value closest to a free delay time, for turning Sync on. */
function nearestDivision(timeMs: number, bpm: number): DelayDivision {
  const beats = (timeMs / 1000) * (bpm / 60);
  let best = SYNCED[0]!;
  for (const d of SYNCED) if (Math.abs(Math.log(d.beats / beats)) < Math.abs(Math.log(best.beats / beats))) best = d;
  return best.value;
}

/** The synced time in ms, for turning Sync off without the echoes moving. */
function freeTime(tone: MapTone, bpm: number): number {
  const { min, max } = TONE_RANGES.delay.timeMs;
  return Math.min(max, Math.max(min, Math.round(delaySeconds(tone.delay, bpm) * 1000)));
}

function Pill(props: { label: string; title: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" className={`tone-pill ${props.on ? 'tone-pill-on' : ''}`} aria-pressed={props.on} title={props.title} onClick={() => props.onChange(!props.on)}>
      {props.label}
    </button>
  );
}

/** The map's instrument, or the player's own sound when it doesn't pick one. */
function Instrument({ editor }: { editor: Editor }) {
  const sound = useEditor((s) => s.doc?.tone?.sound ?? null);
  const yours = useKlavi((s) => s.settings.sound);
  return (
    <SoundPicker
      label="Instrument"
      value={sound}
      onChange={(id) => editor.setInstrument(id)}
      playerChoice={`Player's own sound (yours: ${soundInfo(yours).name})`}
      hint={sound ? soundInfo(sound).description : "Not saved: each player hears the sound they chose. Pick one to make it part of the song."}
    />
  );
}

/** What you hear while editing; Studio settings, not part of the map. */
function Monitor() {
  const hearNotes = useEditor((s) => s.prefs.hearNotes);
  const metronomeVolume = useEditor((s) => s.prefs.metronomeVolume);
  return (
    <section className="tone-monitor">
      <span className="label-k">Studio monitor</span>
      <Toggle label="Hear the notes" description="Play the map's notes during playback" checked={hearNotes} onChange={(v) => updateEditorPrefs({ hearNotes: v })} />
      <Slider label="Metronome volume" value={metronomeVolume} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => updateEditorPrefs({ metronomeVolume: v })} />
    </section>
  );
}
