import type { TransportState } from '../../state/editorStore';
import type { TempoMap } from '../map/tempo';
import type { MapEvent, PedalSpan } from '../map/types';
import { isBlackKey, PIANO_HIGH, PIANO_LOW } from '../render/keyboardLayout';
import type { AudioSource } from './AudioSource';
import { clipEndMs, type AudioClip, type EditorDoc, type EditorNote } from './doc';
import type { GridLineKind, MeterGrid } from './grid';
import { AUDIO_HEIGHT, EVENTS_HEIGHT, EVENTS_TOP, KEYS_WIDTH, PEDAL_HEIGHT, PEDAL_TOP, RULER_HEIGHT, Viewport } from './viewport';
import { peakBetween } from './waveform';

/** A note being recorded; endTick is null while the key is still down. */
export interface TakeNote {
  note: number;
  velocity: number;
  tick: number;
  endTick: number | null;
  partId: string;
}

/**
 * The pedal a take is recording, once the take has used it: from fromTick to
 * the play cursor it stands in for the doc's pedal, which it will replace.
 */
export interface TakePedal {
  fromTick: number;
  /** Presses already let go. */
  spans: readonly PedalSpan[];
  /** Where the press still held began, or null if the pedal is up. */
  downTick: number | null;
}

export interface ViewState {
  doc: EditorDoc;
  tempo: TempoMap;
  grid: MeterGrid;
  /** Grid step in ticks (0 = beats only). */
  stepTicks: number;
  selected: ReadonlySet<number>;
  selectedClipId: number | null;
  take: readonly TakeNote[];
  takePedal: TakePedal | null;
  /** The pedal press under the pointer or being dragged (its index in doc.pedal). */
  hotPress: number | null;
  /** The run event under the pointer or being dragged (its index in doc.events). */
  hotEvent: number | null;
  /** Where held take notes currently end. */
  nowTick: number;
  /** Play cursor: the current time (drawn only while playing). */
  playheadMs: number;
  /** Start marker: where playback and recording begin (always drawn). */
  startMs: number;
  transport: TransportState;
  /** Keys held on the MIDI or computer keyboard. */
  pressed: ReadonlySet<number>;
  /** Pitch row under the pointer. */
  hoverNote: number | null;
  marquee: { x0: number; y0: number; x1: number; y1: number } | null;
  /** The loaded file the audio track plays, or null if it isn't loaded. */
  source: AudioSource | null;
}

export interface NoteHit {
  note: EditorNote;
  edge: 'body' | 'end';
}

export interface PressHit {
  /** Index in doc.pedal. */
  index: number;
  edge: 'body' | 'start' | 'end';
}

export interface EventHit {
  /** Index in doc.events. */
  index: number;
  edge: 'body' | 'start' | 'end';
}

export interface ClipHit {
  clip: AudioClip;
  edge: 'body' | 'start' | 'end';
}

/** Klavi's neon palette on black: cyan and pink are the hands, violet marks the start marker and selections. */
const C = {
  bg: '#05050c',
  rowWhite: '#0b0b17',
  rowBlack: '#06060d',
  octave: 'rgba(139, 92, 255, 0.26)',
  hoverRow: 'rgba(185, 164, 255, 0.06)',
  pressedRow: 'rgba(139, 92, 255, 0.14)',
  bar: 'rgba(255, 255, 255, 0.14)',
  beat: 'rgba(255, 255, 255, 0.055)',
  sub: 'rgba(255, 255, 255, 0.025)',
  ruler: '#080812',
  rulerText: '#7a7aa3',
  rulerLine: 'rgba(255, 255, 255, 0.07)',
  audioBg: '#080812',
  clip: 'rgba(139, 92, 255, 0.15)',
  clipSelected: 'rgba(139, 92, 255, 0.28)',
  clipBorder: 'rgba(185, 164, 255, 0.35)',
  wave: 'rgba(190, 170, 255, 0.7)',
  waveSelected: '#e6deff',
  audioBar: 'rgba(185, 164, 255, 0.45)',
  audioBeat: 'rgba(185, 164, 255, 0.16)',
  keyWhite: '#262640',
  keyBlack: '#050508',
  keyLine: '#12121c',
  keyLabel: '#8a8ab0',
  keyPressed: '#8b5cff',
  playhead: '#8b5cff',
  cursor: '#ffffff',
  recording: '#ff5470',
  right: '#22e8ff',
  left: '#ff2bd6',
  noHand: '#8b5cff',
  other: '#5a5a7a',
  take: '#ff5470',
  pedal: 'rgba(185, 164, 255, 0.3)',
  pedalHot: 'rgba(185, 164, 255, 0.5)',
  pedalEdge: '#b9a4ff',
  spotlight: 'rgba(255, 196, 67, 0.3)',
  spotlightHot: 'rgba(255, 196, 67, 0.48)',
  spotlightEdge: '#ffc443',
  spotlightText: '#ffe2a0',
  spotlightBand: 'rgba(255, 196, 67, 0.045)',
  freestyle: 'rgba(185, 140, 255, 0.28)',
  freestyleHot: 'rgba(185, 140, 255, 0.46)',
  freestyleEdge: '#b98cff',
  freestyleText: '#e2d6ff',
  freestyleBand: 'rgba(185, 140, 255, 0.05)',
  noteEdge: 'rgba(255, 255, 255, 0.4)',
  noteText: '#05050c',
  marqueeFill: 'rgba(139, 92, 255, 0.12)',
  marqueeLine: 'rgba(185, 164, 255, 0.85)',
  text: '#e9e9f5',
  faint: '#7a7aa3',
  missing: 'rgba(255, 77, 109, 0.2)',
} as const;

