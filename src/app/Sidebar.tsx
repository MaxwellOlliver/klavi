import { useRef, type ReactNode } from 'react';
import type { Game } from '../engine/Game';
import type { HandSelection } from '../engine/map/compile';
import { bachPreludeDemo } from '../engine/map/demo';
import type { MidiDeviceInfo } from '../engine/input/midiInput';
import { MIN_SUPPORTED_KEYS, type KlaviMap } from '../engine/map/types';
import { keyCount } from '../engine/range/keyRange';
import { updateSettings } from '../state/store';
import { openMidiFile } from './GameStage';
import { usePartFit } from './KeyboardFit';
import { noteName, octaveShiftName, rangeName, smallestKeyboardFor } from './music';
import { useKlavi } from './useKlavi';

export function Sidebar({ game, onEdit }: { game: Game | null; onEdit: (map: KlaviMap) => void }) {
  return (
    <aside className="sidebar">
      <SongPanel game={game} onEdit={onEdit} />
      <PlayPanel />
      <InputPanel game={game} />
    </aside>
  );
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel">
      <h3 className="panel-title">{title}</h3>
      {children}
    </section>
  );
}

const LICENSE_LABELS: Record<string, string> = {
  'public-domain': 'Public domain',
  'cc-by': 'CC BY',
  'cc-by-sa': 'CC BY-SA',
  original: 'Original',
  unknown: 'License unknown',
};

const licenseLabel = (license: string) => LICENSE_LABELS[license] ?? license;

function SongPanel({ game, onEdit }: { game: Game | null; onEdit: (map: KlaviMap) => void }) {
  const song = useKlavi((s) => s.song);
  const status = useKlavi((s) => s.status);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = status === 'playing' || status === 'loading-audio';

  return (
    <Panel title="Song">
      {song ? (
        <div className="song">
          <div className="song-title">{song.title}</div>
          {song.composer && <div className="muted">{song.composer}</div>}
          <div className="chips">
            <span className={`chip ${song.license === 'public-domain' ? 'chip-ok' : ''}`}>{licenseLabel(song.license)}</span>
            <span className="chip">{song.playerNotes} notes to play</span>
          </div>
          <PartRange />
        </div>
      ) : (
        <p className="muted">No song loaded.</p>
      )}
      <div className="row">
        <button className="btn btn-sm" disabled={!game || busy} onClick={() => game?.loadMap(bachPreludeDemo())}>
          Bach demo
        </button>
        <button className="btn btn-sm" disabled={!game || busy} onClick={() => fileRef.current?.click()}>
          Open MIDI file…
        </button>
        <button
          className="btn btn-sm"
          disabled={!game?.currentMap || busy}
          title="Open this song in Create to edit its notes"
          onClick={() => {
            const map = game?.currentMap;
            if (map) onEdit(map);
          }}
        >
          Edit in Create
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".mid,.midi,audio/midi,audio/x-midi"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file && game) void openMidiFile(game, file);
          }}
        />
      </div>
      <p className="hint">Or drop a .mid file on the stage. Public-domain classics: mutopiaproject.org</p>
    </Panel>
  );
}

/** The keys the player's part needs, checked against their keyboard when it's been measured. */
function PartRange() {
  const range = useKlavi((s) => s.song?.playerRange ?? null);
  const partFit = usePartFit();
  if (!range) return <div className="keys-needed">No notes for the selected hands</div>;

  const span = keyCount(range);
  let verdict: string;
  let warn: boolean;
  if (partFit) {
    const { fit } = partFit;
    warn = fit.kind !== 'fits';
    verdict =
      fit.kind === 'fits' ? 'fits your keyboard' : fit.kind === 'shift' ? `shift your keyboard ${octaveShiftName(fit.octaves)}` : "doesn't fit your keyboard";
  } else {
    const size = smallestKeyboardFor(span);
    warn = span > MIN_SUPPORTED_KEYS;
    verdict = size ? `fits a ${size}-key keyboard` : 'wider than 88 keys?';
  }

  return (
    <div className={`keys-needed ${warn ? 'keys-warn' : ''}`}>
      Your part: {rangeName(range)} · {span} keys · {verdict}
    </div>
  );
}

const HANDS: { value: HandSelection; label: string }[] = [
  { value: 'L', label: 'Left' },
  { value: 'R', label: 'Right' },
  { value: 'both', label: 'Both' },
];

