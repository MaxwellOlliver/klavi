import type { PlayNote } from '../map/compile';
import { EVENT_MULTIPLIER, eventKindAt, type EventMs } from '../map/events';
import type { KeyRange } from '../range/keyRange';

export type Judgment = 'perfect' | 'great' | 'good' | 'meh' | 'miss';
export const JUDGMENTS: readonly Judgment[] = ['perfect', 'great', 'good', 'meh', 'miss'];

/** Half-widths in ms: a hit within ±perfect is perfect, and so on. Beyond ±meh it doesn't count. */
export interface HitWindows {
  perfect: number;
  great: number;
  good: number;
  meh: number;
}

export const DEFAULT_WINDOWS: HitWindows = { perfect: 30, great: 60, good: 100, meh: 140 };

export const POINTS: Readonly<Record<Judgment, number>> = { perfect: 300, great: 200, good: 100, meh: 50, miss: 0 };

export interface JudgeEvent {
  playerIndex: number;
  note: number;
  judgment: Judgment;
  /** Positive = late, negative = early. NaN for misses. */
  deltaMs: number;
  combo: number;
}

/**
 * A Freestyle note the player played anyway, as written (see events.ts):
 * shown, never judged. `judgment` is null so it reads apart from a JudgeEvent.
 */
export interface FreeNoteEvent {
  playerIndex: number;
  note: number;
  judgment: null;
}

export type PressEvent = JudgeEvent | FreeNoteEvent;

export interface JudgeStats {
  counts: Record<Judgment, number>;
  combo: number;
  maxCombo: number;
  /** 300 / 200 / 100 / 50 per judged note: what accuracy is worked out from. */
  points: number;
  /** Points with each run event's multiplier (Spotlight doubles them): the score the HUD and results show. */
  score: number;
  judged: number;
  /** Notes the player had to play: every chart note except skipped and Freestyle ones. */
  total: number;
  /** Notes passed over because the player's keyboard can't play them (see setPlayableRange). */
  skipped: number;
  /** 0…1 over judged notes (1 before anything is judged). */
  accuracy: number;
  /** Presses that matched no chart note. Not penalised (osu!mania-style), shown for feedback. */
  extraNotes: number;
  /** Notes played during Freestyle: the player's own and ghost notes played as written. Never judged. */
  freestyleNotes: number;
}

export type Grade = 'SS' | 'S' | 'A' | 'B' | 'C' | 'D';

export function gradeFor(accuracy: number, misses: number): Grade {
  if (accuracy >= 1) return 'SS';
  if (accuracy >= 0.95 && misses === 0) return 'S';
  if (accuracy >= 0.9) return 'A';
  if (accuracy >= 0.8) return 'B';
  if (accuracy >= 0.7) return 'C';
  return 'D';
}

/**
 * Scores the player's notes. Rules (decided): a note that is never hit is a
 * miss and breaks the combo; an early or late hit keeps the combo but scores
 * less. Presses that match no note are ignored for scoring.
 *
 * With a playable range set (wait mode on a measured keyboard), notes outside
 * it aren't waited for, and when their time passes they're skipped: no miss,
 * no combo break, left out of the total.
 *
 * Run events (see events.ts): notes in a Spotlight score double (the score
 * only, never accuracy). Notes in a Freestyle are never judged or waited for:
 * a press on one is "played as written", one never played just passes, and
 * neither counts in the total. Other presses during a Freestyle are the
 * player's own notes, counted apart from extra notes.
 */
export class Judge {
  private readonly results: (Judgment | undefined)[];
  private readonly skippedNotes: boolean[];
  private skipped = 0;
  /** Freestyle notes: 0 still open (or not a Freestyle note), 1 played as written, 2 passed. */
  private readonly freeState: Uint8Array;
  private freeTotal = 0;
  private freeClosed = 0;
  private freestyleNotes = 0;
  private playable: KeyRange | null = null;
  private readonly byPitch = new Map<number, number[]>();
  private readonly chordRemaining: number[];
  /** Index of each chord's first note in `notes`. */
  private readonly chordFirstIndex: number[] = [];
  private chordCursor = 0;
  private missCursor = 0;
  private readonly counts: Record<Judgment, number> = { perfect: 0, great: 0, good: 0, meh: 0, miss: 0 };
  private combo = 0;
  private maxCombo = 0;
  private points = 0;
  private score = 0;
  private judged = 0;
  private extraNotes = 0;
  private _version = 0;