const FONT = 'Outfit, system-ui, -apple-system, "Segoe UI", sans-serif';
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const noteName = (n: number) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
/** Pixels at a clip's ends that trim (or, with Alt, stretch) instead of moving it. */
const CLIP_EDGE_PX = 7;
/** Pixels at a pedal press's ends that move where the pedal goes down or comes up. */
const PRESS_EDGE_PX = 6;
/** Where presses sit in the pedal lane. */
const PRESS_Y = PEDAL_TOP + 7;
const PRESS_H = PEDAL_HEIGHT - 15;
/** Pixels at an event's ends that move its start or end. */
const EVENT_EDGE_PX = 6;
/** Where events sit in their lane. */
const EVENT_Y = EVENTS_TOP + 4;
const EVENT_H = EVENTS_HEIGHT - 9;
const EVENT_LABELS = { spotlight: 'SPOTLIGHT ×2', freestyle: 'FREESTYLE' } as const;

/**
 * Draws the piano roll on a 2D canvas: ruler, audio track, note grid and the
 * keys down the side. Stateless between frames apart from caches; the Editor
 * passes everything in a ViewState and calls draw() when something changed
 * (every frame only while playing).
 */
export class EditorView {
  readonly canvas: HTMLCanvasElement;
  readonly vp = new Viewport();
  private readonly ctx: CanvasRenderingContext2D;
  private readonly observer: ResizeObserver;
  private dpr = 1;
  private readonly peak = { lo: 0, hi: 0 };
  private maxDurationFor: readonly EditorNote[] | null = null;
  private maxDuration = 0;
  private colorsFor: EditorDoc['parts'] | null = null;
  private readonly colors = new Map<string, string>();

