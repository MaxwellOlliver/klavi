import type { StretchRequest, StretchResponse } from '../audio/stretch.worker';
import { computePeaks, type Peaks } from './waveform';

/**
 * Runs time-stretching in a worker, one job at a time. A whole song takes a
 * few hundred ms, which would otherwise freeze the editor.
 */
export class Stretcher {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly waiting = new Map<number, { resolve: (c: Float32Array[]) => void; reject: (e: Error) => void }>();

  stretch(buffer: AudioBuffer, rate: number): Promise<AudioBuffer> {
    const worker = (this.worker ??= this.createWorker());
    const id = this.nextId++;
    const channels: Float32Array[] = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c).slice());
    return new Promise<Float32Array[]>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      const request: StretchRequest = { id, channels, sampleRate: buffer.sampleRate, rate };
      worker.postMessage(request, channels.map((c) => c.buffer as ArrayBuffer));
    }).then((out) => {
      const result = new AudioBuffer({ length: Math.max(1, out[0]?.length ?? 1), numberOfChannels: out.length, sampleRate: buffer.sampleRate });
      out.forEach((data, c) => result.copyToChannel(data as Float32Array<ArrayBuffer>, c));
      return result;
    });
  }

  dispose(): void {
    this.failAll(new Error('Stretcher disposed'));
  }

  /** Stop the worker and reject every job in it. */
  private failAll(error: Error): void {
    this.worker?.terminate();
    this.worker = null;
    for (const { reject } of this.waiting.values()) reject(error);
    this.waiting.clear();
  }

  private createWorker(): Worker {
    const worker = new Worker(new URL('../audio/stretch.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<StretchResponse>) => {
      const job = this.waiting.get(e.data.id);
      if (!job) return;
      this.waiting.delete(e.data.id);
      if (e.data.channels) job.resolve(e.data.channels);
      else job.reject(new Error(e.data.error ?? 'Stretching failed'));
    };
    // A crashed worker never answers: fail its jobs rather than leave callers waiting (the next job starts a new worker).
    worker.onerror = (e: ErrorEvent) => {
      e.preventDefault();
      this.failAll(new Error(e.message || 'Stretching failed'));
    };
    return worker;
  }
}

const rateKey = (rate: number) => Math.round(rate * 1000);

/**
 * The speed the copy for `rate` is actually rendered at: speeds are rounded
 * to 0.001 so nearby speeds share a copy. Players make up the difference with
 * the node's playbackRate (see clipPlayback).
 */
export const renderedRate = (rate: number): number => rateKey(rate) / 1000;

/** A decoded audio file, as the editor hands it to the game. */
export interface DecodedAudio {
  fileName: string;
  blob: Blob;
  buffer: AudioBuffer;
}

/**
 * A decoded audio file: its samples, waveform envelope and stretched copies
 * (one per speed in use, rendered on demand).
 */
export class AudioSource {
  readonly durationMs: number;
  private peaksCache: Peaks | null = null;
  private readonly stretched = new Map<number, AudioBuffer>();
  private readonly pending = new Map<number, Promise<AudioBuffer>>();
  /** Speeds whose rendering failed. Not retried: every reschedule would start another doomed job. */
  private readonly failed = new Set<number>();

  constructor(
    readonly id: number,
    readonly fileName: string,
    /** The original file, kept for saving the draft. */
    readonly blob: Blob,
    readonly buffer: AudioBuffer,
    private readonly stretcher: Stretcher,
    /** Called when a stretched copy is ready (or failed: `error` set). */
    private readonly onStretched: (error?: string) => void,
  ) {
    this.durationMs = buffer.duration * 1000;
  }

  /** Waveform envelope, computed on first use (the game never draws it). */
  get peaks(): Peaks {
    if (!this.peaksCache) {
      const channels: Float32Array[] = [];
      for (let c = 0; c < this.buffer.numberOfChannels; c++) channels.push(this.buffer.getChannelData(c));
      this.peaksCache = computePeaks(channels, this.buffer.sampleRate);
    }
    return this.peaksCache;
  }

  get decoded(): DecodedAudio {
    return { fileName: this.fileName, blob: this.blob, buffer: this.buffer };
  }

  /** The samples to play at `rate`, or null while that speed is still being rendered (it starts rendering). */
  bufferFor(rate: number): AudioBuffer | null {
    const key = rateKey(rate);
    if (key === 1000) return this.buffer;
    const ready = this.stretched.get(key);
    if (ready) return ready;
    if (!this.pending.has(key) && !this.failed.has(key)) {
      const job = this.stretcher.stretch(this.buffer, key / 1000);
      this.pending.set(key, job);
      job.then(
        (buffer) => {
          this.pending.delete(key);
          this.stretched.set(key, buffer);
          this.onStretched();
        },
        (err: unknown) => {
          this.pending.delete(key);
          this.failed.add(key);
          this.onStretched(err instanceof Error ? err.message : String(err));
        },
      );
    }
    return null;
  }

  /** Resolves once the copy for `rate` is rendered (true) or has failed (false). Starts rendering it if needed. */
  async ready(rate: number): Promise<boolean> {
    if (this.bufferFor(rate)) return true;
    const job = this.pending.get(rateKey(rate));
    if (!job) return false;
    return job.then(
      () => true,
      () => false,
    );
  }

  get isStretching(): boolean {
    return this.pending.size > 0;
  }

  /** Free stretched copies no clip uses any more. */
  retain(rates: Iterable<number>): void {
    const keep = new Set([...rates].map(rateKey));
    for (const key of this.stretched.keys()) if (!keep.has(key)) this.stretched.delete(key);
  }
}

export async function decodeAudioFile(ctx: BaseAudioContext, blob: Blob): Promise<AudioBuffer> {
  return ctx.decodeAudioData(await blob.arrayBuffer());
}