function PlayPanel() {
  const settings = useKlavi((s) => s.settings);
  const status = useKlavi((s) => s.status);
  const inRun = status === 'playing' || status === 'paused';

  return (
    <Panel title="Play">
      <label className="field">
        <span className="field-label">Hands</span>
        <div className="segmented" role="radiogroup" aria-label="Hands">
          {HANDS.map((h) => (
            <button
              key={h.value}
              role="radio"
              aria-checked={settings.hands === h.value}
              className={`segment ${settings.hands === h.value ? 'segment-on' : ''} segment-${h.value}`}
              disabled={inRun}
              onClick={() => updateSettings({ hands: h.value })}
            >
              {h.label}
            </button>
          ))}
        </div>
        {inRun && <span className="hint">Changes apply on the next start.</span>}
      </label>

      <Slider
        label="Speed"
        value={settings.rate}
        min={0.25}
        max={1.5}
        step={0.05}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(rate) => updateSettings({ rate })}
      />

      <Toggle
        label="Wait mode"
        description="Pauses at each chord until you play it"
        checked={settings.waitMode}
        onChange={(waitMode) => updateSettings({ waitMode })}
      />

      <Slider
        label="Note fall time"
        value={settings.scrollMs}
        min={1000}
        max={4000}
        step={100}
        format={(v) => `${(v / 1000).toFixed(1)} s`}
        onChange={(scrollMs) => updateSettings({ scrollMs })}
      />
    </Panel>
  );
}

function InputPanel({ game }: { game: Game | null }) {
  const midi = useKlavi((s) => s.midi);
  const octaveBase = useKlavi((s) => s.keyboardOctaveBase);
  const settings = useKlavi((s) => s.settings);
  const audioReady = useKlavi((s) => s.audioReady);

  return (
    <Panel title="Input & sound">
      <div className="midi-status">
        <span className={`dot dot-${midi.status === 'ready' && midi.devices.length ? 'ok' : midi.status === 'ready' ? 'idle' : 'off'}`} />
        {midi.status === 'unsupported' && 'Web MIDI not supported here — use Chrome or Edge.'}
        {midi.status === 'requesting' && 'Asking for MIDI access…'}
        {midi.status === 'denied' && 'MIDI access was blocked.'}
        {midi.status === 'idle' && 'MIDI not connected.'}
        {midi.status === 'ready' && (midi.devices.length ? 'MIDI connected' : 'No MIDI keyboard detected — plug one in.')}
      </div>
      {midi.status === 'ready' && midi.devices.length > 0 && (
        <ul className="devices">
          {midi.devices.map((d) => (
            <DeviceRow key={d.id} device={d} game={game} showActive={midi.devices.length > 1} />
          ))}
        </ul>
      )}
      {(midi.status === 'denied' || midi.status === 'idle') && (
        <button className="btn btn-sm" onClick={() => void game?.connectMidi()} disabled={!game}>
          Connect MIDI
        </button>
      )}
      <p className="hint">
        Computer keyboard: A = {noteName(octaveBase)}, Z/X change octave, Space = sustain.
      </p>

      <Toggle
        label="Piano sound for my notes"
        description="Turn off to hear your keyboard's own speakers"
        checked={settings.liveSound}
        onChange={(liveSound) => updateSettings({ liveSound })}
      />
      {!audioReady && (
        <button className="btn btn-sm" onClick={() => void game?.enableAudio()} disabled={!game}>
          Enable sound now
        </button>
      )}

      <Slider
        label="Input offset"
        value={settings.inputOffsetMs}
        min={-100}
        max={100}
        step={5}
        format={(v) => `${v > 0 ? '+' : ''}${v} ms`}
        onChange={(inputOffsetMs) => updateSettings({ inputOffsetMs })}
      />
      <p className="hint">Raise it if you're consistently judged late. A calibration screen comes in phase 2.</p>
    </Panel>
  );
}

function DeviceRow({ device, game, showActive }: { device: MidiDeviceInfo; game: Game | null; showActive: boolean }) {
  const range = useKlavi((s) => s.keyboards[device.key]?.range ?? null);
  const shift = useKlavi((s) => s.octaveShift[device.key] ?? 0);
  const active = useKlavi((s) => s.midi.active === device.key);
  const blocked = useKlavi((s) => s.status === 'playing' || s.status === 'paused' || s.rangeSetup !== null);

  return (
    <li className="device">
      <div className="device-name">
        {device.name}
        {showActive && active && <span className="chip chip-ok">in use</span>}
      </div>
      <div className="device-range">
        {range ? `${keyCount(range)} keys · ${rangeName(range)}` : 'Range not measured'}
        {range && shift !== 0 && (
          <>
            {' '}
            · seems shifted {octaveShiftName(shift)}{' '}
            <button className="link" onClick={() => game?.resetOctaveShift(device.key)}>
              reset
            </button>
          </>
        )}
      </div>
      <button className="btn btn-sm" disabled={!game || blocked} onClick={() => game?.beginRangeSetup(device.key)}>
        {range ? 'Measure again' : 'Measure range'}
      </button>
    </li>
  );
}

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
    <label className="field">
      <span className="field-label">
        {props.label}
        <span className="field-value">{props.format(props.value)}</span>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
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
