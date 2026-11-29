import { describe, expect, it } from 'vitest';
import { describeKeyboard, fitRange, followOctaveShift } from './keyRange';

const C2 = 36;
const C3 = 48;
const C4 = 60;
const C6 = 84;
const C7 = 96;
const KEYS_61 = { low: C2, high: C7 };

describe('describeKeyboard', () => {
  it('recognises standard sizes', () => {
    expect(describeKeyboard(KEYS_61)).toEqual({ keys: 61, standard: true, likely: null });
    expect(describeKeyboard({ low: 21, high: 108 })).toEqual({ keys: 88, standard: true, likely: null });
  });

  it('suggests the standard size when a key or two at the ends was missed', () => {
    expect(describeKeyboard({ low: C2 + 1, high: C7 })).toMatchObject({ keys: 60, standard: false, likely: 61 });
    expect(describeKeyboard({ low: 22, high: 107 })).toMatchObject({ keys: 86, likely: 88 });
  });

  it("doesn't guess when no standard size is close", () => {
    expect(describeKeyboard({ low: C2, high: C2 + 54 })).toMatchObject({ keys: 55, standard: false, likely: null });
  });
});

describe('fitRange', () => {
  it('fits when the part is inside the keyboard', () => {
    expect(fitRange({ low: C3, high: C6 }, KEYS_61)).toEqual({ kind: 'fits' });
    expect(fitRange(KEYS_61, KEYS_61)).toEqual({ kind: 'fits' });
  });

  it('suggests the smallest octave shift that lines them up', () => {
    // Part C1–C5 on a C2–C7 keyboard: one octave down.
    expect(fitRange({ low: C2 - 12, high: C4 + 12 }, KEYS_61)).toEqual({ kind: 'shift', octaves: -1 });
    // Part up to C8 on C2–C7: one octave up.
    expect(fitRange({ low: C4, high: C7 + 12 }, KEYS_61)).toEqual({ kind: 'shift', octaves: 1 });
    // A 49-key C2–C6 keyboard needs two octaves up for C4–C8.
    expect(fitRange({ low: C4, high: C7 + 12 }, { low: C2, high: C6 })).toEqual({ kind: 'shift', octaves: 2 });
  });

  it('reports a part wider than the keyboard', () => {
    expect(fitRange({ low: C2 - 1, high: C7 }, KEYS_61)).toEqual({ kind: 'too-wide' });
  });

  it('reports a part no whole-octave shift can line up', () => {
    // 58 keys from A1: needs the keyboard 3 semitones lower, which no octave shift gives.
    expect(fitRange({ low: C2 - 3, high: C2 - 3 + 57 }, KEYS_61)).toEqual({ kind: 'misaligned' });
  });
});

describe('followOctaveShift', () => {
  it('keeps the current shift while notes fit', () => {
    expect(followOctaveShift(KEYS_61, 0, C4)).toBe(0);
    expect(followOctaveShift(KEYS_61, -1, C2 - 5)).toBe(-1);
    // Inside both the shifted and the unshifted range: no reason to change.
    expect(followOctaveShift(KEYS_61, -1, C4)).toBe(-1);
  });

  it('follows notes below or above the measured range', () => {
    expect(followOctaveShift(KEYS_61, 0, C2 - 1)).toBe(-1);
    expect(followOctaveShift(KEYS_61, 0, C7 + 12)).toBe(1);
    expect(followOctaveShift({ low: C3, high: C3 + 24 }, 0, C3 - 20)).toBe(-2);
  });

  it('returns to no shift when a note only fits unshifted', () => {
    expect(followOctaveShift(KEYS_61, -1, C7)).toBe(0);
  });
});
