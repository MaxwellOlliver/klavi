import { describe, expect, it } from 'vitest';
import { RangeSetup } from './RangeSetup';

const PIANO = 'Roland|FP-30X';
const OTHER = 'Akai|MPK mini';

const tap = (setup: RangeSetup, note: number, device = PIANO) => {
  setup.noteOn(note, device);
  setup.noteOff(note);
};

describe('RangeSetup', () => {
  it('measures lowest then highest key, confirming each with a second press', () => {
    const changes: string[] = [];
    const setup = new RangeSetup(null, true, (s) => changes.push(s.step));
    tap(setup, 21);
    expect(setup.state).toMatchObject({ step: 'low', candidate: 21, device: PIANO });
    tap(setup, 21);
    expect(setup.state).toMatchObject({ step: 'high', low: 21, candidate: null });
    tap(setup, 108);
    tap(setup, 108);
    expect(setup.state).toMatchObject({ step: 'review', low: 21, high: 108 });
    expect(setup.result()).toEqual({ device: PIANO, range: { low: 21, high: 108 } });
    expect(changes.at(-1)).toBe('review');
  });

  it('confirms through confirm() too', () => {
    const setup = new RangeSetup(null, false);
    tap(setup, 36);
    setup.confirm();
    tap(setup, 96);
    setup.confirm();
    expect(setup.result()?.range).toEqual({ low: 36, high: 96 });
  });

  it('replaces the candidate when a different key is pressed', () => {
    const setup = new RangeSetup(null, false);
    tap(setup, 38);
    tap(setup, 36);
    expect(setup.state.candidate).toBe(36);
    expect(setup.state.step).toBe('low');
  });

  it('takes the outermost key of keys pressed together', () => {
    const setup = new RangeSetup(null, false);
    setup.noteOn(23, PIANO);
    setup.noteOn(21, PIANO); // palm on the bottom keys
    setup.noteOn(24, PIANO);
    expect(setup.state.candidate).toBe(21);
    [23, 21, 24].forEach((n) => setup.noteOff(n));
    setup.confirm();

    setup.noteOn(107, PIANO);
    setup.noteOn(108, PIANO);
    expect(setup.state.candidate).toBe(108);
  });

  it("doesn't confirm on a repeat while other keys are still held", () => {
    const setup = new RangeSetup(null, false);
    tap(setup, 21);
    setup.noteOn(22, PIANO);
    setup.noteOn(21, PIANO);
    expect(setup.state.step).toBe('low');
    expect(setup.state.candidate).toBe(21);
  });

  it('rejects a highest key that is not well above the lowest', () => {
    const setup = new RangeSetup(null, false);
    tap(setup, 36);
    setup.confirm();
    tap(setup, 30);
    expect(setup.state).toMatchObject({ candidate: null, problem: 'not-above-low' });
    tap(setup, 40);
    expect(setup.state).toMatchObject({ candidate: null, problem: 'under-an-octave' });
    tap(setup, 47); // 12 keys: just enough
    expect(setup.state).toMatchObject({ candidate: 47, problem: null });
  });

  it('ignores other devices once one is chosen', () => {
    const setup = new RangeSetup(null, false);
    tap(setup, 36);
    tap(setup, 60, OTHER);
    expect(setup.state).toMatchObject({ candidate: 36, device: PIANO, problem: 'other-device' });

    const fixed = new RangeSetup(OTHER, false);
    tap(fixed, 36);
    expect(fixed.state).toMatchObject({ candidate: null, problem: 'other-device' });
  });

  it('forgets the device on retry in the first step, so another keyboard can be measured', () => {
    const setup = new RangeSetup(null, false);
    tap(setup, 36);
    setup.retry();
    expect(setup.state).toMatchObject({ candidate: null, device: null });
    tap(setup, 48, OTHER);
    expect(setup.state).toMatchObject({ candidate: 48, device: OTHER });
  });

  it('goes back with the previous answer as the candidate', () => {
    const setup = new RangeSetup(null, false);
    tap(setup, 36);
    setup.confirm();
    tap(setup, 96);
    setup.confirm();
    setup.back();
    expect(setup.state).toMatchObject({ step: 'high', high: null, candidate: 96 });
    setup.back();
    expect(setup.state).toMatchObject({ step: 'low', low: null, candidate: 36 });
    expect(setup.result()).toBeNull();
  });

  it('ignores notes on the review step and restarts from scratch', () => {
    const setup = new RangeSetup(null, true);
    tap(setup, 36);
    setup.confirm();
    tap(setup, 96);
    setup.confirm();
    tap(setup, 50);
    expect(setup.state).toMatchObject({ step: 'review', low: 36, high: 96 });
    setup.restart();
    expect(setup.state).toMatchObject({ step: 'low', low: null, high: null, device: null, firstTime: true });
  });
});
