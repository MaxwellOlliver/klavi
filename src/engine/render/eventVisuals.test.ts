import { describe, expect, it } from 'vitest';
import { burstFor, easeMix, ghostAlpha, glintAmount, ribbonFade, ribbonHeight, ribbonRise, sheenPhase, sparkAngle, timeLeft, yOfTime } from './eventVisuals';

describe('easeMix', () => {
  it('moves towards the target, faster with more time, and lands on it', () => {
    const a = easeMix(0, 1, 16);
    const b = easeMix(0, 1, 100);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(easeMix(0.999, 1, 16)).toBe(1);
    expect(easeMix(0.5, 0, 0)).toBe(0.5);
  });

  it('is frame-rate independent', () => {
    let twoSteps = easeMix(0, 1, 50);
    twoSteps = easeMix(twoSteps, 1, 50);
    expect(twoSteps).toBeCloseTo(easeMix(0, 1, 100), 6);
  });
});

describe('timeLeft', () => {
  it('runs from 1 at the start to 0 at the end, clamped', () => {
    expect(timeLeft(1000, 3000, 1000)).toBe(1);
    expect(timeLeft(1000, 3000, 2500)).toBeCloseTo(0.25);
    expect(timeLeft(1000, 3000, 4000)).toBe(0);
    expect(timeLeft(1000, 3000, 0)).toBe(1);
    expect(timeLeft(1000, 1000, 1000)).toBe(0);
  });
});

describe('yOfTime', () => {
  it('puts now on the hit line and later times above it', () => {
    expect(yOfTime(5000, 5000, 600, 0.25)).toBe(600);
    expect(yOfTime(6000, 5000, 600, 0.25)).toBe(350);
  });
});

describe('note effects', () => {
  it('breathes ghost notes around their base opacity', () => {
    for (let t = 0; t < 4000; t += 250) {
      const a = ghostAlpha(0.3, t, 1);
      expect(a).toBeGreaterThanOrEqual(0.3 * 0.75 - 1e-9);
      expect(a).toBeLessThanOrEqual(0.3 * 1.25 + 1e-9);
    }
  });

  it('keeps the sheen inside the note and the glint between 0 and 1', () => {
    for (let t = -5000; t < 5000; t += 333) {
      const p = sheenPhase(t, 7);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(1);
      const g = glintAmount(t, 3);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
    }
  });

  it('throws the biggest burst on Perfect and none on Meh or a miss', () => {
    expect(burstFor('perfect').sparks).toBeGreaterThan(burstFor('great').sparks);
    expect(burstFor('great').sparks).toBeGreaterThan(burstFor('good').sparks);
    expect(burstFor('good').flare).toBe(false);
    expect(burstFor('meh')).toEqual({ sparks: 0, ring: 0, flare: false });
    expect(burstFor('miss').sparks).toBe(0);
  });

  it('fans sparks evenly across ±75°', () => {
    expect(sparkAngle(0, 5)).toBeCloseTo((-75 * Math.PI) / 180);
    expect(sparkAngle(2, 5)).toBeCloseTo(0);
    expect(sparkAngle(4, 5)).toBeCloseTo((75 * Math.PI) / 180);
    expect(sparkAngle(0, 1)).toBe(0);
  });

  it('grows a held ribbon up to a limit, then floats it up and fades it once let go', () => {
    expect(ribbonHeight(0, 170)).toBe(24);
    expect(ribbonHeight(500, 170)).toBeCloseTo(94);
    expect(ribbonHeight(60_000, 170)).toBe(170);
    expect(ribbonRise(0)).toBe(0);
    expect(ribbonFade(0)).toBe(1);
    expect(ribbonRise(1200)).toBeGreaterThan(0);
    expect(ribbonFade(1200)).toBeCloseTo(0.5);
    expect(ribbonFade(10_000)).toBe(0);
  });
});