  constructor(
    private readonly host: HTMLElement,
    private readonly onResize: () => void,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'editor-roll';
    host.appendChild(this.canvas);
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  destroy(): void {
    this.observer.disconnect();
    this.canvas.remove();
  }

  // ── Hit testing ────────────────────────────────────────────────────

  hitNote(x: number, y: number, doc: EditorDoc, tempo: TempoMap): NoteHit | null {
    if (this.vp.region(x, y) !== 'notes') return null;
    const pitch = this.vp.noteAt(y);
    // Last drawn wins: later notes are on top.
    for (let i = doc.notes.length - 1; i >= 0; i--) {
      const n = doc.notes[i]!;
      if (n.note !== pitch) continue;
      const x0 = this.vp.xOf(tempo.tickToMs(n.tick));
      const x1 = Math.max(x0 + 4, this.vp.xOf(tempo.tickToMs(n.tick + n.durationTicks)));
      if (x < x0 || x > x1 + 1) continue;
      const grip = Math.min(7, (x1 - x0) / 3);
      return { note: n, edge: x >= x1 - grip ? 'end' : 'body' };
    }
    return null;
  }

  hitClip(x: number, y: number, doc: EditorDoc): ClipHit | null {
    if (this.vp.region(x, y) !== 'audio' || !doc.audio) return null;
    const clips = doc.audio.clips;
    for (let i = clips.length - 1; i >= 0; i--) {
      const clip = clips[i]!;
      const x0 = this.vp.xOf(clip.startMs);
      const x1 = this.vp.xOf(clipEndMs(clip));
      if (x < x0 - 2 || x > x1 + 2) continue;
      const grip = Math.min(CLIP_EDGE_PX, (x1 - x0) / 4);
      return { clip, edge: x <= x0 + grip ? 'start' : x >= x1 - grip ? 'end' : 'body' };
    }
    return null;
  }

  /** The pedal press at a point: its body, or one of its ends (the later press wins where two touch). */
  hitPress(x: number, y: number, doc: EditorDoc, tempo: TempoMap): PressHit | null {
    const pedal = doc.pedal;
    if (this.vp.region(x, y) !== 'pedal' || !pedal) return null;
    for (let i = pedal.length - 1; i >= 0; i--) {
      const p = pedal[i]!;
      const x0 = this.vp.xOf(tempo.tickToMs(p.tick));
      const x1 = Math.max(x0 + 2, this.vp.xOf(tempo.tickToMs(p.tick + p.durationTicks)));
      if (x < x0 - 3 || x > x1 + 3) continue;
      const grip = Math.min(PRESS_EDGE_PX, (x1 - x0) / 3);
      return { index: i, edge: x <= x0 + grip ? 'start' : x >= x1 - grip ? 'end' : 'body' };
    }
    return null;
  }

  /** The run event at a point: its body, or one of its ends (the later event wins where two touch). */
  hitEvent(x: number, y: number, doc: EditorDoc, tempo: TempoMap): EventHit | null {
    const events = doc.events;
    if (this.vp.region(x, y) !== 'events' || !events) return null;
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]!;
      const x0 = this.vp.xOf(tempo.tickToMs(e.tick));
      const x1 = Math.max(x0 + 2, this.vp.xOf(tempo.tickToMs(e.tick + e.durationTicks)));
      if (x < x0 - 3 || x > x1 + 3) continue;
      const grip = Math.min(EVENT_EDGE_PX, (x1 - x0) / 3);
      return { index: i, edge: x <= x0 + grip ? 'start' : x >= x1 - grip ? 'end' : 'body' };
    }
    return null;
  }

  // ── Drawing ────────────────────────────────────────────────────────

  draw(s: ViewState): void {
    const { ctx, vp } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, vp.width, vp.height);
    if (vp.width <= KEYS_WIDTH || vp.height <= vp.notesTop) return;
    this.syncColors(s.doc);

    const { from, to } = vp.visibleMs();
    const t0 = s.tempo.msToTick(from);
    const t1 = s.tempo.msToTick(to);

    this.drawRows(s);
    this.drawGrid(s, t0, t1);
    this.drawEventBands(s, t0, t1);
    this.drawNotes(s, t0, t1);
    this.drawTake(s);
    this.drawAudio(s, from, to);
    this.drawAudioBeats(s, t0, t1);
    this.drawPedal(s, t0, t1);
    this.drawEvents(s, t0, t1);
    this.drawRuler(s, t0, t1);
    this.drawKeys(s);
    this.drawCursors(s);
    this.drawMarquee(s);
  }

  private drawRows(s: ViewState): void {
    const { ctx, vp } = this;
    const { low, high } = vp.visibleNotes();
    const w = vp.width - KEYS_WIDTH;
    this.clipTo(KEYS_WIDTH, vp.notesTop, w, vp.notesHeight);
    for (let n = low; n <= high; n++) {
      const y = vp.rowTop(n);
      ctx.fillStyle = isBlackKey(n) ? C.rowBlack : C.rowWhite;
      ctx.fillRect(KEYS_WIDTH, y, w, vp.rowHeight);
      if (s.pressed.has(n)) {
        ctx.fillStyle = C.pressedRow;
        ctx.fillRect(KEYS_WIDTH, y, w, vp.rowHeight);
      } else if (n === s.hoverNote) {
        ctx.fillStyle = C.hoverRow;
        ctx.fillRect(KEYS_WIDTH, y, w, vp.rowHeight);
      }
      if (n % 12 === 0) {
        ctx.fillStyle = C.octave;
        ctx.fillRect(KEYS_WIDTH, y + vp.rowHeight - 1, w, 1); // under each C: octave boundary
      }
    }
    ctx.restore();
  }

  private drawGrid(s: ViewState, t0: number, t1: number): void {
    const { ctx, vp } = this;
    const pxPerTick = (vp.xOf(s.tempo.tickToMs(t0 + s.doc.ppq)) - vp.xOf(s.tempo.tickToMs(t0))) / s.doc.ppq;
    const showSub = s.stepTicks > 0 && s.stepTicks * pxPerTick >= 7 ? s.stepTicks : 0;
    const showBeats = s.doc.ppq * pxPerTick >= 5;
    const top = RULER_HEIGHT;
    const height = vp.height - top;
    this.clipTo(KEYS_WIDTH, top, vp.width - KEYS_WIDTH, height);
    s.grid.forEachLine(t0, t1, showSub, (tick, kind) => {
      if (kind !== 'bar' && !showBeats) return;
      const x = Math.round(vp.xOf(s.tempo.tickToMs(tick)));
      ctx.fillStyle = gridColor(kind);
      // Only bar lines cross the audio track; the rest stay in the note grid.
      if (kind === 'bar') ctx.fillRect(x, top, 1, height);
      else ctx.fillRect(x, vp.notesTop, 1, vp.notesHeight);
    });
    // Before the song starts.
    const zeroX = vp.xOf(0);
    if (zeroX > KEYS_WIDTH) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(KEYS_WIDTH, top, zeroX - KEYS_WIDTH, height);
    }
    ctx.restore();
  }

  private drawNotes(s: ViewState, t0: number, t1: number): void {
    const { ctx, vp } = this;
    const notes = s.doc.notes;
    if (notes.length === 0) return;
    if (this.maxDurationFor !== notes) {
      this.maxDurationFor = notes;
      this.maxDuration = notes.reduce((m, n) => Math.max(m, n.durationTicks), 0);
    }
    const { low, high } = vp.visibleNotes();
    const h = Math.max(3, vp.rowHeight - 2);
    const showNames = vp.rowHeight >= 12;
    ctx.font = `600 ${Math.min(11, vp.rowHeight - 3)}px ${FONT}`;
    ctx.textBaseline = 'middle';
    this.clipTo(KEYS_WIDTH, vp.notesTop, vp.width - KEYS_WIDTH, vp.notesHeight);

    for (let i = firstFrom(notes, t0 - this.maxDuration); i < notes.length; i++) {
      const n = notes[i]!;
      if (n.tick > t1) break;
      if (n.note < low || n.note > high || n.tick + n.durationTicks < t0) continue;
      const x0 = vp.xOf(s.tempo.tickToMs(n.tick));
      const x1 = vp.xOf(s.tempo.tickToMs(n.tick + n.durationTicks));
      const w = Math.max(4, x1 - x0 - 1);
      const y = vp.rowTop(n.note) + 1;
      const color = this.colors.get(n.partId) ?? C.other;
      const selected = s.selected.has(n.id);

      ctx.globalAlpha = 0.55 + 0.45 * (n.velocity / 127);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x0, y, w, h, Math.min(3, h / 3));
      ctx.fill();
      // A lit top edge, like the falling notes.
      ctx.fillStyle = C.noteEdge;
      ctx.fillRect(x0 + 1.5, y + 0.5, Math.max(1, w - 3), 1);
      ctx.globalAlpha = 1;
      if (selected) {
        // Only selected notes glow: shadows are slow, and selections are small.
        ctx.save();
        ctx.shadowColor = '#ffffff';
        ctx.shadowBlur = 8;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(x0, y, w, h, Math.min(3, h / 3));
        ctx.stroke();
        ctx.restore();
      }
      if (showNames && w > 26) {
        ctx.fillStyle = C.noteText;
        ctx.fillText(noteName(n.note), x0 + 4, y + h / 2 + 0.5);
      }
    }
    ctx.restore();
  }

  private drawTake(s: ViewState): void {
    if (s.take.length === 0) return;
    const { ctx, vp } = this;
    const h = Math.max(3, vp.rowHeight - 2);
    this.clipTo(KEYS_WIDTH, vp.notesTop, vp.width - KEYS_WIDTH, vp.notesHeight);
    ctx.fillStyle = C.take;
    for (const n of s.take) {
      const x0 = vp.xOf(s.tempo.tickToMs(n.tick));
      const x1 = vp.xOf(s.tempo.tickToMs(n.endTick ?? Math.max(n.tick + 1, s.nowTick)));
      ctx.globalAlpha = n.endTick === null ? 1 : 0.8;
      ctx.beginPath();
      ctx.roundRect(x0, vp.rowTop(n.note) + 1, Math.max(4, x1 - x0 - 1), h, Math.min(3, h / 3));
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  private drawAudio(s: ViewState, from: number, to: number): void {
    const { ctx, vp } = this;
    const top = RULER_HEIGHT;
    ctx.fillStyle = C.audioBg;
    ctx.fillRect(KEYS_WIDTH, top, vp.width - KEYS_WIDTH, AUDIO_HEIGHT);
    ctx.fillStyle = C.rulerLine;
    ctx.fillRect(0, top + AUDIO_HEIGHT - 1, vp.width, 1);

    // The label column: the app lays the track's label and controls (volume, mute, file menu) over it,
    // and the hint for an empty lane.
    ctx.fillStyle = C.ruler;
    ctx.fillRect(0, top, KEYS_WIDTH, AUDIO_HEIGHT - 1);

    const track = s.doc.audio;
    if (!track) return;
    this.clipTo(KEYS_WIDTH, top, vp.width - KEYS_WIDTH, AUDIO_HEIGHT - 1);

    const y = top + 5;
    const h = AUDIO_HEIGHT - 11;
    const mid = y + h / 2;
    const source = s.source;
    for (const clip of track.clips) {
      const end = clipEndMs(clip);
      if (end < from || clip.startMs > to) continue;
      const x0 = vp.xOf(clip.startMs);
      const x1 = vp.xOf(end);
      const selected = clip.id === s.selectedClipId;
      ctx.fillStyle = source ? (selected ? C.clipSelected : C.clip) : C.missing;
      ctx.beginPath();
      ctx.roundRect(x0, y, Math.max(2, x1 - x0), h, 5);
      ctx.fill();

      if (source) {
        // Waveform: one column per pixel, from the file's min/max envelope.
        ctx.fillStyle = track.muted ? C.faint : selected ? C.waveSelected : C.wave;
        const scale = (h / 2 - 3) * Math.min(1.6, 0.4 + track.gain);
        const px0 = Math.max(Math.floor(x0), KEYS_WIDTH);
        const px1 = Math.min(Math.ceil(x1), vp.width);
        for (let px = px0; px < px1; px++) {
          const a = clip.sourceStartMs + (vp.msAt(px) - clip.startMs) * clip.rate;
          const b = clip.sourceStartMs + (vp.msAt(px + 1) - clip.startMs) * clip.rate;
          peakBetween(source.peaks, Math.max(clip.sourceStartMs, a), Math.min(clip.sourceEndMs, b), this.peak);
          const top = mid - this.peak.hi * scale;
          ctx.fillRect(px, top, 1, Math.max(1, (this.peak.hi - this.peak.lo) * scale));
        }
      }

      ctx.strokeStyle = selected ? C.waveSelected : C.clipBorder;
      ctx.lineWidth = selected ? 1.5 : 1;
      ctx.beginPath();
      ctx.roundRect(x0 + 0.5, y + 0.5, Math.max(2, x1 - x0 - 1), h - 1, 5);
      ctx.stroke();
      if (selected) {
        // Trim handles.
        ctx.fillStyle = C.waveSelected;
        ctx.fillRect(x0 + 2, mid - 9, 2, 18);
        ctx.fillRect(x1 - 4, mid - 9, 2, 18);
      }

      const label = source
        ? `${track.fileName}${clip.rate !== 1 ? ` · ${Math.round(clip.rate * 100)}% speed` : ''}${source.bufferFor(clip.rate) ? '' : ' · stretching…'}`
        : `Missing audio: load “${track.fileName}” again`;
      ctx.font = `600 11px ${FONT}`;
      ctx.textBaseline = 'top';
      const textX = Math.max(x0 + 7, KEYS_WIDTH + 6);
      if (x1 - textX > 40) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(textX, y, x1 - textX - 6, h);
        ctx.clip();
        ctx.fillStyle = source ? C.text : C.recording;
        ctx.fillText(label, textX, y + 4);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /** Beat lines over the waveform, so lining the audio up with the grid is visible. */
  private drawAudioBeats(s: ViewState, t0: number, t1: number): void {
    if (!s.doc.audio) return;
    const { ctx, vp } = this;
    const beatPx = vp.xOf(s.tempo.tickToMs(t0 + s.doc.ppq)) - vp.xOf(s.tempo.tickToMs(t0));
    this.clipTo(KEYS_WIDTH, RULER_HEIGHT, vp.width - KEYS_WIDTH, AUDIO_HEIGHT - 1);
    s.grid.forEachLine(t0, t1, 0, (tick, kind) => {
      if (kind !== 'bar' && beatPx < 10) return;
      ctx.fillStyle = kind === 'bar' ? C.audioBar : C.audioBeat;
      ctx.fillRect(Math.round(vp.xOf(s.tempo.tickToMs(tick))), RULER_HEIGHT, 1, AUDIO_HEIGHT - 1);
    });
    ctx.restore();
  }

  /** The sustain pedal's presses (the app lays the lane's label and menu over its left end). */
  private drawPedal(s: ViewState, t0: number, t1: number): void {
    const { ctx, vp } = this;
    const top = PEDAL_TOP;
    const h = PEDAL_HEIGHT - 1;
    const w = vp.width - KEYS_WIDTH;
    ctx.fillStyle = C.audioBg;
    ctx.fillRect(KEYS_WIDTH, top, w, h);
    ctx.fillStyle = C.ruler;
    ctx.fillRect(0, top, KEYS_WIDTH, h);
    ctx.fillStyle = C.rulerLine;
    ctx.fillRect(0, top + h, vp.width, 1);
    this.clipTo(KEYS_WIDTH, top, w, h);

    const take = s.takePedal;
    const takeEnd = take ? Math.max(take.fromTick, s.nowTick) : 0;
    const pedal = s.doc.pedal ?? [];
    for (let i = 0; i < pedal.length; i++) {
      const span = pedal[i]!;
      if (span.tick > t1) break;
      if (span.tick + span.durationTicks >= t0) this.drawPress(s, span.tick, span.tick + span.durationTicks, i === s.hotPress ? C.pedalHot : C.pedal, C.pedalEdge);
    }
    if (take && takeEnd > take.fromTick) {
      // The take replaces the pedal it plays over: blank that stretch and show the take's presses instead.
      const x0 = vp.xOf(s.tempo.tickToMs(take.fromTick));
      ctx.fillStyle = C.audioBg;
      ctx.fillRect(x0, top, vp.xOf(s.tempo.tickToMs(takeEnd)) - x0, h);
      ctx.globalAlpha = 0.8;
      for (const span of take.spans) this.drawPress(s, span.tick, span.tick + span.durationTicks, C.take, C.take);
      ctx.globalAlpha = 1;
      if (take.downTick !== null) this.drawPress(s, take.downTick, Math.max(take.downTick + 1, s.nowTick), C.take, C.take);
    }

    s.grid.forEachLine(t0, t1, 0, (tick, kind) => {
      if (kind !== 'bar') return;
      ctx.fillStyle = C.bar;
      ctx.fillRect(Math.round(vp.xOf(s.tempo.tickToMs(tick))), top, 1, h);
    });
    ctx.restore();
  }

  /** A faint wash over the notes inside each run event, in its colour, so it's clear which notes it covers. */
  private drawEventBands(s: ViewState, t0: number, t1: number): void {
    const events = s.doc.events;
    if (!events) return;
    const { ctx, vp } = this;
    this.clipTo(KEYS_WIDTH, vp.notesTop, vp.width - KEYS_WIDTH, vp.notesHeight);
    for (const e of events) {
      if (e.tick > t1) break;
      if (e.tick + e.durationTicks < t0) continue;
      const x0 = vp.xOf(s.tempo.tickToMs(e.tick));
      const x1 = vp.xOf(s.tempo.tickToMs(e.tick + e.durationTicks));
      ctx.fillStyle = e.kind === 'spotlight' ? C.spotlightBand : C.freestyleBand;
      ctx.fillRect(x0, vp.notesTop, x1 - x0, vp.notesHeight);
    }
    ctx.restore();
  }

  /** The run events lane: each event a bar in its colour with its name (the app lays the lane's label and menu over its left end). */
  private drawEvents(s: ViewState, t0: number, t1: number): void {
    const { ctx, vp } = this;
    const top = EVENTS_TOP;
    const h = EVENTS_HEIGHT - 1;
    const w = vp.width - KEYS_WIDTH;
    ctx.fillStyle = C.audioBg;
    ctx.fillRect(KEYS_WIDTH, top, w, h);
    ctx.fillStyle = C.ruler;
    ctx.fillRect(0, top, KEYS_WIDTH, h);
    ctx.fillStyle = C.rulerLine;
    ctx.fillRect(0, top + h, vp.width, 1);
    this.clipTo(KEYS_WIDTH, top, w, h);
    s.grid.forEachLine(t0, t1, 0, (tick, kind) => {
      if (kind !== 'bar') return;
      ctx.fillStyle = C.bar;
      ctx.fillRect(Math.round(vp.xOf(s.tempo.tickToMs(tick))), top, 1, h);
    });
    const events = s.doc.events ?? [];
    ctx.font = `700 10px ${FONT}`;
    ctx.textBaseline = 'middle';
    for (let i = 0; i < events.length; i++) {
      const e = events[i]!;
      if (e.tick > t1) break;
      if (e.tick + e.durationTicks >= t0) this.drawEvent(s, e, i === s.hotEvent);
    }
    ctx.restore();
  }

  private drawEvent(s: ViewState, e: MapEvent, hot: boolean): void {
    const { ctx, vp } = this;
    const spotlight = e.kind === 'spotlight';
    const x0 = vp.xOf(s.tempo.tickToMs(e.tick));
    const x1 = vp.xOf(s.tempo.tickToMs(e.tick + e.durationTicks));
    const width = Math.max(2, x1 - x0 - 1);
    ctx.fillStyle = spotlight ? (hot ? C.spotlightHot : C.spotlight) : hot ? C.freestyleHot : C.freestyle;
    ctx.fillRect(x0, EVENT_Y, width, EVENT_H);
    ctx.fillStyle = spotlight ? C.spotlightEdge : C.freestyleEdge;
    ctx.fillRect(x0, EVENT_Y - 2, 2, EVENT_H + 4);
    ctx.fillRect(x0 + width - 2, EVENT_Y - 2, 2, EVENT_H + 4);
    const label = EVENT_LABELS[e.kind];
    if (width > ctx.measureText(label).width + 16) {
      ctx.fillStyle = spotlight ? C.spotlightText : C.freestyleText;
      ctx.fillText(label, Math.max(x0, KEYS_WIDTH) + 8, EVENT_Y + EVENT_H / 2 + 0.5);
    }
  }

  /** One press: a bar with a bright edge where the pedal went down, so a quick re-pedal shows. */
  private drawPress(s: ViewState, fromTick: number, toTick: number, fill: string, edge: string): void {
    const { ctx, vp } = this;
    const x0 = vp.xOf(s.tempo.tickToMs(fromTick));
    const x1 = vp.xOf(s.tempo.tickToMs(toTick));
    ctx.fillStyle = fill;
    ctx.fillRect(x0, PRESS_Y, Math.max(2, x1 - x0 - 1), PRESS_H);
    ctx.fillStyle = edge;
    ctx.fillRect(x0, PRESS_Y - 3, 2, PRESS_H + 6);
  }

  private drawRuler(s: ViewState, t0: number, t1: number): void {
    const { ctx, vp } = this;
    ctx.fillStyle = C.ruler;
    ctx.fillRect(0, 0, vp.width, RULER_HEIGHT);
    ctx.fillStyle = C.rulerLine;
    ctx.fillRect(0, RULER_HEIGHT - 1, vp.width, 1);

    // Label every Nth bar so numbers never crowd.
    const bar = s.grid.barAt(Math.max(0, t0));
    const barPx = vp.xOf(s.tempo.tickToMs(bar.startTick + bar.beatTicks * bar.beats)) - vp.xOf(s.tempo.tickToMs(bar.startTick));
    let every = 1;
    while (barPx * every < 34 && every < 1024) every *= 2;

    this.clipTo(KEYS_WIDTH, 0, vp.width - KEYS_WIDTH, RULER_HEIGHT);
    ctx.font = `600 11px ${FONT}`;
    ctx.textBaseline = 'middle';
    s.grid.forEachLine(t0, t1, 0, (tick, kind, b) => {
      const x = Math.round(vp.xOf(s.tempo.tickToMs(tick)));
      if (kind === 'bar') {
        const labelled = b.index >= 0 && b.index % every === 0;
        ctx.fillStyle = C.bar;
        ctx.fillRect(x, labelled ? 4 : 14, 1, labelled ? RULER_HEIGHT - 4 : RULER_HEIGHT - 14);
        if (labelled) {
          ctx.fillStyle = C.rulerText;
          ctx.fillText(String(b.index + 1), x + 4, 11);
        }
      } else if (barPx / b.beats >= 8) {
        ctx.fillStyle = C.beat;
        ctx.fillRect(x, RULER_HEIGHT - 6, 1, 6);
      }
    });
    ctx.restore();

    ctx.fillStyle = C.ruler;
    ctx.fillRect(0, 0, KEYS_WIDTH, RULER_HEIGHT - 1);
  }

  private drawKeys(s: ViewState): void {
    const { ctx, vp } = this;
    const { low, high } = vp.visibleNotes();
    const top = vp.notesTop;
    const h = vp.rowHeight;
    const blackWidth = Math.round(KEYS_WIDTH * 0.6);
    this.clipTo(0, top, KEYS_WIDTH, vp.notesHeight);
    ctx.fillStyle = C.keyWhite;
    ctx.fillRect(0, top, KEYS_WIDTH - 1, vp.notesHeight);
    ctx.font = `600 ${Math.min(10, h - 2)}px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';

    for (let n = low; n <= high; n++) {
      const y = vp.rowTop(n);
      const pc = n % 12;
      if (isBlackKey(n)) {
        // The white keys meet halfway across the black key.
        ctx.fillStyle = C.keyLine;
        ctx.fillRect(blackWidth, y + h / 2, KEYS_WIDTH - blackWidth, 1);
        ctx.fillStyle = s.pressed.has(n) ? C.keyPressed : C.keyBlack;
        ctx.fillRect(0, y + 1, blackWidth, h - 2);
      } else {
        if (s.pressed.has(n)) {
          ctx.fillStyle = C.keyPressed;
          const above = n + 1 <= PIANO_HIGH && isBlackKey(n + 1) ? h / 2 : 0;
          const below = n - 1 >= PIANO_LOW && isBlackKey(n - 1) ? h / 2 : 0;
          ctx.fillRect(0, y - above, KEYS_WIDTH - 1, h + above + below);
        }
        if (pc === 4 || pc === 11) {
          ctx.fillStyle = C.keyLine; // E–F and B–C have no black key between them
          ctx.fillRect(0, y, KEYS_WIDTH - 1, 1);
        }
      }
      if (pc === 0 && h >= 8) {
        ctx.fillStyle = C.keyLabel;
        ctx.fillText(noteName(n), KEYS_WIDTH - 5, y + h / 2 + 0.5);
      }
    }
    // Pressed black keys drawn again over any white highlight.
    for (const n of s.pressed) {
      if (!isBlackKey(n) || n < low || n > high) continue;
      ctx.fillStyle = C.keyPressed;
      ctx.fillRect(0, vp.rowTop(n) + 1, blackWidth, h - 2);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = C.rulerLine;
    ctx.fillRect(KEYS_WIDTH - 1, top, 1, vp.notesHeight);
    ctx.restore();
  }

  /**
   * Two cursors, like Reaper: the start marker (violet, flag at the top of
   * the ruler) where playback and recording begin, and while playing the play
   * cursor (white, red when recording) with a triangle at the bottom of the ruler.
   */
  private drawCursors(s: ViewState): void {
    const { ctx, vp } = this;
    const playing = s.transport !== 'stopped';

    const sx = Math.round(vp.xOf(s.startMs)) + 0.5;
    if (sx >= KEYS_WIDTH && sx <= vp.width) {
      ctx.globalAlpha = playing ? 0.65 : 1;
      ctx.fillStyle = C.playhead;
      ctx.fillRect(sx - 0.5, 0, 1, vp.height);
      // Flag hanging from the top of the ruler.
      ctx.beginPath();
      ctx.moveTo(sx - 0.5, 1);
      ctx.lineTo(sx + 8, 1);
      ctx.lineTo(sx + 8, 8);
      ctx.lineTo(sx + 3, 11);
      ctx.lineTo(sx - 0.5, 11);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (!playing) return;
    const x = Math.round(vp.xOf(s.playheadMs)) + 0.5;
    if (x < KEYS_WIDTH || x > vp.width) return;
    ctx.fillStyle = s.transport === 'recording' || s.transport === 'count-in' ? C.recording : C.cursor;
    ctx.fillRect(x - 0.75, RULER_HEIGHT, 1.5, vp.height - RULER_HEIGHT);
    ctx.beginPath();
    ctx.moveTo(x - 6, RULER_HEIGHT - 9);
    ctx.lineTo(x + 6, RULER_HEIGHT - 9);
    ctx.lineTo(x, RULER_HEIGHT);
    ctx.closePath();
    ctx.fill();
  }

  private drawMarquee(s: ViewState): void {
    const m = s.marquee;
    if (!m) return;
    const { ctx } = this;
    const x = Math.min(m.x0, m.x1);
    const y = Math.min(m.y0, m.y1);
    const w = Math.abs(m.x1 - m.x0);
    const h = Math.abs(m.y1 - m.y0);
    ctx.fillStyle = C.marqueeFill;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = C.marqueeLine;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
  }

  // ── Helpers ────────────────────────────────────────────────────────

  private clipTo(x: number, y: number, w: number, h: number): void {
    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.rect(x, y, w, h);
    this.ctx.clip();
  }

  private syncColors(doc: EditorDoc): void {
    if (this.colorsFor === doc.parts) return;
    this.colorsFor = doc.parts;
    this.colors.clear();
    for (const p of doc.parts) {
      this.colors.set(p.id, p.defaultRole !== 'player' ? C.other : p.hand === 'L' ? C.left : p.hand === 'R' ? C.right : C.noHand);
    }
  }

  private resize(): void {
    const rect = this.host.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(rect.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * this.dpr));
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
    this.vp.setSize(rect.width, rect.height);
    this.onResize();
  }
}

function gridColor(kind: GridLineKind): string {
  return kind === 'bar' ? C.bar : kind === 'beat' ? C.beat : C.sub;
}

/** First note starting at or after `tick` (notes sorted by tick). */
function firstFrom(notes: readonly EditorNote[], tick: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid]!.tick < tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
