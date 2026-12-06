import { describe, expect, it } from 'vitest';
import { countsInOnResume, FULL_HEALTH, healthAfter, isFailed, isPlayMode, waitsAtChords } from './modes';

describe('play modes', () => {
  it('knows its modes', () => {
    expect(isPlayMode('survival')).toBe(true);
    expect(isPlayMode('wait')).toBe(false);
    expect(isPlayMode(undefined)).toBe(false);
  });

  it('waits at chords only in practice', () => {
    expect(waitsAtChords('practice')).toBe(true);
    expect(waitsAtChords('normal')).toBe(false);
    expect(waitsAtChords('survival')).toBe(false);
    expect(waitsAtChords('auto')).toBe(false);
  });

  it('counts in after a pause only in scored runs', () => {
    expect(countsInOnResume('normal')).toBe(true);
    expect(countsInOnResume('survival')).toBe(true);
    expect(countsInOnResume('practice')).toBe(false);
    expect(countsInOnResume('auto')).toBe(false);
  });
});

describe('survival health', () => {
  it('drains on misses and poor hits, refills on good ones', () => {
    expect(healthAfter(0.5, 'miss')).toBeCloseTo(0.38);
    expect(healthAfter(0.5, 'meh')).toBeCloseTo(0.46);
    expect(healthAfter(0.5, 'good')).toBeCloseTo(0.49);
    expect(healthAfter(0.5, 'great')).toBeCloseTo(0.51);
    expect(healthAfter(0.5, 'perfect')).toBeCloseTo(0.52);
  });

  it('stays within empty and full', () => {
    expect(healthAfter(FULL_HEALTH, 'perfect')).toBe(FULL_HEALTH);
    expect(healthAfter(0.05, 'miss')).toBe(0);
  });

  it('fails after nine misses in a row from full health, not eight', () => {
    let health = FULL_HEALTH;
    for (let i = 0; i < 8; i++) health = healthAfter(health, 'miss');
    expect(isFailed(health)).toBe(false);
    health = healthAfter(health, 'miss');
    expect(isFailed(health)).toBe(true);
  });
});
