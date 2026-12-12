import { PIANO_HIGH, PIANO_LOW } from '../render/keyboardLayout';

/** Width of the piano keys down the left side. */
export const KEYS_WIDTH = 64;
/** Bar numbers along the top. */
export const RULER_HEIGHT = 26;
/** The audio track, under the ruler. */
export const AUDIO_HEIGHT = 78;
/** The sustain pedal, between the audio track and the notes. */
export const PEDAL_HEIGHT = 26;
/** Top of the pedal lane. */
export const PEDAL_TOP = RULER_HEIGHT + AUDIO_HEIGHT;
/** Run events (Spotlight, Freestyle), between the pedal and the notes. */
export const EVENTS_HEIGHT = 26;
/** Top of the events lane. */
export const EVENTS_TOP = PEDAL_TOP + PEDAL_HEIGHT;

export const MIN_PX_PER_MS = 0.008;
export const MAX_PX_PER_MS = 1.6;
export const MIN_ROW_HEIGHT = 7;
export const MAX_ROW_HEIGHT = 30;
/** How far before the song start the view can scroll (count-ins are drawn there). */
export const LEAD_MS = 600;

export type Region = 'corner' | 'ruler' | 'audio' | 'audio-label' | 'pedal' | 'pedal-label' | 'events' | 'events-label' | 'keys' | 'notes';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The piano roll's coordinate system: song ms along x, pitch down y (C8 at
 * the top, A0 at the bottom), in CSS pixels.
 */
export class Viewport {
  width = 0;
  height = 0;
  /** Horizontal zoom. */
  pxPerMs = 0.12;
  /** Song ms at the left edge of the grid. */
  scrollMs = -200;
  rowHeight = 14;
  /** Pixels the note rows are scrolled down from C8. */
  scrollY = 0;

  get notesTop(): number {
    return EVENTS_TOP + EVENTS_HEIGHT;
  }

  get notesHeight(): number {
    return Math.max(0, this.height - this.notesTop);
  }

  get gridWidth(): number {
    return Math.max(0, this.width - KEYS_WIDTH);
  }

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.clamp();
  }

  xOf(ms: number): number {
    return KEYS_WIDTH + (ms - this.scrollMs) * this.pxPerMs;
  }

  msAt(x: number): number {
    return this.scrollMs + (x - KEYS_WIDTH) / this.pxPerMs;
  }

  /** Top edge of a pitch's row. */
  rowTop(note: number): number {
    return this.notesTop + (PIANO_HIGH - note) * this.rowHeight - this.scrollY;
  }

  /** The pitch whose row contains y, clamped to the piano. */
  noteAt(y: number): number {
    return clamp(PIANO_HIGH - Math.floor((y - this.notesTop + this.scrollY) / this.rowHeight), PIANO_LOW, PIANO_HIGH);
  }

  region(x: number, y: number): Region {
    const left = x < KEYS_WIDTH;
    if (y < RULER_HEIGHT) return left ? 'corner' : 'ruler';
    if (y < PEDAL_TOP) return left ? 'audio-label' : 'audio';
    if (y < EVENTS_TOP) return left ? 'pedal-label' : 'pedal';
    if (y < this.notesTop) return left ? 'events-label' : 'events';
    return left ? 'keys' : 'notes';
  }

  /** Song ms range across the grid. */
  visibleMs(): { from: number; to: number } {
    return { from: this.scrollMs, to: this.msAt(this.width) };
  }

  /** Pitches with at least part of their row on screen. */
  visibleNotes(): { low: number; high: number } {
    return { low: this.noteAt(this.height - 1), high: this.noteAt(this.notesTop) };
  }

  /** Zoom horizontally, keeping the time under `anchorX` where it is. */
  zoomAt(factor: number, anchorX = KEYS_WIDTH + this.gridWidth / 2): void {
    const anchorMs = this.msAt(anchorX);
    this.pxPerMs = clamp(this.pxPerMs * factor, MIN_PX_PER_MS, MAX_PX_PER_MS);
    this.scrollMs = anchorMs - (anchorX - KEYS_WIDTH) / this.pxPerMs;
    this.clamp();
  }

  /** Zoom vertically, keeping the pitch under `anchorY` where it is. */
  zoomRowsAt(factor: number, anchorY: number): void {
    const offset = anchorY - this.notesTop + this.scrollY;
    const rows = offset / this.rowHeight;
    this.rowHeight = clamp(Math.round(this.rowHeight * factor * 2) / 2, MIN_ROW_HEIGHT, MAX_ROW_HEIGHT);
    this.scrollY = rows * this.rowHeight - (anchorY - this.notesTop);
    this.clamp();
  }

  scrollBy(dxPx: number, dyPx: number): void {
    this.scrollMs += dxPx / this.pxPerMs;
    this.scrollY += dyPx;
    this.clamp();
  }

  /** Scroll so `note` is in the middle of the rows. */
  centerOnNote(note: number): void {
    this.scrollY = (PIANO_HIGH - note + 0.5) * this.rowHeight - this.notesHeight / 2;
    this.clamp();
  }

  /** Keep `ms` on screen while playing: page forward when it nears the right edge. */
  follow(ms: number): void {
    const visible = this.gridWidth / this.pxPerMs;
    if (ms > this.scrollMs + visible * 0.88 || ms < this.scrollMs) {
      this.scrollMs = ms - visible * 0.12;
      this.clamp();
    }
  }

  clamp(): void {
    this.scrollMs = Math.max(-LEAD_MS, this.scrollMs);
    const content = (PIANO_HIGH - PIANO_LOW + 1) * this.rowHeight;
    this.scrollY = clamp(this.scrollY, 0, Math.max(0, content - this.notesHeight));
  }
}
