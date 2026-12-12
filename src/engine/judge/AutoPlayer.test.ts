import { describe, expect, it } from 'vitest';
import type { PlayNote } from '../map/compile';
import { AutoPlayer } from './AutoPlayer';

const note = (timeMs: number, endMs: number, pitch: number, playerIndex: number): PlayNote => ({
  id: playerIndex,
  timeMs,
  endMs,
  note: pitch,
  velocity: 80,
  partId: 'rh',
  hand: 'R',
  role: 'player',
  playerIndex,
  chord: playerIndex,
  event: null,
});

describe('AutoPlayer', () => {
  it('presses each note on its time, in order', () => {
    const notes = [note(0, 400, 60, 0), note(500, 900, 62, 1), note(500, 900, 64, 2)];
    const auto = new AutoPlayer(notes);
    const keys = new Set<number>();
    const pressed: number[] = [];
    const press = (n: PlayNote) => pressed.push(n.note);

    auto.update(-10, keys, press);
    expect(pressed).toEqual([]);
    auto.update(0, keys, press);
    expect(pressed).toEqual([60]);
    auto.update(520, keys, press);
    expect(pressed).toEqual([60, 62, 64]);
  });

  it('holds keys until just before the note ends', () => {
    const auto = new AutoPlayer([note(0, 400, 60, 0)]);
    const keys = new Set<number>();
    auto.update(0, keys, () => {});
    auto.update(350, keys, () => {});
    expect(keys.has(60)).toBe(true);
    auto.update(361, keys, () => {});
    expect(keys.has(60)).toBe(false);
  });

  it('keeps short notes down long enough to see', () => {
    const auto = new AutoPlayer([note(0, 20, 60, 0)]);
    const keys = new Set<number>();
    auto.update(0, keys, () => {});
    auto.update(80, keys, () => {});
    expect(keys.has(60)).toBe(true);
    auto.update(91, keys, () => {});
    expect(keys.has(60)).toBe(false);
  });

  it('lets go of everything when the run ends', () => {
    const auto = new AutoPlayer([note(0, 1000, 60, 0), note(0, 1000, 64, 1)]);
    const keys = new Set<number>([72]); // a key the player is holding stays down
    auto.update(0, keys, () => {});
    auto.releaseAll(keys);
    expect([...keys]).toEqual([72]);
  });
});
