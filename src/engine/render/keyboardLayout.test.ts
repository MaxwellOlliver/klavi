import { describe, expect, it } from 'vitest';
import { displayRange, isBlackKey, keyboardDisplayRange, layoutKeyboard } from './keyboardLayout';

describe('keyboard layout', () => {
  it('widens a range to whole octaves of at least two octaves', () => {
    expect(displayRange({ low: 62, high: 67 })).toEqual({ low: 48, high: 71 });
    expect(displayRange({ low: 50, high: 81 })).toEqual({ low: 48, high: 83 });
  });

  it('clamps to an 88-key piano', () => {
    expect(displayRange({ low: 21, high: 108 })).toEqual({ low: 21, high: 108 });
  });

  it('lays white keys edge to edge and centres black keys on the boundary', () => {
    const layout = layoutKeyboard(60, 71, 700); // one octave: 7 white keys of 100 px
    expect(layout.whiteWidth).toBe(100);
    expect(layout.keys.get(62)).toMatchObject({ x: 100, width: 100, black: false });
    expect(layout.keys.get(61)).toMatchObject({ x: 100 - 30, width: 60, black: true });
    expect(isBlackKey(61)).toBe(true);
    expect(isBlackKey(64)).toBe(false);
  });

  it("shows exactly the player's keyboard when the part fits on it", () => {
    expect(keyboardDisplayRange({ low: 36, high: 96 }, { low: 62, high: 81 })).toEqual({ low: 36, high: 96 }); // 61 keys
    expect(keyboardDisplayRange({ low: 21, high: 108 }, null)).toEqual({ low: 21, high: 108 }); // 88 keys
    expect(keyboardDisplayRange({ low: 28, high: 103 }, null)).toEqual({ low: 28, high: 103 }); // 76 keys, E1–G7
  });

  it('widens to notes the keyboard is missing, ending on white keys', () => {
    expect(keyboardDisplayRange({ low: 48, high: 72 }, { low: 50, high: 81 })).toEqual({ low: 48, high: 81 });
    expect(keyboardDisplayRange({ low: 48, high: 72 }, { low: 46, high: 70 })).toEqual({ low: 45, high: 72 }); // A♯2 → A2
  });
});
