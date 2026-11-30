import { SplendidGrandPiano, type LoadProgress, type Smplr, type StopFn } from 'smplr';
import type { ScheduledInstrument } from './AccompanimentScheduler';

const ACCOMPANIMENT_STOP_ID = 'klavi-accompaniment';
const PREVIEW_STOP_ID = 'klavi-preview';

let shared: AudioEngine | null = null;

/**
 * The page's one AudioEngine, shared by the game and the editor so the piano
 * samples load once and switching screens doesn't drop the AudioContext.
 * Never disposed.
 */
export function sharedAudioEngine(): AudioEngine {
  return (shared ??= new AudioEngine());
}

/**
 * Owns the AudioContext and the sampled piano.
 *
 * One piano plays two roles: the player's live notes (started immediately,
 * stopped on note-off or pedal release) and the scheduled accompaniment
 * (tagged with a stopId so it can be cut without touching live notes).
 *
 * Create it from a user gesture: browsers keep an AudioContext suspended
 * until the page has been interacted with.
 */
export class AudioEngine {
  readonly ctx: AudioContext;
  private piano: Smplr | null = null;
  private loading: Promise<void> | null = null;
  private loaded = false;
  private readonly live = new Map<number, StopFn>();
  private readonly held = new Set<number>();
  private sustainDown = false;

  /** 0…1, applied to accompaniment velocities so the player's part sits on top. */
  accompanimentLevel = 0.8;
  /** When false the player's notes make no sound (use the keyboard's own speakers). */
  liveSound = true;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  /** Loads the samples once; later calls return the same promise. */
  load(onProgress?: (progress: LoadProgress) => void): Promise<void> {
    if (!this.loading) {
      const piano = SplendidGrandPiano(this.ctx, { onLoadProgress: onProgress });
      this.piano = piano;
      this.loading = piano.ready.then(() => {
        this.loaded = true;
      });
    }
    return this.loading;
  }

  noteOn(note: number, velocity: number): void {
    this.held.add(note);
    if (!this.liveSound || !this.loaded || !this.piano) return;
    this.live.get(note)?.(); // re-strike: stop the previous voice of this key (e.g. still sustained)
    this.live.set(note, this.piano.start({ note, velocity }));
  }

  noteOff(note: number): void {
    this.held.delete(note);
    if (this.sustainDown) return; // released when the pedal comes up
    this.live.get(note)?.();
    this.live.delete(note);
  }

  setSustain(down: boolean): void {
    this.sustainDown = down;
    if (down) return;
    for (const [note, stop] of this.live) {
      if (this.held.has(note)) continue;
      stop();
      this.live.delete(note);
    }
  }

  readonly accompaniment: ScheduledInstrument = {
    start: ({ note, velocity, time, duration }) => {
      if (!this.piano) return;
      this.piano.start({
        note,
        velocity: Math.max(1, Math.round(velocity * this.accompanimentLevel)),
        time,
        duration,
        stopId: ACCOMPANIMENT_STOP_ID,
      });
    },
    stop: () => {
      this.piano?.stop({ stopId: ACCOMPANIMENT_STOP_ID });
    },
  };

  /** Play a note briefly, e.g. when one is placed or dragged in the editor. */
  preview(note: number, velocity = 80, duration = 0.35): void {
    if (!this.loaded || !this.piano) return;
    this.piano.stop({ stopId: PREVIEW_STOP_ID });
    this.piano.start({ note, velocity, duration, stopId: PREVIEW_STOP_ID });
  }

  allNotesOff(): void {
    this.piano?.stop();
    this.live.clear();
    this.held.clear();
    this.sustainDown = false;
  }

  async dispose(): Promise<void> {
    this.piano?.dispose();
    this.piano = null;
    if (this.ctx.state !== 'closed') await this.ctx.close();
  }
}