  /** Increments on every recorded judgment, so views can skip rebuilding stats. */
  get version(): number {
    return this._version;
  }

  constructor(
    private readonly notes: readonly PlayNote[],
    private readonly chordStartMs: readonly number[],
    private readonly windows: HitWindows = DEFAULT_WINDOWS,
    /** The chart's run events, to tell the player's own Freestyle notes from extra notes. */
    private readonly events: readonly EventMs[] = [],
  ) {
    this.results = new Array(notes.length).fill(undefined);
    this.skippedNotes = new Array(notes.length).fill(false);
    this.freeState = new Uint8Array(notes.length);
    this.chordRemaining = new Array(chordStartMs.length).fill(0);
    notes.forEach((n, i) => {
      const list = this.byPitch.get(n.note);
      if (list) list.push(i);
      else this.byPitch.set(n.note, [i]);
      if (n.chord >= 0) {
        this.chordRemaining[n.chord]!++;
        this.chordFirstIndex[n.chord] ??= i;
      }
      if (n.event === 'freestyle') this.freeTotal++;
    });
  }

  /**
   * A key went down at song time `tMs`. Matches the earliest unjudged note of
   * that pitch inside the window.
   *
   * With `waitMode`, a press of a note in the pending chord also counts when
   * it comes before the window opens: wait mode is about finding the right
   * notes, so playing ahead is allowed, but it scores as early (meh).
   *
   * A Freestyle note in the window is only played as written when no judged
   * note matches, so a press just before a Freestyle ends still scores the
   * note after it.
   */
  press(note: number, tMs: number, options: { waitMode?: boolean } = {}): PressEvent | null {
    const candidates = this.byPitch.get(note);
    if (candidates) {
      let free = -1;
      for (const i of candidates) {
        if (!this.isOpen(i)) continue;
        const delta = tMs - this.notes[i]!.timeMs;
        if (delta < -this.windows.meh) break; // this and every later note are too far ahead
        if (delta > this.windows.meh) continue; // too late: update() will mark it as missed
        if (this.isFree(i)) {
          if (free === -1) free = i;
          continue;
        }
        return this.record(i, this.classify(Math.abs(delta)), delta);
      }
      if (free !== -1) return this.playFree(free);
      if (options.waitMode) {
        const pending = this.pendingIndexFor(note);
        if (pending !== -1) return this.record(pending, 'meh', tMs - this.notes[pending]!.timeMs);
      }
    }
    if (this.events.length && eventKindAt(this.events, tMs) === 'freestyle') {
      this._version++;
      this.freestyleNotes++;
    } else {
      this.extraNotes++;
    }
    return null;
  }

  /** Index of the open, playable note with this pitch in the pending chord, or -1. */
  private pendingIndexFor(note: number): number {
    const chord = this.pendingChord();
    if (chord === -1) return -1;
    for (let i = this.chordFirstIndex[chord]!; i < this.notes.length && this.notes[i]!.chord === chord; i++) {
      if (this.isOpen(i) && this.isRequired(i) && this.notes[i]!.note === note) return i;
    }
    return -1;
  }

  /**
   * Notes the player's keyboard can play right now; null = any. Notes outside
   * it aren't waited for, and are skipped instead of missed. Game sets this in
   * wait mode only, so unplayable notes still count as misses in a scored run.
   */
  setPlayableRange(range: KeyRange | null): void {
    this.playable = range;
  }

  /**
   * Marks every note whose window closed before `nowMs` as missed (or skipped,
   * if unplayable). Freestyle notes nobody played just pass.
   */
  update(nowMs: number): JudgeEvent[] {
    const events: JudgeEvent[] = [];
    while (this.missCursor < this.notes.length && this.notes[this.missCursor]!.timeMs + this.windows.meh < nowMs) {
      const i = this.missCursor++;
      if (!this.isOpen(i)) continue;
      if (this.isFree(i)) this.closeFree(i, 2);
      else if (this.isPlayable(i)) events.push(this.record(i, 'miss', Number.NaN));
      else this.skip(i);
    }
    return events;
  }

  /** Start time of the first chord with playable notes still to play: the wait-mode barrier. Infinity when done. */
  nextPendingChordStart(): number {
    const chord = this.pendingChord();
    return chord === -1 ? Number.POSITIVE_INFINITY : this.chordStartMs[chord]!;
  }

