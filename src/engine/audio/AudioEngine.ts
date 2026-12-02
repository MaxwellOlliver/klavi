import { ElectricPiano, Soundfont, SplendidGrandPiano, type LoadProgress, type Smplr, type StopFn } from 'smplr';
import type { ScheduledInstrument } from './AccompanimentScheduler';
import { DEFAULT_SOUND, soundInfo, type SoundId, type SoundInfo } from './sounds';

const ACCOMPANIMENT_STOP_ID = 'klavi-accompaniment';
const PREVIEW_STOP_ID = 'klavi-preview';

/** The slice of a smplr instrument the engine uses; narrowed so tests can fake it. */
export type Instrument = Pick<Smplr, 'start' | 'stop' | 'dispose'> & { readonly ready: Promise<unknown> };

export type InstrumentFactory = (ctx: BaseAudioContext, sound: SoundInfo, onLoadProgress?: (progress: LoadProgress) => void) => Instrument;

/** Builds the smplr instrument for a sound from the catalog. */
export const createInstrument: InstrumentFactory = (ctx, sound, onLoadProgress) => {
  const source = sound.source;
  switch (source.kind) {
    case 'grand':
      return SplendidGrandPiano(ctx, { onLoadProgress });
    case 'electric':
      return ElectricPiano(ctx, { instrument: source.instrument, onLoadProgress });
    case 'soundfont':
      return Soundfont(ctx, { instrument: source.instrument, onLoadProgress });
  }
};

let shared: AudioEngine | null = null;

/**
 * The page's one AudioEngine, shared by the game and the editor so the sound
 * loads once and switching screens doesn't drop the AudioContext.
 * Never disposed.
 */
export function sharedAudioEngine(): AudioEngine {
  return (shared ??= new AudioEngine());
}

/**
 * The shared engine if anything has created it, else null (without creating
 * an AudioContext before a user gesture). Live notes go here, so they sound
 * as soon as any screen or the sound picker has loaded a sound.
 */
export function existingAudioEngine(): AudioEngine | null {
  return shared;
}

interface Pending {
  id: SoundId;
  instrument: Instrument;
  promise: Promise<void>;
}

/**
 * Owns the AudioContext and the instrument (grand piano by default; see
 * sounds.ts for the others).
 *
 * One instrument plays two roles: the player's live notes (started
 * immediately, stopped on note-off or pedal release) and the scheduled
 * accompaniment (tagged with a stopId so it can be cut without touching live
 * notes).
 *
 * Changing the sound never leaves the player in silence: the current
 * instrument keeps playing until the new one has loaded, then they swap.
 *
 * Create it from a user gesture: browsers keep an AudioContext suspended
 * until the page has been interacted with.
 */
export class AudioEngine {
  private instrument: Instrument | null = null;
  private instrumentSound: SoundId | null = null;
  /** The sound being loaded to replace the current one, if any. */
  private pending: Pending | null = null;
  private wanted: SoundId = DEFAULT_SOUND;
  private readonly live = new Map<number, StopFn>();
  private readonly held = new Set<number>();
  private sustainDown = false;

  /** 0…1, applied to accompaniment velocities so the player's part sits on top. */
  accompanimentLevel = 0.8;
  /** When false the player's notes make no sound (use the keyboard's own speakers). */
  liveSound = true;

  constructor(
    readonly ctx: AudioContext = new AudioContext({ latencyHint: 'interactive' }),
    private readonly create: InstrumentFactory = createInstrument,
  ) {}

  /** Some sound is ready to play (possibly the previous one while a new one loads). */
  get isLoaded(): boolean {
    return this.instrument !== null;
  }

  /** The sound chosen with setSound(). */
  get sound(): SoundId {
    return this.wanted;
  }

  /** The sound actually playing right now, or null before anything has loaded. */
  get playingSound(): SoundId | null {
    return this.instrumentSound;
  }

  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  /**
   * Choose the sound. It loads on the next load() call; until then (and while
   * it loads) the current sound keeps playing.
   */
  setSound(id: SoundId): void {
    this.wanted = id;
    if (this.instrumentSound === id) this.pending = null; // changed back before the other one finished
  }

  /**
   * Load the chosen sound if it isn't the one playing. Resolves when it's
   * playing, or when a sound chosen after it is (choices can overtake each other).
   */
  load(onProgress?: (progress: LoadProgress) => void): Promise<void> {
    const id = this.wanted;
    if (this.instrumentSound === id) return Promise.resolve();
    if (this.pending?.id === id) return this.pending.promise;

    const instrument = this.create(this.ctx, soundInfo(id), onProgress);
    const pending: Pending = {
      id,
      instrument,
      promise: instrument.ready.then(
        () => {
          if (this.pending !== pending) {
            // Overtaken by another choice: drop it and wait for whatever is wanted now.
            instrument.dispose();
            return this.pending?.promise;
          }
          this.pending = null;
          this.swapTo(instrument, id);
          return undefined;
        },
        (err: unknown) => {
          instrument.dispose();
          if (this.pending === pending) this.pending = null;
          throw err;
        },
      ),
    };
    this.pending = pending;
    return pending.promise;
  }

  noteOn(note: number, velocity: number): void {
    this.held.add(note);
    if (!this.liveSound || !this.instrument) return;
    this.live.get(note)?.(); // re-strike: stop the previous voice of this key (e.g. still sustained)
    this.live.set(note, this.instrument.start({ note, velocity }));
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
      if (!this.instrument) return;
      this.instrument.start({
        note,
        velocity: Math.max(1, Math.round(velocity * this.accompanimentLevel)),
        time,
        duration,
        stopId: ACCOMPANIMENT_STOP_ID,
      });
    },
    stop: () => {
      this.instrument?.stop({ stopId: ACCOMPANIMENT_STOP_ID });
    },
  };

  /** Play a note briefly, e.g. when one is placed or dragged in the editor. */
  preview(note: number, velocity = 80, duration = 0.35): void {
    this.audition([note], velocity, duration);
  }

  /** Play a few notes together briefly (e.g. to hear a newly chosen sound). */
  audition(notes: readonly number[], velocity = 80, duration = 0.35): void {
    if (!this.instrument) return;
    this.instrument.stop({ stopId: PREVIEW_STOP_ID });
    for (const note of notes) this.instrument.start({ note, velocity, duration, stopId: PREVIEW_STOP_ID });
  }

  allNotesOff(): void {
    this.instrument?.stop();
    this.live.clear();
    this.held.clear();
    this.sustainDown = false;
  }

  async dispose(): Promise<void> {
    this.instrument?.dispose();
    this.pending?.instrument.dispose();
    this.instrument = null;
    this.pending = null;
    if (this.ctx.state !== 'closed') await this.ctx.close();
  }

  private swapTo(instrument: Instrument, id: SoundId): void {
    // Keys still down were struck on the old instrument; let them go rather than leave them hanging.
    for (const stop of this.live.values()) stop();
    this.live.clear();
    this.instrument?.dispose();
    this.instrument = instrument;
    this.instrumentSound = id;
  }
}
