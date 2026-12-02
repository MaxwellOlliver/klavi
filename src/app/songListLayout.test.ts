import { describe, expect, it } from 'vitest';
import { LIST_METRICS, songListLayout } from './songListLayout';

const { pitch, gap, row, pad } = LIST_METRICS;
const HEIGHT = 560;

describe('songListLayout', () => {
  it('puts a single song at the top', () => {
    const layout = songListLayout(1, 0, HEIGHT);
    expect(layout.tops).toEqual([pad + gap]);
    expect(layout).toMatchObject({ moreAbove: false, moreBelow: false });
  });

  it('lays a short list out from the top whichever song is selected', () => {
    const layout = songListLayout(3, 2, HEIGHT);
    expect(layout.tops).toEqual([pad, pad + pitch, pad + 2 * pitch + gap]);
    expect(layout).toMatchObject({ moreAbove: false, moreBelow: false });
  });

  it('centres the selected song in a long list', () => {
    const layout = songListLayout(40, 20, HEIGHT);
    const middle = layout.tops[20]! + row / 2;
    expect(middle).toBeCloseTo(HEIGHT / 2);
    expect(layout).toMatchObject({ moreAbove: true, moreBelow: true });
  });

  it('stops at the first song instead of leaving room above it', () => {
    const layout = songListLayout(40, 1, HEIGHT);
    expect(layout.tops[0]).toBe(pad);
    expect(layout).toMatchObject({ moreAbove: false, moreBelow: true });
  });

  it('stops at the last song instead of leaving room below it', () => {
    const layout = songListLayout(40, 39, HEIGHT);
    const lastBottom = layout.tops[39]! + row + gap + pad;
    expect(lastBottom).toBeCloseTo(HEIGHT);
    expect(layout).toMatchObject({ moreAbove: true, moreBelow: false });
  });

  it('copes with no songs and no selection', () => {
    expect(songListLayout(0, -1, HEIGHT)).toEqual({ tops: [], moreAbove: false, moreBelow: false });
    expect(songListLayout(2, -1, HEIGHT).tops).toEqual([pad, pad + pitch]);
  });
});
