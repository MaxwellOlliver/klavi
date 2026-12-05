import { describe, expect, it } from 'vitest';
import { DEFAULT_HAND_COLORS, handColors, readableNoteColor, rimColor } from './noteColors';

describe('handColors', () => {
  it("is Klavi's cyan and pink without map colours", () => {
    expect(handColors(undefined)).toEqual(DEFAULT_HAND_COLORS);
    expect(handColors(null)).toEqual(DEFAULT_HAND_COLORS);
  });

  it("gives the right hand the map's first colour and the left hand its second", () => {
    expect(handColors(['#22e8ff', '#ff2bd6'])).toEqual({ right: '#22e8ff', left: '#ff2bd6' });
    expect(handColors(['#FFD23B', '#ff7a2f'])).toEqual({ right: '#ffd23b', left: '#ff7a2f' });
  });
});

describe('readableNoteColor', () => {
  it('leaves colours that already read on black', () => {
    for (const c of ['#22e8ff', '#ff2bd6', '#8b5cff', '#c6ff3b']) expect(readableNoteColor(c)).toBe(c);
  });

  it('lifts dark colours and tones down near-white ones, keeping the hue', () => {
    expect(readableNoteColor('#4a4f6e')).toBe('#676d98'); // steel blue, lifted to half lightness
    expect(readableNoteColor('#000000')).toBe('#808080');
    expect(readableNoteColor('#ffffff')).toBe('#cccccc');
    expect(readableNoteColor('#200040')).toBe('#8000ff'); // a deep violet stays violet
  });
});

describe('rimColor', () => {
  it('is the colour most of the way to white', () => {
    expect(rimColor('#22e8ff')).toBe('#b6f7ff');
    expect(rimColor('#000000')).toBe('#ababab');
  });
});
