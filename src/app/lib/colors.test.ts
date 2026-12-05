import { describe, expect, it } from 'vitest';
import { isMapColors } from '@/engine/map/validate';
import { gradientFrom, gradientTo, hslHex, hueName, hueOf, MAP_COLOR_PRESETS, sameColors } from './colors';

describe('map colour helpers', () => {
  it('reads the hue of a hex colour', () => {
    expect(hueOf('#ff0000')).toBe(0);
    expect(hueOf('#00ff00')).toBe(120);
    expect(hueOf('#0000ff')).toBe(240);
    expect(hueOf('#22e8ff')).toBe(186);
    expect(hueOf('#808080')).toBe(0);
  });

  it('makes hex colours from a hue that keep it', () => {
    expect(hslHex(0, 50)).toBe('#ff0000');
    expect(hslHex(240, 50)).toBe('#0000ff');
    for (const hue of [0, 37, 120, 186, 275, 359]) {
      expect(Math.abs(hueOf(gradientFrom(hue)) - hue)).toBeLessThanOrEqual(1);
      expect(Math.abs(hueOf(gradientTo(hue)) - hue)).toBeLessThanOrEqual(1);
    }
  });

  it('names hues', () => {
    expect(hueName(0)).toBe('Red');
    expect(hueName(186)).toBe('Cyan');
    expect(hueName(260)).toBe('Violet');
    expect(hueName(350)).toBe('Red');
    expect(hueName(-10)).toBe('Red');
  });

  it('has presets the map format accepts, all different', () => {
    for (const p of MAP_COLOR_PRESETS) expect(isMapColors(p.colors)).toBe(true);
    const keys = new Set(MAP_COLOR_PRESETS.map((p) => p.colors.join()));
    expect(keys.size).toBe(MAP_COLOR_PRESETS.length);
    expect(sameColors(['#000000', '#111111'], ['#000000', '#111111'])).toBe(true);
    expect(sameColors(undefined, ['#000000', '#111111'])).toBe(false);
    expect(sameColors(undefined, undefined)).toBe(true);
  });
});
