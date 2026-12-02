import { describe, expect, it } from 'vitest';
import { timeStretch } from './timeStretch';

const RATE = 44_100;

function sine(freq: number, seconds: number, amplitude = 0.5): Float32Array {
  const out = new Float32Array(Math.round(RATE * seconds));
  for (let i = 0; i < out.length; i++) out[i] = amplitude * Math.sin((2 * Math.PI * freq * i) / RATE);
  return out;
}

/** Frequency from upward zero crossings over the middle of the signal (skips the edges). */
function frequency(signal: Float32Array): number {
  const from = Math.floor(signal.length * 0.2);
  const to = Math.floor(signal.length * 0.8);
  let first = -1;
  let last = -1;
  let crossings = 0;
  for (let i = from + 1; i < to; i++) {
    if (signal[i - 1]! < 0 && signal[i]! >= 0) {
      if (first < 0) first = i;
      else crossings++;
      last = i;
    }
  }
  return (crossings * RATE) / (last - first);
}

const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, x) => sum + x * x, 0) / s.length);

describe('timeStretch', () => {
  it.each([1.5, 0.75, 1.1])('changes the length by 1/%s but keeps the pitch', (rate) => {
    const input = sine(440, 2);
    const [out] = timeStretch([input], RATE, rate);
    expect(out!.length / input.length).toBeCloseTo(1 / rate, 1);
    expect(frequency(out!)).toBeCloseTo(440, -1); // within ±5 Hz
    expect(rms(out!)).toBeCloseTo(rms(input), 1); // no cancellation at the splices
  });

  it('applies the same splices to every channel', () => {
    const left = sine(220, 1);
    const right = left.map((x) => -x);
    const [l, r] = timeStretch([left, right], RATE, 1.3);
    expect(l!.length).toBe(r!.length);
    for (let i = 0; i < l!.length; i += 997) expect(r![i]).toBeCloseTo(-l![i]!, 5);
  });

  it('copies at rate 1', () => {
    const input = sine(440, 0.1);
    const [out] = timeStretch([input], RATE, 1);
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
  });
});
