import { describe, expect, it } from 'vitest';
import { colorsFor, editedLabel, hueFor, tileFor } from './tiles';

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const MIN = 60_000;

describe('editedLabel', () => {
  it('counts minutes, hours and days', () => {
    expect(editedLabel(NOW - 20_000, NOW)).toBe('Edited just now');
    expect(editedLabel(NOW - MIN, NOW)).toBe('Edited 1 minute ago');
    expect(editedLabel(NOW - 5 * MIN, NOW)).toBe('Edited 5 minutes ago');
    expect(editedLabel(NOW - 120 * MIN, NOW)).toBe('Edited 2 hours ago');
    expect(editedLabel(NOW - 26 * 60 * MIN, NOW)).toBe('Edited yesterday');
    expect(editedLabel(NOW - 3 * 24 * 60 * MIN, NOW)).toBe('Edited 3 days ago');
    expect(editedLabel(NOW - 9 * 24 * 60 * MIN, NOW)).toBe('Edited last week');
  });

  it('gives a date for older edits', () => {
    expect(editedLabel(NOW - 30 * 24 * 60 * MIN, NOW)).toMatch(/^Edited on /);
  });

  it('treats a clock that ran backwards as just now', () => {
    expect(editedLabel(NOW + 5 * MIN, NOW)).toBe('Edited just now');
  });
});

describe('hueFor', () => {
  it('is steady and stays in the neon range', () => {
    expect(hueFor('song:abc')).toBe(hueFor('song:abc'));
    for (const id of ['a', 'bundled:bach-bwv846', 'studio', crypto.randomUUID()]) {
      const hue = hueFor(id);
      expect(hue).toBeGreaterThanOrEqual(160);
      expect(hue).toBeLessThan(350);
    }
  });
});

describe('tileFor', () => {
  it('shows the cover, else a gradient in the map colours, else one in a hue from the id', () => {
    const cover = 'data:image/png;base64,AAAA';
    expect(tileFor('a', { cover, colors: ['#22e8ff', '#ff2bd6'] })).toBe(`url("${cover}")`);
    expect(tileFor('a', { colors: ['#22e8ff', '#ff2bd6'] })).toBe('linear-gradient(135deg, #22e8ff, #ff2bd6)');
    const hue = hueFor('a');
    expect(tileFor('a')).toBe(`linear-gradient(135deg, hsl(${hue} 100% 62%), hsl(${(hue + 50) % 360} 100% 52%))`);
    expect(colorsFor('a', ['#111111', '#222222'])).toEqual(['#111111', '#222222']);
  });
});
