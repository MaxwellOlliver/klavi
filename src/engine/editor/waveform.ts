/** Min/max envelope of an audio file, for drawing its waveform at any zoom. */
export interface Peaks {
  sampleRate: number;
  samplesPerPeak: number;
  min: Float32Array;
  max: Float32Array;
}

export function computePeaks(channels: readonly Float32Array[], sampleRate: number, samplesPerPeak = 128): Peaks {
  const len = channels[0]?.length ?? 0;
  const count = Math.ceil(len / samplesPerPeak);
  const min = new Float32Array(count);
  const max = new Float32Array(count);
  for (let p = 0; p < count; p++) {
    let lo = 0;
    let hi = 0;
    const end = Math.min(len, (p + 1) * samplesPerPeak);
    for (const ch of channels) {
      for (let i = p * samplesPerPeak; i < end; i++) {
        const v = ch[i]!;
        if (v < lo) lo = v;
        else if (v > hi) hi = v;
      }
    }
    min[p] = lo;
    max[p] = hi;
  }
  return { sampleRate, samplesPerPeak, min, max };
}

/**
 * Lowest and highest sample between two times in the file (ms), written into
 * `out` so drawing a frame allocates nothing. [0, 0] outside the file.
 */
export function peakBetween(peaks: Peaks, fromMs: number, toMs: number, out: { lo: number; hi: number }): void {
  const perMs = peaks.sampleRate / 1000 / peaks.samplesPerPeak;
  const count = peaks.min.length;
  let i0 = Math.floor(fromMs * perMs);
  let i1 = Math.ceil(toMs * perMs);
  if (i1 <= i0) i1 = i0 + 1;
  i0 = Math.max(0, i0);
  i1 = Math.min(count, i1);
  let lo = 0;
  let hi = 0;
  for (let i = i0; i < i1; i++) {
    if (peaks.min[i]! < lo) lo = peaks.min[i]!;
    if (peaks.max[i]! > hi) hi = peaks.max[i]!;
  }
  out.lo = lo;
  out.hi = hi;
}
