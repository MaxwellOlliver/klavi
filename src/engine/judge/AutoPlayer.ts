import type { PlayNote } from '../map/compile';

/** An auto-played key stays down at least this long (song ms), so short notes still light up. */
const MIN_HOLD_MS = 90;
/** Keys come up this long before the note ends, so a repeated note shows a fresh press. */
const RELEASE_GAP_MS = 40;
const KEY_COUNT = 128;

/**
 * Plays the player's part in auto mode: presses each note right on its time
 * and holds its key until the note ends. The game turns presses into
 * judgments; this only decides when keys go down and come up. Allocation-free
 * per frame.
 */
export class AutoPlayer {
  private cursor = 0;
  /** Song ms each key comes up at; -Infinity while it's up. */
  private readonly heldUntil = new Float64Array(KEY_COUNT).fill(Number.NEGATIVE_INFINITY);
  private held = 0;

  /** `notes` sorted by time, like CompiledChart.player. */
  constructor(private readonly notes: readonly PlayNote[]) {}

  /**
   * Brings keys up whose notes have ended, then presses every note whose time
   * has come (calling `press` for each, in order) and puts its key in `keys`.
   */
  update(nowMs: number, keys: Set<number>, press: (note: PlayNote) => void): void {
    if (this.held > 0) {
      for (let key = 0; key < KEY_COUNT; key++) {
        if (this.heldUntil[key]! <= nowMs) this.release(key, keys);
      }
    }
    while (this.cursor < this.notes.length && this.notes[this.cursor]!.timeMs <= nowMs) {
      const n = this.notes[this.cursor++]!;
      press(n);
      const until = Math.max(n.timeMs + MIN_HOLD_MS, n.endMs - RELEASE_GAP_MS);
      if (this.heldUntil[n.note] === Number.NEGATIVE_INFINITY) this.held++;
      this.heldUntil[n.note] = Math.max(this.heldUntil[n.note]!, until);
      keys.add(n.note);
    }
  }

  /** Brings every key it holds back up (the run stopped or finished). */
  releaseAll(keys: Set<number>): void {
    for (let key = 0; key < KEY_COUNT && this.held > 0; key++) this.release(key, keys);
  }

  private release(key: number, keys: Set<number>): void {
    if (this.heldUntil[key] === Number.NEGATIVE_INFINITY) return;
    this.heldUntil[key] = Number.NEGATIVE_INFINITY;
    this.held--;
    keys.delete(key);
  }
}