  /** Playable pitches still to play in the pending chord (for key hints in wait mode). */
  pendingChordNotes(into: Set<number>): Set<number> {
    into.clear();
    const chord = this.pendingChord();
    if (chord === -1) return into;
    for (let i = this.chordFirstIndex[chord]!; i < this.notes.length && this.notes[i]!.chord === chord; i++) {
      if (this.isOpen(i) && this.isRequired(i)) into.add(this.notes[i]!.note);
    }
    return into;
  }

  /**
   * The first chord with an open note the player can play, or -1. Chords whose
   * open notes are all unplayable (or in a Freestyle) are passed over without
   * moving the cursor: they close when update() skips their notes.
   */
  private pendingChord(): number {
    this.advanceChordCursor();
    for (let chord = this.chordCursor; chord < this.chordRemaining.length; chord++) {
      if (this.chordRemaining[chord] === 0) continue;
      for (let i = this.chordFirstIndex[chord]!; i < this.notes.length && this.notes[i]!.chord === chord; i++) {
        if (this.isOpen(i) && this.isRequired(i)) return chord;
      }
    }
    return -1;
  }

  private advanceChordCursor(): void {
    while (this.chordCursor < this.chordRemaining.length && this.chordRemaining[this.chordCursor] === 0) this.chordCursor++;
  }

  /** Not judged, skipped, played as written or passed yet. */
  private isOpen(i: number): boolean {
    return this.results[i] === undefined && !this.skippedNotes[i] && this.freeState[i] === 0;
  }

  /** In a Freestyle: shown, never judged. */
  private isFree(i: number): boolean {
    return this.notes[i]!.event === 'freestyle';
  }

  /** A note the player has to play (and wait mode waits for): playable, and not in a Freestyle. */
  private isRequired(i: number): boolean {
    return !this.isFree(i) && this.isPlayable(i);
  }

  private isPlayable(i: number): boolean {
    const range = this.playable;
    const note = this.notes[i]!.note;
    return range === null || (note >= range.low && note <= range.high);
  }

  judgmentOf(playerIndex: number): Judgment | undefined {
    return this.results[playerIndex];
  }

  get finished(): boolean {
    return this.judged + this.skipped + this.freeClosed === this.notes.length;
  }

  get stats(): JudgeStats {
    return {
      counts: { ...this.counts },
      combo: this.combo,
      maxCombo: this.maxCombo,
      points: this.points,
      score: this.score,
      judged: this.judged,
      total: this.notes.length - this.skipped - this.freeTotal,
      skipped: this.skipped,
      accuracy: this.judged === 0 ? 1 : this.points / (this.judged * POINTS.perfect),
      extraNotes: this.extraNotes,
      freestyleNotes: this.freestyleNotes,
    };
  }

  private classify(absDelta: number): Judgment {
    if (absDelta <= this.windows.perfect) return 'perfect';
    if (absDelta <= this.windows.great) return 'great';
    if (absDelta <= this.windows.good) return 'good';
    return 'meh';
  }

  private skip(i: number): void {
    const n = this.notes[i]!;
    this._version++;
    this.skippedNotes[i] = true;
    this.skipped++;
    if (n.chord >= 0) this.chordRemaining[n.chord]!--;
  }

  /** A Freestyle note played as written (1) or passed unplayed (2). */
  private closeFree(i: number, state: 1 | 2): void {
    const n = this.notes[i]!;
    this._version++;
    this.freeState[i] = state;
    this.freeClosed++;
    if (n.chord >= 0) this.chordRemaining[n.chord]!--;
  }

  private playFree(i: number): FreeNoteEvent {
    this.closeFree(i, 1);
    this.freestyleNotes++;
    return { playerIndex: i, note: this.notes[i]!.note, judgment: null };
  }

  private record(i: number, judgment: Judgment, deltaMs: number): JudgeEvent {
    const n = this.notes[i]!;
    this._version++;
    this.results[i] = judgment;
    this.counts[judgment]++;
    this.points += POINTS[judgment];
    this.score += POINTS[judgment] * (n.event ? EVENT_MULTIPLIER[n.event] : 1);
    this.judged++;
    if (n.chord >= 0) this.chordRemaining[n.chord]!--;

    if (judgment === 'miss') {
      this.combo = 0;
    } else {
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    }
    return { playerIndex: i, note: n.note, judgment, deltaMs, combo: this.combo };
  }
}
