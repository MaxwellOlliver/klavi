/**
 * Undo/redo over immutable snapshots.
 *
 * - apply(): one undoable step. Steps with the same `coalesce` key in quick
 *   succession merge (typing a title, nudging with the arrow keys).
 * - begin() / preview() / end(): a gesture such as a drag. Previews replace
 *   the present without recording anything; end() records the whole gesture
 *   as one step, or nothing if it changed nothing.
 */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private gestureStart: T | null = null;
  private lastKey: string | null = null;
  private lastAt = 0;

  constructor(
    private current: T,
    private readonly limit = 300,
    private readonly now: () => number = () => Date.now(),
    private readonly coalesceMs = 1000,
  ) {}

  get present(): T {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get inGesture(): boolean {
    return this.gestureStart !== null;
  }

  apply(next: T, coalesce?: string): void {
    if (next === this.current) return;
    this.end();
    const at = this.now();
    const merge = coalesce !== undefined && coalesce === this.lastKey && at - this.lastAt < this.coalesceMs && this.past.length > 0;
    if (!merge) this.push(this.current);
    this.current = next;
    this.future = [];
    this.lastKey = coalesce ?? null;
    this.lastAt = at;
  }

  begin(): void {
    this.end();
    this.gestureStart = this.current;
  }

  preview(next: T): void {
    if (this.gestureStart === null) this.gestureStart = this.current;
    this.current = next;
  }

  /** Record the gesture. Returns whether it changed anything. */
  end(): boolean {
    const start = this.gestureStart;
    if (start === null) return false;
    this.gestureStart = null;
    if (start === this.current) return false;
    this.push(start);
    this.future = [];
    this.lastKey = null;
    return true;
  }

  /** Abandon the gesture and go back to where it started. */
  cancel(): void {
    if (this.gestureStart === null) return;
    this.current = this.gestureStart;
    this.gestureStart = null;
  }

  undo(): boolean {
    this.end();
    const prev = this.past.pop();
    if (prev === undefined) return false;
    this.future.push(this.current);
    this.current = prev;
    this.lastKey = null;
    return true;
  }

  redo(): boolean {
    this.end();
    const next = this.future.pop();
    if (next === undefined) return false;
    this.past.push(this.current);
    this.current = next;
    this.lastKey = null;
    return true;
  }

  /** Start over from `present` with no history (new or opened document). */
  reset(present: T): void {
    this.past = [];
    this.future = [];
    this.gestureStart = null;
    this.lastKey = null;
    this.current = present;
  }

  private push(snapshot: T): void {
    this.past.push(snapshot);
    if (this.past.length > this.limit) this.past.shift();
  }
}
