import { describe, expect, it } from 'vitest';
import { POPUP_LIFE_MS, pickLevel, popupPose, type PopupPose, type PopupSlot } from './judgmentPopup';

const pose = (): PopupPose => ({ rise: 0, dx: 0, alpha: 0, scale: 0, rotation: 0 });

describe('popupPose', () => {
  it('throws a hit up to its apex and lets it fall back', () => {
    const p = pose();
    expect(popupPose(0, 80, 0, false, p).rise).toBe(0);
    const rising = popupPose(100, 80, 0, false, p).rise;
    const apex = popupPose(260, 80, 0, false, p).rise;
    const falling = popupPose(420, 80, 0, false, p).rise;
    expect(apex).toBeCloseTo(80);
    expect(rising).toBeGreaterThan(0);
    expect(rising).toBeLessThan(apex);
    expect(falling).toBeLessThan(apex);
    expect(popupPose(520, 80, 0, false, p).rise).toBeCloseTo(0); // back where it started
  });

  it('has mostly faded by the time a hit falls back to where it started', () => {
    expect(popupPose(520, 80, 0, false, pose()).alpha).toBeLessThan(0.25);
  });

  it('only hops a miss a little', () => {
    const p = pose();
    let highest = 0;
    for (let t = 0; t <= POPUP_LIFE_MS; t += 10) highest = Math.max(highest, popupPose(t, 80, 0, true, p).rise);
    expect(highest).toBeLessThan(80 * 0.5);
    expect(popupPose(POPUP_LIFE_MS, 80, 0, true, p).rise).toBeLessThan(0); // dropped below the key
  });

  it('is fully visible, then fades out by the end of its life', () => {
    const p = pose();
    expect(popupPose(200, 80, 0, false, p).alpha).toBe(1);
    expect(popupPose(POPUP_LIFE_MS, 80, 0, false, p).alpha).toBe(0);
    expect(popupPose(POPUP_LIFE_MS + 100, 80, 0, false, p).alpha).toBe(0);
  });

  it('drifts and tilts the way drift points', () => {
    const p = pose();
    popupPose(400, 80, -1, false, p);
    expect(p.dx).toBeLessThan(0);
    expect(p.rotation).toBeLessThan(0);
    popupPose(400, 80, 0, false, p);
    expect(p.dx).toBe(0);
    expect(p.rotation).toBe(0);
  });
});

describe('pickLevel', () => {
  const slot = (x: number, level: number, bornMs: number, active = true): PopupSlot => ({ active, bornMs, x, halfWidth: 30, level });

  it('uses the bottom level when nothing is nearby', () => {
    expect(pickLevel([], 1000, 100, 30)).toBe(0);
    expect(pickLevel([slot(300, 0, 1000)], 1000, 100, 30)).toBe(0);
  });

  it('stacks overlapping notes of a chord on separate levels', () => {
    const slots = [slot(100, 0, 1000)];
    expect(pickLevel(slots, 1010, 140, 30)).toBe(1);
    slots.push(slot(140, 1, 1010));
    expect(pickLevel(slots, 1020, 120, 30)).toBe(2);
  });

  it('avoids a label still in the air, so they never cross mid-arc', () => {
    expect(pickLevel([slot(100, 0, 1000)], 1300, 110, 30)).toBe(1);
  });

  it('ignores expired and inactive labels', () => {
    expect(pickLevel([slot(100, 0, 1000)], 1000 + POPUP_LIFE_MS, 110, 30)).toBe(0);
    expect(pickLevel([slot(100, 0, 1000, false)], 1000, 110, 30)).toBe(0);
  });

  it('caps the stack height', () => {
    const slots = [0, 1, 2, 3].map((level) => slot(100, level, 1000));
    expect(pickLevel(slots, 1000, 100, 30)).toBe(3);
  });
});
