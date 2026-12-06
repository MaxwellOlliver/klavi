import { describe, expect, it } from 'vitest';
import { COUNT_MS, countBeatProgress, countNumber } from './countdown';

describe('resume countdown', () => {
  it('counts 3, 2, 1 and then is over', () => {
    expect(countNumber(COUNT_MS)).toBe(3);
    expect(countNumber(2001)).toBe(3);
    expect(countNumber(2000)).toBe(2);
    expect(countNumber(1000)).toBe(1);
    expect(countNumber(1)).toBe(1);
    expect(countNumber(0)).toBe(0);
    expect(countNumber(-16)).toBe(0);
    expect(countNumber(Number.NaN)).toBe(0);
  });

  it('never shows more than its first number', () => {
    expect(countNumber(COUNT_MS + 500)).toBe(3);
    expect(countBeatProgress(COUNT_MS + 500)).toBe(0);
  });

  it('runs through each beat from 0 to 1', () => {
    expect(countBeatProgress(COUNT_MS)).toBe(0);
    expect(countBeatProgress(2500)).toBe(0.5);
    expect(countBeatProgress(2000)).toBe(0);
    expect(countBeatProgress(250)).toBe(0.75);
    expect(countBeatProgress(0)).toBe(1);
  });
});
