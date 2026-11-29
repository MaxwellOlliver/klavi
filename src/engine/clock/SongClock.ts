/**
 * The single source of song time for the renderer and the judge.
 * Two implementations: TransportClock (MIDI-native maps, owns time) and,
 * later, AudioTrackClock (hybrid maps, follows an audio file).
 */
export interface SongClock {
  /** Song position (ms) audible right now. The renderer reads this every frame. */
  nowMs(): number;
  /** Song position (ms) audible at a performance.now()-domain timestamp (MIDI / key events). */
  fromPerfTime(perfMs: number): number;
}

/** The slice of AudioContext the clocks need; narrowed so tests can fake it. */
export interface OutputClock {
  readonly currentTime: number;
  readonly baseLatency: number;
  readonly outputLatency?: number;
  getOutputTimestamp(): AudioTimestamp;
}
