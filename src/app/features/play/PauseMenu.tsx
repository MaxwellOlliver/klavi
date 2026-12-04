import { useEffect, useState } from 'react';
import type { Game } from '@/engine/Game';
import { MODE_NAMES } from '@/engine/judge/modes';
import { updateSettings } from '@/state/store';
import { Kbd } from '@/app/components/Kbd';
import { Stepper } from '@/app/components/Stepper';
import { useKlavi } from '@/app/hooks/useKlavi';
import { formatDuration } from '@/app/lib/format';

const HAND_LABELS = { both: 'Both', R: 'Right', L: 'Left' } as const;

/**
 * Over the paused game: the song, the score so far, and Resume / Restart /
 * Back to songs as plain words (arrow keys and Enter work too). Speed can
 * change here; mode and hands are chosen in song select.
 */
export function PauseMenu({ game }: { game: Game | null }) {
  const song = useKlavi((s) => s.song);
  const settings = useKlavi((s) => s.settings);
  // Read once: the game is paused, so the numbers don't move while this is open.
  const [snapshot] = useState(() => game?.runSnapshot() ?? null);
  const [focus, setFocus] = useState(0);

  const items = [
    { label: 'Resume', run: () => game?.resume() },
    { label: 'Restart', run: () => void game?.start() },
    { label: 'Back to songs', run: () => game?.stop() },
  ];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setFocus((f) => (f + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length);
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        items[focus]?.run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="menu-overlay" role="dialog" aria-label="Paused">
      <div className="kicker">Paused</div>
      <h2 className="menu-title">{song?.title}</h2>
      {song?.composer && <div className="menu-sub">{song.composer}</div>}

      {snapshot && (
        <div className="menu-stats">
          <div>
            <span className="label-k">Score</span>
            <span className="num">{snapshot.points.toLocaleString()}</span>
          </div>
          <div>
            <span className="label-k">Accuracy</span>
            <span className="num num-accent">{(snapshot.accuracy * 100).toFixed(2)}%</span>
          </div>
          <div>
            <span className="label-k">Combo</span>
            <span className="num">{snapshot.combo}</span>
          </div>
          {snapshot.health !== null && (
            <div>
              <span className="label-k">Health</span>
              <span className="num">{Math.round(snapshot.health * 100)}%</span>
            </div>
          )}
          <div>
            <span className="label-k">Progress</span>
            <span className="num">
              {formatDuration(snapshot.positionMs)} / {formatDuration(snapshot.durationMs)}
            </span>
          </div>
        </div>
      )}

      <nav className="menu-items">
        {items.slice(0, 2).map((item, i) => (
          <MenuItem key={item.label} label={item.label} on={focus === i} onHover={() => setFocus(i)} onClick={item.run} />
        ))}
        <div className="menu-row">
          <span>
            Speed
            <Stepper label="Speed" value={settings.rate} min={0.25} max={1.5} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(rate) => updateSettings({ rate })} />
          </span>
          <span title="Change the mode in song select; it applies from the next run">
            Mode <b>{MODE_NAMES[snapshot?.mode ?? settings.mode]}</b>
          </span>
          <span title="Change hands in song select; it applies from the next run">
            Hands <b>{HAND_LABELS[settings.hands]}</b>
          </span>
        </div>
        <MenuItem label={items[2]!.label} on={focus === 2} onHover={() => setFocus(2)} onClick={items[2]!.run} />
      </nav>

      <div className="menu-hints">
        <span>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>Choose
        </span>
        <span>
          <Kbd>Enter</Kbd>Select
        </span>
        <span>
          <Kbd>Esc</Kbd>Resume
        </span>
      </div>
    </div>
  );
}

function MenuItem({ label, on, onHover, onClick }: { label: string; on: boolean; onHover: () => void; onClick: () => void }) {
  return (
    <button type="button" className={`menu-item ${on ? 'menu-item-on' : ''}`} onMouseEnter={onHover} onFocus={onHover} onClick={onClick}>
      {label}
    </button>
  );
}
