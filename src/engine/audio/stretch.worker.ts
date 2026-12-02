import { timeStretch } from './timeStretch';

export interface StretchRequest {
  id: number;
  channels: Float32Array[];
  sampleRate: number;
  rate: number;
}

export interface StretchResponse {
  id: number;
  channels?: Float32Array[];
  error?: string;
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<StretchRequest>) => void) | null;
  postMessage(message: StretchResponse, transfer?: Transferable[]): void;
};

scope.onmessage = (e) => {
  const { id, channels, sampleRate, rate } = e.data;
  try {
    const out = timeStretch(channels, sampleRate, rate);
    scope.postMessage({ id, channels: out }, out.map((c) => c.buffer as ArrayBuffer));
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
