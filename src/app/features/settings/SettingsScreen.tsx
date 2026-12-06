import { useEffect, type ReactNode } from 'react';
import type { Game } from '@/engine/Game';
import type { MidiDeviceInfo } from '@/engine/input/midiInput';
import { keyCount } from '@/engine/range/keyRange';
import { updateSettings } from '@/state/store';
import { Slider } from '@/app/components/Slider';
import { Toggle } from '@/app/components/Toggle';
import { useKlavi } from '@/app/hooks/useKlavi';
import { noteName, octaveShiftName, rangeName } from '@/app/lib/music';
import { SoundSelect } from './SoundSelect';

/**
 * Settings behind the gear: the MIDI keyboard and its range, the sound,
 * timing and how fast notes fall. `game` is null in Studio, where measuring
 * a keyboard isn't available.
 */
export function SettingsScreen({ game, onClose }: { game: Game | null; onClose: () => void }) {
  const settings = useKlavi((s) => s.settings);
  const midi = useKlavi((s) => s.midi);
  const octaveBase = useKlavi((s) => s.keyboardOctaveBase);
  const audioReady = useKlavi((s) => s.audioReady);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (e.target instanceof Element && e.target.closest('[role="listbox"]')) return; // an open list closes first
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const connected = midi.status === 'ready' && midi.devices.length > 0;

  return (
    <div className="settings" role="dialog" aria-label="Settings">
      <header className="settings-head">
        <h1>Settings</h1>
        <button className="btn-soft" onClick={onClose}>
          Done
        </button>
      </header>

      <div className="settings-grid">
        <Section title="Keyboard">
          <p className="settings-status">
            <span className={`dot dot-${connected ? 'ok' : midi.status === 'ready' ? 'idle' : 'off'}`} />
            {midi.status === 'unsupported' && 'Web MIDI isn’t supported here. Use Chrome or Edge.'}
            {midi.status === 'requesting' && 'Asking for MIDI access…'}
            {midi.status === 'denied' && 'MIDI access was blocked.'}
            {midi.status === 'idle' && 'MIDI isn’t connected.'}
            {midi.status === 'ready' && (connected ? 'MIDI connected' : 'No MIDI keyboard found. Plug one in.')}
          </p>
          {connected && (
            <ul className="devices">
              {midi.devices.map((d) => (
                <DeviceRow key={d.id} device={d} game={game} showActive={midi.devices.length > 1} />
              ))}
            </ul>
          )}
          {(midi.status === 'denied' || midi.status === 'idle') && (
            <button className="btn-soft" onClick={() => void game?.connectMidi()} disabled={!game}>
              Connect MIDI
            </button>
          )}
          <p className="hint">
            No MIDI keyboard? Your computer keyboard plays too: A is {noteName(octaveBase)}, Z and X change octave, Space is the sustain pedal.
          </p>
        </Section>

        <Section title="Sound">
          <SoundSelect />
          <Toggle
            label="Play the sound for my notes"
            description="Turn off to hear your keyboard's own speakers"
            checked={settings.liveSound}
            onChange={(liveSound) => updateSettings({ liveSound })}
          />
          {!audioReady && game && (
            <button className="btn-soft" onClick={() => void game.enableAudio()}>
              Enable sound now
            </button>
          )}
        </Section>

        <Section title="Timing">
          <Slider
            label="Input offset"
            value={settings.inputOffsetMs}
            min={-100}
            max={100}
            step={5}
            format={(v) => `${v > 0 ? '+' : ''}${v} ms`}
            onChange={(inputOffsetMs) => updateSettings({ inputOffsetMs })}
          />
          <p className="hint">Raise it if you're consistently judged late. A calibration screen comes later.</p>
        </Section>

        <Section title="Display">
          <Slider
            label="Note fall time"
            value={settings.scrollMs}
            min={1000}
            max={4000}
            step={100}
            format={(v) => `${(v / 1000).toFixed(1)} s`}
            onChange={(scrollMs) => updateSettings({ scrollMs })}
          />
          <p className="hint">How long a note takes to fall to the keys. Longer gives you more time to read ahead.</p>
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="settings-section">
      <h2 className="label-k">{title}</h2>
      {children}
    </section>
  );
}

function DeviceRow({ device, game, showActive }: { device: MidiDeviceInfo; game: Game | null; showActive: boolean }) {
  const range = useKlavi((s) => s.keyboards[device.key]?.range ?? null);
  const shift = useKlavi((s) => s.octaveShift[device.key] ?? 0);
  const active = useKlavi((s) => s.midi.active === device.key);
  const blocked = useKlavi((s) => s.status === 'playing' || s.status === 'paused' || s.status === 'resuming' || s.rangeSetup !== null);

  return (
    <li className="device">
      <div>
        <div className="device-name">
          {device.name}
          {showActive && active && <span className="device-tag">in use</span>}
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
      </div>
      <button className="btn-text" disabled={!game || blocked} onClick={() => game?.beginRangeSetup(device.key)} title={game ? undefined : 'Measure your keyboard from the Play screen'}>
        {range ? 'Measure again' : 'Measure range'}
      </button>
    </li>
  );
}
