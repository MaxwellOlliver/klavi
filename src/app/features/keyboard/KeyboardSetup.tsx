import type { Game } from '@/engine/Game';
import { MIN_SUPPORTED_KEYS } from '@/engine/map/types';
import { describeKeyboard } from '@/engine/range/keyRange';
import type { RangeSetupProblem, RangeSetupState } from '@/engine/range/RangeSetup';
import { layoutKeyboard, PIANO_HIGH, PIANO_LOW, type KeyRect } from '@/engine/render/keyboardLayout';
import { useKlavi } from '@/app/hooks/useKlavi';
import { noteName, rangeName } from '@/app/lib/music';

/** Full-screen step that measures the player's keyboard: lowest key, highest key, review. */
export function KeyboardSetupCard({ game }: { game: Game | null }) {
  const setup = useKlavi((s) => s.rangeSetup);
  const devices = useKlavi((s) => s.midi.devices);
  const keyboards = useKlavi((s) => s.keyboards);
  if (!setup) return null;

  const controls = game?.keyboardSetup ?? null;
  const deviceName = setup.device ? (devices.find((d) => d.key === setup.device)?.name ?? keyboards[setup.device]?.name) : undefined;
  const { step, low, high, candidate, problem } = setup;

  return (
    <div className="overlay">
      <div className="card setup">
        <p className="eyebrow">
          {setup.firstTime ? 'New keyboard' : 'Keyboard range'} · {step === 'review' ? 'Done' : `Step ${step === 'low' ? 1 : 2} of 2`}
        </p>
        {deviceName && <p className="muted setup-device">{deviceName}</p>}

        {step === 'low' && <h2>Press the lowest key on your keyboard</h2>}
        {step === 'high' && <h2>Now press the highest key</h2>}
        {step === 'review' && low !== null && high !== null && <h2>{describeKeyboard({ low, high }).keys} keys</h2>}

        {step === 'low' && candidate === null && (
          <p className="muted">Klavi checks each piece against your keyboard, so it can tell you when a piece needs keys you don't have.</p>
        )}

        <KeyStrip setup={setup} />

        {step === 'review' ? (
          <Review setup={setup} game={game} />
        ) : (
          <div className="setup-pick">
            {problem && <p className="setup-warn">{problemText(problem, low, deviceName)}</p>}
            {candidate !== null ? (
              <>
                <div className="setup-note">{noteName(candidate)}</div>
                <p className="hint">Press it again to confirm, or press a different key.</p>
                <div className="row">
                  <button className="btn btn-primary" onClick={() => controls?.confirm()}>
                    That's right
                  </button>
                  <button className="btn" onClick={() => controls?.retry()}>
                    Try again
                  </button>
                </div>
              </>
            ) : (
              !problem && <p className="muted setup-waiting">Waiting for a key…</p>
            )}
          </div>
        )}

        <div className="setup-footer">
          {step === 'high' && (
            <button className="btn btn-ghost btn-sm" onClick={() => controls?.back()}>
              Back
            </button>
          )}
          <span className="topbar-spacer" />
          <button className="btn btn-ghost btn-sm" onClick={() => game?.closeRangeSetup()}>
            {setup.firstTime ? 'Skip for now' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Review({ setup, game }: { setup: RangeSetupState; game: Game | null }) {
  const { low, high } = setup;
  if (low === null || high === null) return null;
  const size = describeKeyboard({ low, high });

  return (
    <div className="setup-pick">
      <div className="setup-note setup-note-final">{rangeName({ low, high })}</div>
      {size.standard && <span className="chip chip-ok">Standard {size.keys}-key size</span>}
      {size.likely !== null && (
        <p className="setup-warn">
          Keyboards usually have {size.likely} keys. If yours does, a key at one end was missed: measure again and press the very last key.
        </p>
      )}
      {!size.standard && size.likely === null && <p className="hint">That's not a common keyboard size. If it looks wrong, measure again.</p>}
      {size.keys < MIN_SUPPORTED_KEYS && (
        <p className="hint">Klavi is made for keyboards with {MIN_SUPPORTED_KEYS} keys or more, so some pieces won't fit.</p>
      )}
      <div className="row">
        <button className="btn btn-primary" onClick={() => game?.saveRangeSetup()}>
          Save
        </button>
        <button className="btn" onClick={() => game?.keyboardSetup?.restart()}>
          Measure again
        </button>
      </div>
    </div>
  );
}

function problemText(problem: RangeSetupProblem, low: number | null, deviceName: string | undefined): string {
  switch (problem) {
    case 'not-above-low':
      return `That isn't above your lowest key${low === null ? '' : ` (${noteName(low)})`}. Press the last key on the right.`;
    case 'under-an-octave':
      return `That's less than an octave above ${low === null ? 'your lowest key' : noteName(low)}. Press the last key on the right.`;
    case 'other-device':
      return `Those notes came from another MIDI device. Use ${deviceName ?? 'the keyboard you started with'}.`;
  }
}

const STRIP_WIDTH = 520;
const WHITE_HEIGHT = 56;
const BLACK_HEIGHT = 34;
const STRIP = layoutKeyboard(PIANO_LOW, PIANO_HIGH, STRIP_WIDTH);
const WHITE_KEYS = [...STRIP.keys.values()].filter((k) => !k.black);
const BLACK_KEYS = [...STRIP.keys.values()].filter((k) => k.black);

/** An 88-key keyboard showing the ends picked so far and the range between them. */
function KeyStrip({ setup }: { setup: RangeSetupState }) {
  const { step, low, high, candidate } = setup;
  const top = step === 'review' ? high : candidate;
  const span = low !== null && top !== null && step !== 'low' ? { low, high: top } : null;

  const className = (key: KeyRect) => {
    const classes = [key.black ? 'ks-black' : 'ks-white'];
    if (span && key.note >= span.low && key.note <= span.high) classes.push('ks-in');
    if (key.note === candidate) classes.push('ks-candidate');
    else if (key.note === low || (step === 'review' && key.note === high)) classes.push('ks-end');
    return classes.join(' ');
  };

  return (
    <svg className="key-strip" viewBox={`0 0 ${STRIP_WIDTH} ${WHITE_HEIGHT}`} role="img" aria-label="Piano keyboard, 88 keys">
      {WHITE_KEYS.map((k) => (
        <rect key={k.note} className={className(k)} x={k.x + 0.5} y={0} width={k.width - 1} height={WHITE_HEIGHT} rx={1.5} />
      ))}
      {BLACK_KEYS.map((k) => (
        <rect key={k.note} className={className(k)} x={k.x} y={0} width={k.width} height={BLACK_HEIGHT} rx={1} />
      ))}
    </svg>
  );
}
