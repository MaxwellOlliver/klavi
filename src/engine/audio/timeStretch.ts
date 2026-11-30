/**
 * Changes how long audio lasts without changing its pitch, so a song sped up
 * or slowed down stays in tune with the piano.
 *
 * Time-domain overlap-add with a waveform-similarity search (the WSOLA family,
 * like SoundTouch's TDStretch): the input is cut into short sequences that are
 * laid down `hop` samples apart in the output, but read from `hop × rate`
 * apart in the input. Before each splice, the next sequence's start is nudged
 * (within ±seek/2) to where it best lines up with the natural continuation of
 * the last one, then the two are cross-faded, so waveforms don't cancel out.
 *
 * Pure and synchronous: run it in a worker for whole songs.
 */

export interface StretchOptions {
  /** Length of each spliced sequence. Longer = smoother for music, shorter = tighter transients. */
  sequenceMs?: number;
  /** Width of the similarity search around the nominal position. */
  seekMs?: number;
  /** Cross-fade length at each splice. */
  overlapMs?: number;
}

/** The search runs on a mono signal decimated by this, then refines at full rate. */
const DECIMATE = 4;

/**
 * Returns new channel data lasting about `input length / rate`. rate > 1 is
 * faster (shorter); 1 returns copies.
 */
export function timeStretch(
  channels: readonly Float32Array[],
  sampleRate: number,
  rate: number,
  { sequenceMs = 60, seekMs = 20, overlapMs = 10 }: StretchOptions = {},
): Float32Array[] {
  if (!(rate > 0)) throw new RangeError(`rate must be positive, got ${rate}`);
  const len = channels[0]?.length ?? 0;
  if (rate === 1 || len === 0) return channels.map((c) => c.slice());

  const overlap = Math.max(8, Math.round((sampleRate * overlapMs) / 1000));
  const seq = Math.max(overlap * 2, Math.round((sampleRate * sequenceMs) / 1000));
  const halfSeek = Math.max(DECIMATE, Math.round((sampleRate * seekMs) / 2000));
  const hop = seq - overlap; // output samples written per splice

  if (len < seq + halfSeek * 2) return channels.map((c) => resampleLength(c, Math.round(len / rate)));

  const mono = mixToMono(channels);
  const coarse = decimate(mono, DECIMATE);
  const fade = fadeIn(overlap);

  const outCap = Math.ceil(len / rate) + seq * 2;
  const out = channels.map(() => new Float32Array(outCap));

  // The first sequence is copied as is.
  for (let c = 0; c < channels.length; c++) out[c]!.set(channels[c]!.subarray(0, hop), 0);
  let outPos = hop;
  /** Where the samples that would naturally follow the output so far start, in the input. */
  let tail = hop;

  for (let k = 1; ; k++) {
    const nominal = Math.round(k * hop * rate);
    const lo = Math.max(0, nominal - halfSeek);
    const hi = Math.min(len - seq, nominal + halfSeek);
    if (hi < lo || tail + overlap > len) break;

    const best = bestMatch(mono, coarse, tail, lo, hi, overlap);

    for (let c = 0; c < channels.length; c++) {
      const src = channels[c]!;
      const dst = out[c]!;
      for (let i = 0; i < overlap; i++) {
        const w = fade[i]!;
        dst[outPos + i] = src[tail + i]! * (1 - w) + src[best + i]! * w;
      }
      dst.set(src.subarray(best + overlap, best + hop), outPos + overlap);
    }
    outPos += hop;
    tail = best + hop;
  }

  // Whatever's left after the last splice plays through as is.
  const rest = Math.max(0, Math.min(len - tail, outCap - outPos));
  for (let c = 0; c < channels.length; c++) out[c]!.set(channels[c]!.subarray(tail, tail + rest), outPos);
  outPos += rest;
  return out.map((c) => c.slice(0, outPos));
}

/**
 * The start in [lo, hi] whose next `overlap` samples best match those at
 * `template`: normalised cross-correlation, searched coarsely on the decimated
 * signal and refined at full rate.
 */
function bestMatch(mono: Float32Array, coarse: Float32Array, template: number, lo: number, hi: number, overlap: number): number {
  const cTemplate = Math.floor(template / DECIMATE);
  const cLen = Math.max(1, Math.floor(overlap / DECIMATE));
  const cLo = Math.ceil(lo / DECIMATE);
  const cHi = Math.floor(hi / DECIMATE);
  let bestPos = Math.min(Math.max(template, lo), hi);
  let bestScore = -Infinity;
  for (let p = cLo; p <= cHi; p++) {
    const score = correlation(coarse, cTemplate, p, cLen);
    if (score > bestScore) {
      bestScore = score;
      bestPos = p * DECIMATE;
    }
  }
  const fineLo = Math.max(lo, bestPos - DECIMATE);
  const fineHi = Math.min(hi, bestPos + DECIMATE);
  bestScore = -Infinity;
  let fineBest = bestPos;
  for (let p = fineLo; p <= fineHi; p++) {
    const score = correlation(mono, template, p, overlap);
    if (score > bestScore) {
      bestScore = score;
      fineBest = p;
    }
  }
  return fineBest;
}

function correlation(signal: Float32Array, a: number, b: number, n: number): number {
  let dot = 0;
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const y = signal[b + i]!;
    dot += signal[a + i]! * y;
    energy += y * y;
  }
  return dot / Math.sqrt(energy + 1e-9);
}

function mixToMono(channels: readonly Float32Array[]): Float32Array {
  const len = channels[0]!.length;
  if (channels.length === 1) return channels[0]!;
  const mono = new Float32Array(len);
  for (const ch of channels) for (let i = 0; i < len; i++) mono[i] += ch[i]!;
  const scale = 1 / channels.length;
  for (let i = 0; i < len; i++) mono[i] *= scale;
  return mono;
}

/** Box-filtered decimation: averaging keeps the coarse search from locking onto aliased highs. */
function decimate(signal: Float32Array, factor: number): Float32Array {
  const out = new Float32Array(Math.floor(signal.length / factor));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let j = 0; j < factor; j++) sum += signal[i * factor + j]!;
    out[i] = sum / factor;
  }
  return out;
}

/** Raised-cosine fade-in, 0 → 1. */
function fadeIn(n: number): Float32Array {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / n);
  return w;
}

/** Too short to splice: plain linear resampling (changes pitch, but it's only a few ms). */
function resampleLength(src: Float32Array, length: number): Float32Array {
  const out = new Float32Array(Math.max(0, length));
  const scale = src.length / Math.max(1, length);
  for (let i = 0; i < out.length; i++) {
    const x = i * scale;
    const i0 = Math.floor(x);
    const t = x - i0;
    out[i] = (src[i0] ?? 0) * (1 - t) + (src[Math.min(src.length - 1, i0 + 1)] ?? 0) * t;
  }
  return out;
}
