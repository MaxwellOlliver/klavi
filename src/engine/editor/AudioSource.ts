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
    this.worker?.terminate();
    this.worker = null;
    for (const { reject } of this.waiting.values()) reject(new Error('Stretcher disposed'));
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
    return worker;
  }
}

const rateKey = (rate: number) => Math.round(rate * 1000);

/**
 * A decoded audio file: its samples, waveform envelope and stretched copies
 * (one per speed in use, rendered on demand).
 */
export class AudioSource {
  readonly durationMs: number;
  readonly peaks: Peaks;
  private readonly stretched = new Map<number, AudioBuffer>();
  private readonly pending = new Set<number>();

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
    const channels: Float32Array[] = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    this.peaks = computePeaks(channels, buffer.sampleRate);
  }

  /** The samples to play at `rate`, or null while that speed is still being rendered (it starts rendering). */
  bufferFor(rate: number): AudioBuffer | null {
    const key = rateKey(rate);
    if (key === 1000) return this.buffer;
    const ready = this.stretched.get(key);
    if (ready) return ready;
    if (!this.pending.has(key)) {
      this.pending.add(key);
      this.stretcher.stretch(this.buffer, key / 1000).then(
        (buffer) => {
          this.pending.delete(key);
          this.stretched.set(key, buffer);
          this.onStretched();
        },
        (err: unknown) => {
          this.pending.delete(key);
          this.onStretched(err instanceof Error ? err.message : String(err));
        },
      );
    }
    return null;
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
