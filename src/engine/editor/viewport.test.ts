import { describe, expect, it } from 'vitest';
import { AUDIO_HEIGHT, EVENTS_TOP, KEYS_WIDTH, LEAD_MS, PEDAL_TOP, RULER_HEIGHT, Viewport } from './viewport';

function viewport(): Viewport {
  const vp = new Viewport();
  vp.setSize(1000, 700);
  return vp;
}

describe('Viewport', () => {
  it('maps time to x and back', () => {
    const vp = viewport();
    vp.scrollMs = 1000;
    vp.pxPerMs = 0.5;
    expect(vp.xOf(1000)).toBe(KEYS_WIDTH);
    expect(vp.msAt(vp.xOf(1234))).toBeCloseTo(1234);
  });

  it('maps rows to pitches, C8 at the top', () => {
    const vp = viewport();
    vp.scrollY = 0;
    expect(vp.noteAt(vp.notesTop)).toBe(108);
    for (const n of [21, 60, 61, 107]) {
      vp.scrollY = (108 - n) * vp.rowHeight - 100; // bring it on screen
      vp.clamp();
      expect(vp.noteAt(vp.rowTop(n) + 1)).toBe(n);
      expect(vp.noteAt(vp.rowTop(n) + vp.rowHeight - 1)).toBe(n);
    }
  });

  it('stacks ruler, audio, pedal, events and notes, with labels on the left', () => {
    const vp = viewport();
    const at = (y: number) => [vp.region(KEYS_WIDTH - 1, y), vp.region(KEYS_WIDTH + 1, y)];
    expect(at(0)).toEqual(['corner', 'ruler']);
    expect(at(RULER_HEIGHT)).toEqual(['audio-label', 'audio']);
    expect(at(RULER_HEIGHT + AUDIO_HEIGHT - 1)).toEqual(['audio-label', 'audio']);
    expect(at(PEDAL_TOP)).toEqual(['pedal-label', 'pedal']);
    expect(at(EVENTS_TOP - 1)).toEqual(['pedal-label', 'pedal']);
    expect(at(EVENTS_TOP)).toEqual(['events-label', 'events']);
    expect(at(vp.notesTop - 1)).toEqual(['events-label', 'events']);
    expect(at(vp.notesTop)).toEqual(['keys', 'notes']);
  });

  it('zooms around the pointer', () => {
    const vp = viewport();
    vp.scrollMs = 0;
    const x = 400;
    const before = vp.msAt(x);
    vp.zoomAt(2, x);
    expect(vp.msAt(x)).toBeCloseTo(before);
    vp.zoomRowsAt(1.5, 300);
    expect(vp.rowHeight).toBe(21);
  });

  it('keeps scrolling inside the song and the piano', () => {
    const vp = viewport();
    vp.scrollBy(-1e6, -1e6);
    expect(vp.scrollMs).toBe(-LEAD_MS);
    expect(vp.scrollY).toBe(0);
    vp.scrollBy(0, 1e6);
    expect(vp.noteAt(vp.height - 1)).toBe(21);
  });

  it('pages forward to follow the playhead', () => {
    const vp = viewport();
    vp.scrollMs = 0;
    const visible = vp.gridWidth / vp.pxPerMs;
    vp.follow(visible * 0.5);
    expect(vp.scrollMs).toBe(0);
    vp.follow(visible * 0.95);
    expect(vp.scrollMs).toBeCloseTo(visible * 0.83);
  });
});
