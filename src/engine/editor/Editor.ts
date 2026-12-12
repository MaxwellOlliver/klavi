import type { AudioStatus, EditorPrefs, EditorStore, TransportState } from '../../state/editorStore';
import type { KlaviStore } from '../../state/store';
import { AccompanimentScheduler, type TimedNote } from '../audio/AccompanimentScheduler';
import { existingAudioEngine, sharedAudioEngine, type AudioEngine } from '../audio/AudioEngine';
import { withMapPedal } from '../audio/sustain';
import { switchSound } from '../audio/switchSound';
import { TransportClock } from '../clock/TransportClock';
import { isTyping, KeyboardInput } from '../input/keyboardInput';
import { MidiInput, type MidiDeviceInfo } from '../input/midiInput';
import type { InputEvent } from '../input/types';
import { importMidi } from '../map/importMidi';
import { PACKAGE_FILE, unpackKlavi } from '../map/klaviPackage';
import { pedalToMs } from '../map/pedal';
import { TempoMap } from '../map/tempo';
import type { SoundId } from '../audio/sounds';
import { DEFAULT_TONE, withSound, type MapTone } from '../map/tone';
import type { Difficulty, Hand, KlaviMap, MapColors, MapEventKind, MeterPoint, PedalSpan, TempoPoint } from '../map/types';
import { parseKlaviMap } from '../map/validate';
import { PIANO_HIGH, PIANO_LOW } from '../render/keyboardLayout';
import { AudioSource, decodeAudioFile, Stretcher, type DecodedAudio } from './AudioSource';
import { AudioTrackPlayer } from './AudioTrackPlayer';
import {
  addNotes,
  addEvent,
  addPress,
  bpmOf,
  clearEvents,
  clearPedal,
  clipAt,
  clipById,
  deleteClip,
  deleteNotes,
  deleteEvent,
  deletePress,
  docFromMap,
  emptyDoc,
  mapFromDoc,
  moveClip,
  moveNotes,
  moveEvent,
  movePress,
  notesInBox,
  partForHand,
  partOf,
  pasteNotes,
  quantizeNotes,
  recordPedal,
  relinkAudio,
  removeAudio,
  resizeNotes,
  setAudioMix,
  setAudioSource,
  setClipIn,
  setColors,
  setCover,
  setDifficulty,
  setClipOut,
  setClipRate,
  setMeta,
  setMeter,
  setNotesPart,
  setEventEdge,
  setEventKind,
  setPressEdge,
  setTempo,
  setTone,
  splitClip,
  stretchClip,
  trimClipEnd,
  trimClipStart,
  type AudioTrack,
  type EditorDoc,
  type EditorNote,
  type NewNote,
} from './doc';
import { EditorView, type TakeNote, type ViewState } from './EditorView';
import { MeterGrid, stepTicks } from './grid';
import { History } from './history';
import { Metronome, WebAudioClick, type BeatSource } from './Metronome';
import { TapTempo } from './tapTempo';

type Gesture =
  | { kind: 'seek'; pendingMs: number | null }
  | { kind: 'audition'; note: number }
  | { kind: 'move'; base: EditorDoc; anchor: EditorNote; ids: Set<number>; startX: number; startY: number; moved: boolean; dNote: number; collapseOnClick: boolean }
  | { kind: 'resize'; base: EditorDoc; anchor: EditorNote; ids: Set<number>; startX: number }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; base: Set<number> }
  | { kind: 'clip-move'; base: EditorDoc; id: number; startX: number; origStartMs: number }
  | { kind: 'clip-trim'; base: EditorDoc; id: number; edge: 'start' | 'end' }
  | { kind: 'clip-stretch'; base: EditorDoc; id: number; edge: 'start' | 'end' }
  /** Dragging a pedal press (body) or where it goes down or comes up (start, end); `from` is that tick at the start. */
  | { kind: 'press'; base: EditorDoc; index: number; edge: 'body' | 'start' | 'end'; from: number; startX: number; moved: boolean }
  /** Dragging a run event, or its start or end, the same way. */
  | { kind: 'event'; base: EditorDoc; index: number; edge: 'body' | 'start' | 'end'; from: number; startX: number; moved: boolean };

interface Recording {
  /** Where the take starts (the playhead when Record was pressed). */
  fromMs: number;
  take: TakeNote[];
  /** Take notes whose key is still down, by pitch. */
  open: Map<number, TakeNote>;
  /** What the take plays on the sustain pedal. */
  pedal: { fromTick: number; spans: PedalSpan[]; downTick: number | null };
  /**
   * Whether the take used the pedal. Only then does it replace the pedal it
   * plays over, so a take on a keyboard without one leaves the pedal alone.
   */
  pedalUsed: boolean;
}

export type PositionListener = (ms: number, bar: number, beat: number) => void;

const AUDIO_FILE = /\.(mp3|ogg|oga|opus|wav|m4a|aac|flac|webm)$/i;
const MIDI_FILE = /\.(mid|midi)$/i;
const MAP_FILE = /\.json$/i;
/** Velocity of notes placed with the mouse. */
const PLACED_VELOCITY = 90;
/** Played by tryTone(): a rising arpeggio, so delay and reverb tails are easy to hear. */
const TRY_PHRASE = [48, 55, 60, 64, 67, 72, 76];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const trackGain = (track: AudioTrack) => (track.muted ? 0 : track.gain);

/**
 * The map editor: a piano roll over the song's tempo grid, with an audio
 * track, a metronome and two ways to add notes (record by playing along, or
 * place with the mouse). Framework-free, like Game: React calls its methods
 * and reads editorStore.
 *
 * Time domains follow the game's rules: recorded notes are timed with
 * clock.fromPerfTime(event timestamp), never frame time; sounds (clicks,
 * accompaniment, audio clips) are scheduled with clock.toCtxTime().
 */
export class Editor {
  private readonly view: EditorView;
  private readonly history = new History<EditorDoc>(emptyDoc());
  private tempo: TempoMap;
  private grid: MeterGrid;
  private tempoOf: readonly TempoPoint[] | null = null;
  private metersOf: readonly MeterPoint[] | null = null;
  /** The doc playback was last synced to. */
  private synced: EditorDoc | null = null;

  private selected = new Set<number>();
  private selectedClipId: number | null = null;
  /** The start marker: where playback and recording begin (Reaper's edit cursor). */
  private startMs = 0;
  /** The play cursor: the current time while playing; sits on the start marker while stopped. */
  private playheadMs = 0;
  private transport: TransportState = 'stopped';
  private recording: Recording | null = null;
  private clipboard: NewNote[] = [];

  private audio: AudioEngine | null = null;
  /** The tone and tempo last handed to the audio engine, so a drag doesn't resend it every frame. */
  private toneSent: { tone: MapTone | undefined; bpm: number } | null = null;
  /** Play a chord once the next sound switch is ready (an instrument was picked, not a map opened). */
  private auditionSound = false;
  private clock: TransportClock | null = null;
  private starting = false;
  private scheduler: AccompanimentScheduler | null = null;
  private metronome: Metronome | null = null;
  private click: WebAudioClick | null = null;
  private trackPlayer: AudioTrackPlayer | null = null;
  private readonly stretcher = new Stretcher();
  private readonly sources = new Map<number, AudioSource>();
  private nextSourceId = 1;
  private audioLoading = false;
  private audioError: string | null = null;

  private gesture: Gesture | null = null;
  private hoverNote: number | null = null;
  /** Index of the pedal press under the pointer. */
  private hoverPress: number | null = null;
  /** Index of the run event under the pointer. */
  private hoverEvent: number | null = null;
  private readonly pressed = new Set<number>();
  /** The sustain pedal, as the last event left it (a take starting with it down records that). */
  private pedalDown = false;
  private readonly tapper = new TapTempo();
  private readonly midi: MidiInput;
  private readonly keyboard: KeyboardInput;
  private readonly unsubscribe: () => void;
  private positionListener: PositionListener | null = null;
  private frameId = 0;
  private destroyed = false;

  /** Reused for every frame. */
  private readonly state: ViewState;

  constructor(
    host: HTMLElement,
    private readonly store: EditorStore,
    private readonly klavi: KlaviStore,
  ) {
    const doc = this.history.present;
    this.tempo = new TempoMap(doc.tempo, doc.ppq);
    this.grid = new MeterGrid(doc.meters, doc.ppq);
    this.state = {
      doc,
      tempo: this.tempo,
      grid: this.grid,
      stepTicks: 0,
      selected: this.selected,
      selectedClipId: null,
      take: [],
      takePedal: null,
      hotPress: null,
      hotEvent: null,
      nowTick: 0,
      playheadMs: 0,
      startMs: 0,
      transport: 'stopped',
      pressed: this.pressed,
      hoverNote: null,
      marquee: null,
      source: null,
    };

    this.view = new EditorView(host, () => this.requestDraw());
    this.view.vp.centerOnNote(64);
    const canvas = this.view.canvas;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);
    canvas.addEventListener('dblclick', this.onDoubleClick);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('visibilitychange', this.onVisibility);

    this.midi = new MidiInput(this.handleInput, this.handleDevices);
    this.keyboard = new KeyboardInput(this.handleInput, (base) => klavi.setState({ keyboardOctaveBase: base }), false);
    this.keyboard.attach(window);
    void this.connectMidi();

    const unsubscribePrefs = store.subscribe((s, prev) => {
      if (s.prefs !== prev.prefs) this.applyPrefs(s.prefs, prev.prefs);
    });
    const unsubscribeSound = klavi.subscribe((s, prev) => {
      if (s.settings.sound === prev.settings.sound) return;
      this.auditionSound = true; // the player picked a new sound: play a chord once it's ready
      this.syncSound(); // (a map with its own sound keeps it)
    });
    this.unsubscribe = () => {
      unsubscribePrefs();
      unsubscribeSound();
    };
    this.changed();
  }

  // ── Documents and files ────────────────────────────────────────────

  /** Start an empty song. */
  newDoc(): void {
    this.loadDoc(emptyDoc());
  }

  loadMap(map: KlaviMap): void {
    const doc = docFromMap(map);
    if (doc.audio) {
      // The audio file is kept next to the map; reuse it if it's already loaded.
      const fileName = doc.audio.fileName;
      const loaded = [...this.sources.values()].reverse().find((s) => s.fileName === fileName);
      if (loaded) doc.audio = relinkAudio(doc, loaded).audio;
    }
    this.loadDoc(doc);
  }

  exportMap(): KlaviMap {
    return mapFromDoc(this.history.present);
  }

  /** The song's decoded audio, for playing the map in the game; null without a loaded track. */
  exportAudio(): DecodedAudio | null {
    return this.history.present.audio ? (this.currentSource()?.decoded ?? null) : null;
  }

  /** The audio file a track plays, for saving the draft. */
  audioFile(sourceId: number): { blob: Blob; name: string } | null {
    const source = this.sources.get(sourceId);
    return source ? { blob: source.blob, name: source.fileName } : null;
  }

  /** Opens a .klavi package (map and song), a .mid, a Klavi map (.json) or an audio file. Maps replace the current song. */
  async openFile(file: File): Promise<void> {
    try {
      if (PACKAGE_FILE.test(file.name)) {
        const { map, audio } = unpackKlavi(new Uint8Array(await file.arrayBuffer()));
        this.loadMap(this.keepingLook(map));
        if (audio) await this.loadAudio(new Blob([audio.bytes as BlobPart]), audio.name);
      } else if (MIDI_FILE.test(file.name)) this.loadMap(this.keepingLook(importMidi(await file.arrayBuffer(), file.name)));
      else if (MAP_FILE.test(file.name)) this.loadMap(this.keepingLook(parseKlaviMap(JSON.parse(await file.text()))));
      else if (file.type.startsWith('audio/') || AUDIO_FILE.test(file.name)) await this.loadAudio(file, file.name);
      else throw new Error('Klavi opens .klavi packages, .mid files, .json maps and audio files (MP3, OGG, WAV…).');
    } catch (err) {
      this.store.setState({ error: `Couldn't open ${file.name}: ${err instanceof Error ? err.message : String(err)}` });
    }
  }

  /** A file opened over this map keeps the map's cover, colours and tone unless it brings its own (a .mid never has any). */
  private keepingLook(map: KlaviMap): KlaviMap {
    const { meta, tone } = this.history.present;
    let kept = map;
    if (meta.cover && !kept.meta.cover) kept = { ...kept, meta: { ...kept.meta, cover: meta.cover } };
    if (meta.colors && !kept.meta.colors) kept = { ...kept, meta: { ...kept.meta, colors: meta.colors } };
    if (tone && !kept.tone) kept = { ...kept, tone };
    return kept;
  }

  static isMapFile(file: File): boolean {
    return PACKAGE_FILE.test(file.name) || MIDI_FILE.test(file.name) || MAP_FILE.test(file.name);
  }

  /**
   * Load the song's audio. If the track's file is missing (after a reload),
   * this relinks it and keeps the clips; otherwise it replaces the track.
   */
  async loadAudio(blob: Blob, fileName: string): Promise<void> {
    this.audioLoading = true;
    this.audioError = null;
    this.publish();
    try {
      const buffer = await decodeAudioFile(sharedAudioEngine().ctx, blob);
      if (this.destroyed) return;
      const id = this.nextSourceId++;
      const source: AudioSource = new AudioSource(id, fileName, blob, buffer, this.stretcher, (error) => this.onStretched(source, error));
      const doc = this.history.present;
      const missing = doc.audio !== null && !this.sources.has(doc.audio.sourceId);
      this.sources.set(id, source);
      // Keep only the files the history can still point at (plus this one); decoded audio is large.
      this.pruneSources(id);
      const info = { id, fileName, durationMs: source.durationMs };
      if (missing) {
        const relinked = relinkAudio(doc, info);
        if (this.history.canUndo) this.history.apply(relinked);
        else this.history.reset(relinked); // restoring a draft: nothing to undo yet
      } else {
        this.history.apply(setAudioSource(doc, info));
      }
    } catch (err) {
      this.audioError = `Couldn't read ${fileName}: ${err instanceof Error ? err.message : 'not a supported audio file'}.`;
    } finally {
      this.audioLoading = false;
    }
    this.changed();
  }

  removeAudioTrack(): void {
    this.selectedClipId = null;
    this.commit(removeAudio(this.history.present));
  }

  /** Forget the recorded pedal (one undo step): playback goes back to ringing notes by itself. */
  clearPedal(): void {
    const doc = this.history.present;
    const next = clearPedal(doc);
    if (next !== doc) this.commit(next);
  }

  /**
   * Add a run event at the start marker (from its bar line), two bars long,
   * or as far as the next event allows. One undo step.
   */
  addEventAtCursor(kind: MapEventKind): void {
    const doc = this.history.present;
    const start = Math.max(0, this.grid.barAt(Math.max(0, this.tempo.msToTick(this.startMs))).startTick);
    const next = addEvent(doc, start, this.eventLengthAt(start), kind);
    if (next !== doc) this.commit(next);
  }

  /** Remove every run event (one undo step). */
  clearEvents(): void {
    const doc = this.history.present;
    const next = clearEvents(doc);
    if (next !== doc) this.commit(next);
  }

  /** A new event lasts two bars. */
  private eventLengthAt(tick: number): number {
    const bar = this.grid.barAt(tick);
    return bar.beatTicks * bar.beats * 2;
  }

  // ── Transport ──────────────────────────────────────────────────────

  /** Space: play from the start marker, or stop (the play cursor goes back to the start marker). */
  togglePlay(): void {
    if (this.clock || this.starting) this.stop();
    else void this.play();
  }

  async play(fromMs = this.startMs): Promise<void> {
    if (this.clock || this.starting) return;
    this.starting = true;
    const audio = await this.enableAudio();
    const cancelled = !this.starting; // stop() while the piano was loading
    this.starting = false;
    if (!audio || cancelled || this.destroyed || this.clock) {
      this.recording = null;
      return;
    }
    const prefs = this.prefs;
    const clock = new TransportClock(audio.ctx);
    clock.seek(fromMs);
    this.clock = clock;
    this.scheduler = new AccompanimentScheduler(clock, this.timedNotes(), audio.accompaniment);
    this.click ??= new WebAudioClick(audio.ctx);
    this.click.volume = prefs.metronomeVolume;
    this.metronome = new Metronome(clock, this.beats, this.click);
    this.metronome.enabled = prefs.metronome;
    this.metronome.forceUntilMs = this.recording && prefs.countIn ? this.recording.fromMs : Number.NEGATIVE_INFINITY;
    this.trackPlayer ??= new AudioTrackPlayer(audio.ctx);

    clock.play();
    this.scheduler.start();
    this.metronome.start();
    this.scheduleTrack(clock, this.history.present.audio);
    this.synced = this.history.present;
    this.setTransport(this.recording ? (fromMs < this.recording.fromMs ? 'count-in' : 'recording') : 'playing');
    this.requestDraw();
  }

  /**
   * Stop playback or recording (a take in progress is kept). The play cursor
   * goes back to the start marker, ready for another take, like Reaper.
   */
  stop(): void {
    this.starting = false;
    const clock = this.clock;
    if (!clock) {
      this.recording = null;
      return;
    }
    if (this.recording) this.finishRecording(clock.nowMs());
    this.scheduler?.dispose();
    this.metronome?.dispose();
    this.trackPlayer?.stop();
    this.scheduler = null;
    this.metronome = null;
    this.clock = null;
    this.playheadMs = this.startMs;
    this.view.vp.follow(this.startMs); // bring the start marker back into view
    this.setTransport('stopped');
    this.emitPosition();
    this.requestDraw();
  }

  /** Shift+Space: stop where we are and move the start marker there, so Play continues from it. */
  pauseHere(): void {
    const at = this.clock ? Math.max(0, this.clock.nowMs()) : null;
    this.stop();
    if (at !== null) this.setStart(at);
  }

  /**
   * Move the start marker (click or drag on the ruler). While playing,
   * playback jumps there; while recording, the take carries on and the
   * marker only says where the next one starts.
   */
  setStart(ms: number): void {
    this.startMs = Math.max(0, ms);
    if (this.clock && !this.recording) {
      this.stop();
      void this.play();
    } else if (!this.clock) {
      this.playheadMs = this.startMs;
    }
    this.emitPosition();
    this.requestDraw();
  }

  /** Home: start marker back to the beginning of the song. */
  toStart(): void {
    this.setStart(0);
    this.view.vp.scrollMs = -200;
    this.view.vp.clamp();
  }

  /**
   * Record from the start marker (R). With count-in on, playback starts a bar
   * early with the metronome forced on. Pressing again stops, keeps the take
   * and sends the play cursor back to the start marker.
   */
  async toggleRecord(): Promise<void> {
    if (this.recording) {
      this.stop();
      return;
    }
    if (this.clock) this.stop();
    const fromMs = this.startMs;
    const countInMs = this.prefs.countIn ? this.countInBefore(fromMs) : 0;
    const fromTick = Math.max(0, Math.round(this.tempo.msToTick(fromMs)));
    const down = this.pedalDown;
    this.recording = { fromMs, take: [], open: new Map(), pedal: { fromTick, spans: [], downTick: down ? fromTick : null }, pedalUsed: down };
    await this.play(fromMs - countInMs);
  }

  /** Call `listener` with the play cursor whenever it moves (every frame while playing). */
  onPosition(listener: PositionListener | null): void {
    this.positionListener = listener;
    this.emitPosition();
  }

  // ── Editing commands ───────────────────────────────────────────────

  undo(): void {
    if (this.gesture || !this.history.undo()) return;
    this.changed();
  }

  redo(): void {
    if (this.gesture || !this.history.redo()) return;
    this.changed();
  }

  deleteSelection(): void {
    const doc = this.history.present;
    if (this.selected.size > 0) {
      const ids = this.selected;
      this.selected = new Set();
      this.commit(deleteNotes(doc, ids));
    } else if (this.selectedClipId !== null) {
      const id = this.selectedClipId;
      this.selectedClipId = null;
      this.commit(deleteClip(doc, id));
    }
  }

  selectAll(): void {
    this.selected = new Set(this.history.present.notes.map((n) => n.id));
    this.selectedClipId = null;
    this.changed(false);
  }

  clearSelection(): void {
    this.selected = new Set();
    this.selectedClipId = null;
    this.changed(false);
  }

  /** Snap the selected notes to the grid (1/16 when the grid is off). */
  quantizeSelection(): void {
    if (this.selected.size === 0) return;
    const doc = this.history.present;
    const step = this.stepTicks() || stepTicks(doc.ppq, 16);
    this.commit(quantizeNotes(doc, this.selected, (t) => this.grid.snap(t, step), step));
  }

  setSelectionHand(hand: Hand): void {
    const doc = this.history.present;
    this.commit(setNotesPart(doc, this.selected, partForHand(doc, hand).id));
  }

  copy(): void {
    this.clipboard = this.selectedNotes().map(({ id: _id, ...n }) => n);
  }

  cut(): void {
    this.copy();
    this.deleteSelection();
  }

  /** Paste at the cursor (the start marker, or the play cursor while playing). */
  paste(): void {
    if (this.clipboard.length === 0) return;
    const at = this.snapTick(this.tempo.msToTick(this.cursorMs()), 'round', false);
    const { doc, ids } = pasteNotes(this.history.present, this.clipboard, Math.max(0, at));
    this.selected = new Set(ids);
    this.commit(doc);
  }

  /** Copy the selection to just after itself. */
  duplicate(): void {
    const notes = this.selectedNotes();
    if (notes.length === 0) return;
    const start = Math.min(...notes.map((n) => n.tick));
    const end = Math.max(...notes.map((n) => n.tick + n.durationTicks));
    const step = this.stepTicks();
    const span = step > 0 ? Math.ceil((end - start) / step - 1e-6) * step : end - start;
    const { doc, ids } = pasteNotes(
      this.history.present,
      notes.map(({ id: _id, ...n }) => n),
      start + span,
    );
    this.selected = new Set(ids);
    this.commit(doc);
  }

  /** Arrow keys: move the selection by grid steps and semitones (or the start marker, with nothing selected). */
  nudge(steps: number, semitones: number): void {
    const doc = this.history.present;
    const step = this.stepTicks() || stepTicks(doc.ppq, 16);
    if (this.selected.size === 0) {
      if (steps !== 0) this.setStart(this.tempo.tickToMs(this.snapTick(this.tempo.msToTick(this.startMs) + steps * step, 'round', false)));
      return;
    }
    const next = moveNotes(doc, this.selected, steps * step, semitones);
    this.commit(next, 'nudge');
    if (semitones !== 0) {
      const first = next.notes.find((n) => this.selected.has(n.id));
      if (first) this.audition(first.note, first.velocity);
    }
  }

  setBpm(bpm: number): void {
    this.commit(setTempo(this.history.present, bpm), 'tempo');
  }

  setMeter(beats: number, unit: number): void {
    this.commit(setMeter(this.history.present, beats, unit));
  }

  /** Tap tempo: tap along with the song (or in your head); from the third tap the tempo follows. */
  tap(atMs: number): void {
    const bpm = this.tapper.tap(atMs);
    this.store.setState({ taps: this.tapper.count });
    if (bpm !== null) this.commit(setTempo(this.history.present, Math.round(bpm)), 'tap');
  }

  setMeta(patch: Partial<EditorDoc['meta']>): void {
    this.commit(setMeta(this.history.present, patch), 'meta');
  }

  /** Set the map's cover image (a data URL that passes isCoverImage), or remove it with null. One undo step. */
  setCover(cover: string | null): void {
    const doc = this.history.present;
    const next = setCover(doc, cover);
    if (next !== doc) this.commit(next);
  }

  /** Set the difficulty song select shows (1–5), or go back to its estimate with null. One undo step. */
  setDifficulty(difficulty: Difficulty | null): void {
    const doc = this.history.present;
    const next = setDifficulty(doc, difficulty);
    if (next !== doc) this.commit(next);
  }

  /**
   * Set the map's colours, its tile when it has no cover, or null for a hue
   * from its id. A slider drag passes a `coalesce` key, so it's one undo step.
   */
  setColors(colors: MapColors | null, coalesce?: string): void {
    const doc = this.history.present;
    const next = setColors(doc, colors);
    if (next !== doc) this.commit(next, coalesce);
  }

  /**
   * Set the map's effects. Knob turns pass a `coalesce` key (one per knob),
   * so a whole turn is one undo step; presets and switches are a step each.
   */
  setTone(tone: MapTone, coalesce?: string): void {
    this.commit(setTone(this.history.present, tone), coalesce);
  }

  /**
   * Set the map's instrument, saved in its tone; null plays it on the
   * player's own sound. One undo step. The new sound loads (the old one plays
   * meanwhile) and plays a chord when it's ready. Call from the click.
   */
  setInstrument(sound: SoundId | null): void {
    const doc = this.history.present;
    if ((doc.tone?.sound ?? null) === sound) return;
    this.auditionSound = true;
    this.commit(setTone(doc, withSound(doc.tone ?? DEFAULT_TONE, sound)));
  }

  /** Play a short phrase through the tone, to hear it without a keyboard. Call from a click. */
  async tryTone(): Promise<void> {
    const audio = this.audio ?? (await this.enableAudio());
    audio?.audition(TRY_PHRASE, 84, 1.1, 0.13);
  }

  selectClip(id: number | null): void {
    this.selectedClipId = id;
    if (id !== null) this.selected = new Set();
    this.changed(false);
  }

  setClipStart(id: number, ms: number): void {
    this.commit(moveClip(this.history.present, id, ms), 'clip-start');
  }

  setClipSpeed(id: number, rate: number): void {
    this.commit(setClipRate(this.history.present, id, rate), 'clip-rate');
  }

  setClipIn(id: number, sourceMs: number): void {
    this.commit(setClipIn(this.history.present, id, sourceMs), 'clip-in');
  }

  setClipOut(id: number, sourceMs: number): void {
    this.commit(setClipOut(this.history.present, id, sourceMs), 'clip-out');
  }

  /** Cut the clip under the cursor in two (B). */
  splitClipAtPlayhead(): void {
    const doc = this.history.present;
    const at = this.cursorMs();
    const clip = clipAt(doc, at, this.selectedClipId);
    if (!clip) return;
    const { doc: next, rightId } = splitClip(doc, clip.id, at);
    if (rightId === null) return;
    this.selectedClipId = rightId;
    this.selected = new Set();
    this.commit(next);
  }

  setAudioMix(patch: { gain?: number; muted?: boolean }): void {
    this.commit(setAudioMix(this.history.present, patch), 'mix');
  }

  zoom(factor: number): void {
    this.view.vp.zoomAt(factor);
    this.requestDraw();
  }

  destroy(): void {
    this.destroyed = true;
    this.stop();
    this.unsubscribe();
    const canvas = this.view.canvas;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerCancel);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    canvas.removeEventListener('wheel', this.onWheel);
    canvas.removeEventListener('contextmenu', this.onContextMenu);
    canvas.removeEventListener('dblclick', this.onDoubleClick);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.frameId) cancelAnimationFrame(this.frameId);
    this.keyboard.dispose();
    this.midi.dispose();
    this.view.destroy();
    this.stretcher.dispose();
    this.click?.dispose();
    this.trackPlayer?.dispose();
    this.audio?.allNotesOff(); // the engine itself is shared with the game
    (this.audio ?? existingAudioEngine())?.setTone(undefined, 120); // whatever opens next sets its own
  }

  // ── Audio and MIDI ─────────────────────────────────────────────────

  /** Unlock audio and load the chosen sound. Call from a click or key press. */
  async enableAudio(): Promise<AudioEngine | null> {
    const audio = sharedAudioEngine();
    audio.liveSound = this.klavi.getState().settings.liveSound;
    await audio.resume();
    if (!audio.isLoaded) {
      audio.setSound(this.wantedSound());
      this.store.setState({ piano: { loading: true, loaded: 0, total: 0 } });
      try {
        await audio.load((p) => this.store.setState({ piano: { loading: true, loaded: p.loaded, total: p.total } }));
      } catch (err) {
        this.store.setState({ error: `Could not load the piano samples (${err instanceof Error ? err.message : String(err)}). Check your connection.` });
        return null;
      } finally {
        this.store.setState({ piano: { loading: false, loaded: 0, total: 0 } });
      }
    }
    this.klavi.setState({ audioReady: true });
    this.audio = audio;
    if (this.destroyed) return null;
    this.syncSound(); // the game may have left another song's sound loaded
    this.toneSent = null;
    this.syncTone();
    return audio;
  }

  private async connectMidi(): Promise<void> {
    const setMidi = (patch: Partial<ReturnType<KlaviStore['getState']>['midi']>) =>
      this.klavi.setState((s) => ({ midi: { ...s.midi, ...patch } }));
    if (!MidiInput.isSupported()) {
      setMidi({ status: 'unsupported', error: null });
      return;
    }
    setMidi({ status: 'requesting', error: null });
    try {
      await this.midi.connect();
      setMidi({ status: 'ready' });
    } catch (err) {
      setMidi({ status: 'denied', error: err instanceof Error ? err.message : String(err) });
    }
  }

  private readonly handleDevices = (devices: MidiDeviceInfo[]): void => {
    const { midi } = this.klavi.getState();
    const active = devices.some((d) => d.key === midi.active) ? midi.active : (devices[0]?.key ?? null);
    this.klavi.setState({ midi: { ...midi, devices, active } });
  };

  private readonly handleInput = (event: InputEvent): void => {
    // The sound may have been loaded by the sound picker or the game, not by a click here.
    const audio = this.audio ?? existingAudioEngine();
    switch (event.kind) {
      case 'noteon':
        this.pressed.add(event.note);
        audio?.noteOn(event.note, event.velocity);
        this.recordNoteOn(event.note, event.velocity, event.perfMs);
        break;
      case 'noteoff':
        this.pressed.delete(event.note);
        audio?.noteOff(event.note);
        this.recordNoteOff(event.note, event.perfMs);
        break;
      case 'sustain':
        audio?.setSustain(event.down);
        this.pedalDown = event.down;
        this.recordSustain(event.down, event.perfMs);
        break;
    }
    this.requestDraw();
  };

  private recordNoteOn(note: number, velocity: number, perfMs: number): void {
    const { recording, clock } = this;
    if (!recording || !clock) return;
    const ms = clock.fromPerfTime(perfMs) - this.klavi.getState().settings.inputOffsetMs;
    // A note played a little before the take starts (eager after the count-in) still counts.
    const beatMs = this.tempo.tickToMs(this.tempo.msToTick(recording.fromMs) + this.history.present.ppq) - recording.fromMs;
    if (ms < recording.fromMs - beatMs / 2) return;
    const tick = Math.max(0, Math.round(this.tempo.msToTick(ms)));
    if (recording.open.has(note)) this.closeTakeNote(recording, note, tick); // struck again without a note-off
    const taken: TakeNote = { note, velocity, tick, endTick: null, partId: this.partForNote(note) };
    recording.take.push(taken);
    recording.open.set(note, taken);
  }

  private recordNoteOff(note: number, perfMs: number): void {
    const { recording, clock } = this;
    if (!recording || !clock) return;
    const ms = clock.fromPerfTime(perfMs) - this.klavi.getState().settings.inputOffsetMs;
    this.closeTakeNote(recording, note, Math.round(this.tempo.msToTick(ms)));
  }

  private recordSustain(down: boolean, perfMs: number): void {
    const { recording, clock } = this;
    if (!recording) return;
    const pedal = recording.pedal;
    // Pressed or let go before playback starts (the piano still loading) or during the count-in: the take starts with the pedal that way.
    const ms = clock ? clock.fromPerfTime(perfMs) - this.klavi.getState().settings.inputOffsetMs : null;
    const tick = ms === null ? pedal.fromTick : Math.max(pedal.fromTick, Math.round(this.tempo.msToTick(ms)));
    recording.pedalUsed = true;
    if (down && pedal.downTick === null) pedal.downTick = tick;
    else if (!down && pedal.downTick !== null) {
      if (tick > pedal.downTick) pedal.spans.push({ tick: pedal.downTick, durationTicks: tick - pedal.downTick });
      pedal.downTick = null;
    }
  }

  private closeTakeNote(recording: Recording, note: number, tick: number): void {
    const open = recording.open.get(note);
    if (!open) return;
    open.endTick = Math.max(open.tick + 1, tick);
    recording.open.delete(note);
  }

  /**
   * Stop recording at song time `ms`: close held notes and add the take as one
   * undoable step, its notes selected. If the take used the pedal, what it
   * played replaces the pedal from the take's start to here, in the same step.
   */
  private finishRecording(ms: number): void {
    const recording = this.recording;
    this.recording = null;
    if (!recording) return;
    const endTick = Math.round(this.tempo.msToTick(ms));
    for (const note of [...recording.open.keys()]) this.closeTakeNote(recording, note, endTick);
    let doc = this.history.present;
    if (recording.take.length > 0) {
      const added = addNotes(
        doc,
        recording.take.map((n) => ({ tick: n.tick, note: n.note, durationTicks: (n.endTick ?? n.tick + 1) - n.tick, velocity: n.velocity, partId: n.partId })),
      );
      doc = added.doc;
      this.selected = new Set(added.ids);
      this.selectedClipId = null;
    }
    const { fromTick, spans, downTick } = recording.pedal;
    if (recording.pedalUsed && endTick > fromTick) {
      const take = downTick === null ? spans : [...spans, { tick: downTick, durationTicks: endTick - downTick }];
      doc = recordPedal(doc, fromTick, endTick, take);
    }
    if (doc !== this.history.present) this.commit(doc);
  }

  private onStretched(source: AudioSource, error?: string): void {
    if (error) this.audioError = `Couldn't change the speed: ${error}`;
    if (this.clock && source === this.currentSource()) this.trackPlayer?.hold(); // start the clips that were waiting for this speed
    this.publish();
    this.requestDraw();
  }

  /** Play a pitch briefly (placing, dragging, clicking a key). */
  private audition(note: number, velocity = PLACED_VELOCITY): void {
    if (this.audio) this.audio.preview(note, velocity);
    else void this.enableAudio().then((a) => a?.preview(note, velocity));
  }

  // ── Pointer ────────────────────────────────────────────────────────

  private local(e: MouseEvent): { x: number; y: number } {
    const r = this.view.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.gesture) return;
    const { x, y } = this.local(e);
    const doc = this.history.present;
    const vp = this.view.vp;
    const region = vp.region(x, y);
    // Let shortcuts reach the editor instead of a sidebar field that kept focus.
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
    if (!this.audio) void this.enableAudio(); // this is a user gesture: unlock audio and start loading the piano

    if (e.button === 2) {
      // Right-click deletes a note or a pedal press.
      const hit = region === 'notes' ? this.view.hitNote(x, y, doc, this.tempo) : null;
      if (hit) {
        this.selected.delete(hit.note.id);
        this.commit(deleteNotes(doc, new Set([hit.note.id])));
      }
      const press = region === 'pedal' ? this.view.hitPress(x, y, doc, this.tempo) : null;
      if (press) {
        this.hoverPress = null;
        this.commit(deletePress(doc, press.index));
      }
      const event = region === 'events' ? this.view.hitEvent(x, y, doc, this.tempo) : null;
      if (event) {
        this.hoverEvent = null;
        this.commit(deleteEvent(doc, event.index));
      }
      return;
    }
    if (e.button !== 0) return;

    if (region === 'ruler') {
      this.gesture = { kind: 'seek', pendingMs: null };
      this.seekGesture(this.snapMs(vp.msAt(x), e.altKey));
    } else if (region === 'keys') {
      const note = vp.noteAt(y);
      this.gesture = { kind: 'audition', note };
      this.audition(note);
    } else if (region === 'audio') {
      this.pointerDownAudio(e, x, y, doc);
    } else if (region === 'pedal') {
      this.pointerDownPedal(x, y, doc);
    } else if (region === 'events') {
      this.pointerDownEvent(x, y, doc);
    } else if (region === 'notes') {
      this.pointerDownNotes(e, x, y, doc);
    }
    if (this.gesture) this.view.canvas.setPointerCapture(e.pointerId);
    this.requestDraw();
  };

  private pointerDownAudio(e: PointerEvent, x: number, y: number, doc: EditorDoc): void {
    const hit = this.view.hitClip(x, y, doc);
    this.selected = new Set();
    this.selectedClipId = hit?.clip.id ?? null;
    if (hit) {
      this.history.begin();
      const { id } = hit.clip;
      if (hit.edge === 'body') this.gesture = { kind: 'clip-move', base: doc, id, startX: x, origStartMs: hit.clip.startMs };
      else if (e.altKey) this.gesture = { kind: 'clip-stretch', base: doc, id, edge: hit.edge };
      else this.gesture = { kind: 'clip-trim', base: doc, id, edge: hit.edge };
    }
    this.changed(false);
  }

  /** On a pedal press: drag it, or drag where it goes down or comes up. Double-clicking empty lane adds one (onDoubleClick). */
  private pointerDownPedal(x: number, y: number, doc: EditorDoc): void {
    const hit = this.view.hitPress(x, y, doc, this.tempo);
    const press = hit ? doc.pedal?.[hit.index] : undefined;
    if (!hit || !press) return;
    this.history.begin();
    const from = hit.edge === 'end' ? press.tick + press.durationTicks : press.tick;
    this.gesture = { kind: 'press', base: doc, index: hit.index, edge: hit.edge, from, startX: x, moved: false };
  }

  /** On a run event: drag it, or drag its start or end. Double-clicking adds one or switches its kind (onDoubleClick). */
  private pointerDownEvent(x: number, y: number, doc: EditorDoc): void {
    const hit = this.view.hitEvent(x, y, doc, this.tempo);
    const event = hit ? doc.events?.[hit.index] : undefined;
    if (!hit || !event) return;
    this.history.begin();
    const from = hit.edge === 'end' ? event.tick + event.durationTicks : event.tick;
    this.gesture = { kind: 'event', base: doc, index: hit.index, edge: hit.edge, from, startX: x, moved: false };
  }

  private pointerDownNotes(e: PointerEvent, x: number, y: number, doc: EditorDoc): void {
    const hit = this.view.hitNote(x, y, doc, this.tempo);
    this.selectedClipId = null;

    if (hit) {
      const { id } = hit.note;
      if (e.shiftKey && hit.edge === 'body') {
        if (this.selected.has(id)) this.selected.delete(id);
        else this.selected.add(id);
        this.changed(false);
        return;
      }
      const wasSelected = this.selected.has(id);
      if (!wasSelected) this.selected = new Set([id]);
      this.history.begin();
      const ids = new Set(this.selected);
      this.gesture =
        hit.edge === 'end'
          ? { kind: 'resize', base: doc, anchor: hit.note, ids, startX: x }
          : { kind: 'move', base: doc, anchor: hit.note, ids, startX: x, startY: y, moved: false, dNote: 0, collapseOnClick: wasSelected && ids.size > 1 };
      this.audition(hit.note.note, hit.note.velocity);
      this.changed(false);
      return;
    }

    // Empty grid: a click clears the selection, a drag selects a box (Shift adds to it). A double-click adds a note (onDoubleClick).
    if (!e.shiftKey) this.selected = new Set();
    this.gesture = { kind: 'marquee', x0: x, y0: y, x1: x, y1: y, base: new Set(this.selected) };
    this.changed(false);
  }

  /**
   * Double-clicking empty grid adds a note in that lane, like Reaper's MIDI
   * editor: at the grid line before the pointer (anywhere with Alt), as long
   * as the Length setting, in the hand the Hand setting gives. Drag it to move
   * it or change its lane, drag its end to resize it.
   */
  private readonly onDoubleClick = (e: MouseEvent): void => {
    if (e.button !== 0 || this.gesture) return;
    const { x, y } = this.local(e);
    const vp = this.view.vp;
    const doc = this.history.present;
    if (vp.region(x, y) === 'events') {
      // On an event, switch it between Spotlight and Freestyle; on empty lane, add a Spotlight two bars long from the grid line before the pointer.
      const hit = this.view.hitEvent(x, y, doc, this.tempo);
      const event = hit ? doc.events?.[hit.index] : undefined;
      const tick = Math.max(0, this.snapTick(this.tickAt(x), 'floor', e.altKey));
      const next = hit && event ? setEventKind(doc, hit.index, event.kind === 'spotlight' ? 'freestyle' : 'spotlight') : addEvent(doc, tick, this.eventLengthAt(tick), 'spotlight');
      if (next !== doc) this.commit(next);
      this.updateHover(x, y, e);
      return;
    }
    if (vp.region(x, y) === 'pedal') {
      // A press as long as a note added here would be, from the grid line before the pointer.
      if (this.view.hitPress(x, y, doc, this.tempo)) return;
      const next = addPress(doc, Math.max(0, this.snapTick(this.tickAt(x), 'floor', e.altKey)), this.noteLengthTicks());
      if (next !== doc) this.commit(next);
      this.updateHover(x, y, e);
      return;
    }
    if (vp.region(x, y) !== 'notes' || this.view.hitNote(x, y, doc, this.tempo)) return;
    const note = vp.noteAt(y);
    const tick = Math.max(0, this.snapTick(this.tickAt(x), 'floor', e.altKey));
    const { doc: added, ids } = addNotes(doc, [
      { tick, note, durationTicks: this.noteLengthTicks(), velocity: PLACED_VELOCITY, partId: this.partForNote(note) },
    ]);
    this.selected = new Set(ids);
    this.commit(added);
    this.audition(note);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const { x, y } = this.local(e);
    const g = this.gesture;
    if (!g) {
      this.updateHover(x, y, e);
      return;
    }
    const vp = this.view.vp;
    const doc = this.history.present;
    switch (g.kind) {
      case 'seek':
        this.seekGesture(this.snapMs(vp.msAt(x), e.altKey));
        return;
      case 'audition': {
        const note = vp.noteAt(y);
        if (note !== g.note) {
          g.note = note;
          this.audition(note);
        }
        return;
      }
      case 'move': {
        if (!g.moved && Math.hypot(x - g.startX, y - g.startY) < 3) return;
        g.moved = true;
        const tick = this.snapTick(g.anchor.tick + this.tickAt(x) - this.tickAt(g.startX), 'round', e.altKey);
        const dNote = vp.noteAt(y) - vp.noteAt(g.startY);
        this.history.preview(moveNotes(g.base, g.ids, tick - g.anchor.tick, dNote));
        if (dNote !== g.dNote) {
          g.dNote = dNote;
          this.audition(clamp(g.anchor.note + dNote, PIANO_LOW, PIANO_HIGH), g.anchor.velocity);
        }
        break;
      }
      case 'resize': {
        const end = g.anchor.tick + g.anchor.durationTicks;
        const newEnd = this.snapTick(end + this.tickAt(x) - this.tickAt(g.startX), 'round', e.altKey);
        this.history.preview(resizeNotes(g.base, g.ids, newEnd - end, this.minNoteTicks(e.altKey)));
        break;
      }
      case 'marquee': {
        g.x1 = x;
        g.y1 = y;
        const from = this.tickAt(Math.min(g.x0, g.x1));
        const to = this.tickAt(Math.max(g.x0, g.x1));
        const ids = notesInBox(doc, from, to, vp.noteAt(Math.max(g.y0, g.y1)), vp.noteAt(Math.min(g.y0, g.y1)));
        this.selected = new Set([...g.base, ...ids]);
        break;
      }
      case 'clip-move': {
        const start = g.origStartMs + vp.msAt(x) - vp.msAt(g.startX);
        this.history.preview(moveClip(g.base, g.id, e.shiftKey ? this.snapMs(start, false) : start));
        break;
      }
      case 'clip-trim': {
        const ms = e.shiftKey ? this.snapMs(vp.msAt(x), false) : vp.msAt(x);
        const duration = g.base.audio?.sourceDurationMs ?? 0;
        this.history.preview(g.edge === 'start' ? trimClipStart(g.base, g.id, ms) : trimClipEnd(g.base, g.id, ms, duration));
        break;
      }
      case 'clip-stretch': {
        const ms = e.shiftKey ? this.snapMs(vp.msAt(x), false) : vp.msAt(x);
        this.history.preview(stretchClip(g.base, g.id, g.edge, ms));
        break;
      }
      case 'press': {
        // Only once the pointer has really moved, so a click doesn't snap an off-grid press to the grid.
        if (!g.moved && Math.abs(x - g.startX) < 3) return;
        g.moved = true;
        const tick = this.snapTick(g.from + this.tickAt(x) - this.tickAt(g.startX), 'round', e.altKey);
        this.history.preview(
          g.edge === 'body' ? movePress(g.base, g.index, tick - g.from) : setPressEdge(g.base, g.index, g.edge, tick, this.minNoteTicks(e.altKey)),
        );
        break;
      }
      case 'event': {
        if (!g.moved && Math.abs(x - g.startX) < 3) return;
        g.moved = true;
        const tick = this.snapTick(g.from + this.tickAt(x) - this.tickAt(g.startX), 'round', e.altKey);
        this.history.preview(
          g.edge === 'body' ? moveEvent(g.base, g.index, tick - g.from) : setEventEdge(g.base, g.index, g.edge, tick, this.minNoteTicks(e.altKey)),
        );
        break;
      }
    }
    this.changed(false);
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const g = this.gesture;
    if (!g) return;
    this.gesture = null;
    if (this.view.canvas.hasPointerCapture(e.pointerId)) this.view.canvas.releasePointerCapture(e.pointerId);
    if (g.kind === 'seek') {
      if (g.pendingMs !== null) this.setStart(g.pendingMs);
    } else if (g.kind === 'move' && !g.moved && g.collapseOnClick) {
      this.selected = new Set([g.anchor.id]); // a click on a selected note selects just it
    }
    this.history.end();
    this.changed();
    const { x, y } = this.local(e);
    this.updateHover(x, y, e);
  };

  private readonly onPointerCancel = (): void => {
    if (!this.gesture) return;
    this.gesture = null;
    this.history.cancel();
    this.changed();
  };

  private readonly onPointerLeave = (): void => {
    if (this.gesture) return;
    this.hoverNote = null;
    this.hoverPress = null;
    this.hoverEvent = null;
    this.requestDraw();
  };

  private readonly onContextMenu = (e: MouseEvent): void => e.preventDefault();

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const { x, y } = this.local(e);
    const vp = this.view.vp;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? vp.height : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    if (e.ctrlKey || e.metaKey) vp.zoomAt(Math.exp(-dy * 0.0025), x);
    else if (e.altKey) vp.zoomRowsAt(Math.exp(-dy * 0.0025), y);
    else if (e.shiftKey) vp.scrollBy(dy || dx, 0);
    else if (vp.region(x, y) === 'notes' || vp.region(x, y) === 'keys') vp.scrollBy(dx, dy);
    else vp.scrollBy(dx || dy, 0);
    this.updateHover(x, y, e);
    this.requestDraw();
  };

  /** While dragging on the ruler: move the start marker now when stopped, or once released when playing. */
  private seekGesture(ms: number): void {
    const g = this.gesture;
    if (this.clock && g?.kind === 'seek') g.pendingMs = ms;
    else this.setStart(ms);
  }

  private updateHover(x: number, y: number, e: MouseEvent): void {
    const vp = this.view.vp;
    const doc = this.history.present;
    const region = vp.region(x, y);
    let cursor = 'default';
    let hoverNote: number | null = null;
    let hoverPress: number | null = null;
    let hoverEvent: number | null = null;
    if (region === 'pedal') {
      const hit = this.view.hitPress(x, y, doc, this.tempo);
      if (hit) {
        hoverPress = hit.index;
        cursor = hit.edge === 'body' ? 'grab' : 'ew-resize';
      }
    } else if (region === 'events') {
      const hit = this.view.hitEvent(x, y, doc, this.tempo);
      if (hit) {
        hoverEvent = hit.index;
        cursor = hit.edge === 'body' ? 'grab' : 'ew-resize';
      }
    } else if (region === 'notes') {
      hoverNote = vp.noteAt(y);
      const hit = this.view.hitNote(x, y, doc, this.tempo);
      if (hit) cursor = hit.edge === 'end' ? 'ew-resize' : 'grab';
    } else if (region === 'audio') {
      const hit = this.view.hitClip(x, y, doc);
      if (hit) cursor = hit.edge === 'body' ? 'grab' : e.altKey ? 'col-resize' : 'ew-resize';
    } else if (region === 'ruler' || region === 'keys') {
      cursor = 'pointer';
    }
    this.view.canvas.style.cursor = cursor;
    if (hoverNote !== this.hoverNote || hoverPress !== this.hoverPress || hoverEvent !== this.hoverEvent) {
      this.hoverNote = hoverNote;
      this.hoverPress = hoverPress;
      this.hoverEvent = hoverEvent;
      this.requestDraw();
    }
  }

  // ── Keyboard shortcuts ─────────────────────────────────────────────
  // The computer-keyboard piano uses A–' and Z/X, so shortcuts avoid those letters.

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (isTyping(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const handled = (() => {
      // [ and ] move the selected notes to the left or right hand. Matched by the character typed,
      // not the key's position, since [ and ] sit on different keys in other layouts (ABNT2…).
      if ((e.key === '[' || e.key === ']') && !mod && this.selected.size > 0) {
        this.setSelectionHand(e.key === '[' ? 'L' : 'R');
        return true;
      }
      switch (e.code) {
        case 'Space':
          if (e.repeat) return true;
          if (e.shiftKey) this.pauseHere();
          else if (this.recording) this.stop();
          else this.togglePlay();
          return true;
        case 'KeyR':
          if (mod || e.repeat) return false;
          void this.toggleRecord();
          return true;
        case 'KeyM':
          if (mod) return false;
          this.setPrefs({ metronome: !this.prefs.metronome });
          return true;
        case 'KeyQ':
          if (mod) return false;
          this.quantizeSelection();
          return true;
        case 'KeyB':
          if (mod) return false;
          this.splitClipAtPlayhead();
          return true;
        case 'Delete':
        case 'Backspace':
          this.deleteSelection();
          return true;
        case 'KeyZ':
          if (!mod) return false;
          if (e.shiftKey) this.redo();
          else this.undo();
          return true;
        case 'KeyY':
          if (!mod) return false;
          this.redo();
          return true;
        case 'KeyA':
          if (!mod) return false;
          this.selectAll();
          return true;
        case 'KeyC':
          if (!mod) return false;
          this.copy();
          return true;
        case 'KeyX':
          if (!mod) return false;
          this.cut();
          return true;
        case 'KeyV':
          if (!mod) return false;
          this.paste();
          return true;
        case 'KeyD':
          if (!mod) return false;
          this.duplicate();
          return true;
        case 'ArrowLeft':
        case 'ArrowRight':
          this.nudge(e.code === 'ArrowLeft' ? -1 : 1, 0);
          return true;
        case 'ArrowUp':
        case 'ArrowDown':
          this.nudge(0, (e.code === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1));
          return true;
        case 'Home':
          this.toStart();
          return true;
        case 'Escape':
          if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return false; // closes the dialog, nothing else
          if (this.gesture) this.onPointerCancel();
          else if (this.clock) this.stop();
          else this.clearSelection();
          return true;
        case 'Equal':
        case 'NumpadAdd':
          this.zoom(1.25);
          return true;
        case 'Minus':
        case 'NumpadSubtract':
          this.zoom(0.8);
          return true;
        default:
          return false;
      }
    })();
    if (handled) e.preventDefault();
    if (!this.audio && handled) void this.enableAudio();
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    // Keep Space from also clicking whichever button has focus.
    if (e.code === 'Space' && !isTyping(e.target)) e.preventDefault();
  };

  private readonly onVisibility = (): void => {
    if (document.hidden) this.stop();
  };

  // ── Internals ──────────────────────────────────────────────────────

  private get prefs(): EditorPrefs {
    return this.store.getState().prefs;
  }

  private setPrefs(patch: Partial<EditorPrefs>): void {
    this.store.setState((s) => ({ prefs: { ...s.prefs, ...patch } }));
  }

  private applyPrefs(next: EditorPrefs, prev: EditorPrefs): void {
    if (this.metronome) this.metronome.enabled = next.metronome;
    if (this.click) this.click.volume = next.metronomeVolume;
    if (next.hearNotes !== prev.hearNotes) this.scheduler?.replaceNotes(this.timedNotes());
    this.requestDraw();
  }

  private loadDoc(doc: EditorDoc): void {
    this.stop();
    this.history.reset(doc);
    this.selected = new Set();
    this.selectedClipId = null;
    this.startMs = 0;
    this.playheadMs = 0;
    this.audioError = null;
    this.store.setState({ error: null });
    const vp = this.view.vp;
    vp.scrollMs = -200;
    if (doc.notes.length) {
      const pitches = doc.notes.map((n) => n.note).sort((a, b) => a - b);
      vp.centerOnNote(pitches[Math.floor(pitches.length / 2)]!);
    } else {
      vp.centerOnNote(64);
    }
    vp.clamp();
    this.changed();
    this.emitPosition();
  }

  /** One undoable edit. */
  private commit(next: EditorDoc, coalesce?: string): void {
    this.history.apply(next, coalesce);
    this.changed();
  }

  /**
   * After the doc or selection changes. `settled` = not in the middle of a
   * drag: also bring playback in line with the doc.
   */
  private changed(settled = true): void {
    const doc = this.history.present;
    if (doc.tempo !== this.tempoOf || this.tempo.ppq !== doc.ppq) {
      this.tempo = new TempoMap(doc.tempo, doc.ppq);
      this.tempoOf = doc.tempo;
    }
    if (doc.meters !== this.metersOf || this.grid.ppq !== doc.ppq) {
      this.grid = new MeterGrid(doc.meters, doc.ppq);
      this.metersOf = doc.meters;
    }
    if (settled) {
      if (this.selected.size > 0) {
        const alive = new Set(doc.notes.map((n) => n.id));
        for (const id of this.selected) if (!alive.has(id)) this.selected.delete(id);
      }
      if (this.selectedClipId !== null && !clipById(doc, this.selectedClipId)) this.selectedClipId = null;
      this.syncPlayback(doc);
    }
    this.syncTone();
    this.syncSound();
    this.publish();
    this.emitPosition();
    this.requestDraw();
  }

  /** The sound the map plays on: its own instrument, else the player's. */
  private wantedSound(): SoundId {
    return this.history.present.tone?.sound ?? this.klavi.getState().settings.sound;
  }

  /**
   * Switch the audio engine to the map's sound when it changed (opening a
   * map, picking an instrument, undo). The previous sound plays until the new
   * one is ready; only a picked instrument plays a chord when it is.
   */
  private syncSound(): void {
    const audition = this.auditionSound;
    this.auditionSound = false;
    const audio = this.audio ?? existingAudioEngine();
    const wanted = this.wantedSound();
    if (audio && audio.sound !== wanted) switchSound(audio, this.klavi, wanted, audition);
  }

  /** Hand the map's tone to the audio engine when it or the tempo (for synced delays) changed. */
  private syncTone(): void {
    const audio = this.audio ?? existingAudioEngine();
    const doc = this.history.present;
    const bpm = bpmOf(doc);
    if (!audio || (this.toneSent && this.toneSent.tone === doc.tone && this.toneSent.bpm === bpm)) return;
    audio.setTone(doc.tone, bpm);
    this.toneSent = { tone: doc.tone, bpm };
  }

  private syncPlayback(doc: EditorDoc): void {
    const prev = this.synced;
    this.synced = doc;
    const source = this.currentSource();
    if (source && doc.audio) {
      for (const c of doc.audio.clips) source.bufferFor(c.rate); // start rendering new speeds now, not on play
      source.retain(doc.audio.clips.map((c) => c.rate));
    }
    const clock = this.clock;
    if (!clock || !prev) return;
    if (prev.notes !== doc.notes || prev.tempo !== doc.tempo || prev.pedal !== doc.pedal) this.scheduler?.replaceNotes(this.timedNotes());
    if (prev.tempo !== doc.tempo || prev.meters !== doc.meters) this.metronome?.resync();
    if (prev.audio !== doc.audio) {
      const sameClips = prev.audio?.clips === doc.audio?.clips && prev.audio?.sourceId === doc.audio?.sourceId;
      if (sameClips && doc.audio) this.trackPlayer?.setGain(trackGain(doc.audio));
      else this.scheduleTrack(clock, doc.audio);
    }
  }

  private publish(): void {
    const doc = this.history.present;
    let count = 0;
    let hand: 'R' | 'L' | 'mixed' | null = null;
    if (this.selected.size > 0) {
      for (const n of doc.notes) {
        if (!this.selected.has(n.id)) continue;
        count++;
        const h = partOf(doc, n.partId)?.hand ?? null;
        const noteHand = h === 'R' || h === 'L' ? h : 'mixed';
        hand = hand === null ? noteHand : hand === noteHand ? hand : 'mixed';
      }
    }
    const source = this.currentSource();
    const status: AudioStatus = this.audioLoading ? 'loading' : this.audioError ? 'error' : !doc.audio ? 'none' : source ? 'ready' : 'missing';
    const s = this.store.getState();
    const audio =
      s.audio.status === status && s.audio.message === this.audioError && s.audio.stretching === (source?.isStretching ?? false)
        ? s.audio
        : { status, message: this.audioError, stretching: source?.isStretching ?? false };
    const selection = s.selection.count === count && s.selection.hand === hand ? s.selection : { count, hand };
    this.store.setState({
      doc,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      selection,
      selectedClipId: this.selectedClipId,
      audio,
    });
  }

  private setTransport(transport: TransportState): void {
    if (this.transport === transport) return;
    this.transport = transport;
    this.store.setState({ transport });
  }

  private emitPosition(): void {
    if (!this.positionListener) return;
    const ms = this.playheadMs;
    const { bar, beat } = this.grid.position(this.tempo.msToTick(ms));
    this.positionListener(ms, bar, beat);
  }

  private requestDraw(): void {
    if (!this.frameId && !this.destroyed) this.frameId = requestAnimationFrame(this.frame);
  }

  private readonly frame = (): void => {
    this.frameId = 0;
    const clock = this.clock;
    if (clock) {
      const now = clock.nowMs();
      this.playheadMs = now;
      if (this.recording && this.transport === 'count-in' && now >= this.recording.fromMs) this.setTransport('recording');
      if (this.gesture?.kind !== 'seek') this.view.vp.follow(Math.max(0, now));
      this.emitPosition();
      this.trackPlayer?.check();
    }

    const s = this.state;
    const doc = this.history.present;
    s.doc = doc;
    s.tempo = this.tempo;
    s.grid = this.grid;
    s.stepTicks = this.stepTicks();
    s.selected = this.selected;
    s.selectedClipId = this.selectedClipId;
    s.take = this.recording?.take ?? [];
    s.takePedal = this.recording?.pedalUsed ? this.recording.pedal : null;
    s.nowTick = this.tempo.msToTick(this.playheadMs);
    s.playheadMs = this.playheadMs;
    s.startMs = this.startMs;
    s.transport = this.transport;
    s.hoverNote = this.hoverNote;
    const g = this.gesture;
    s.marquee = g?.kind === 'marquee' ? g : null;
    s.hotPress = g?.kind === 'press' ? g.index : this.hoverPress;
    s.hotEvent = g?.kind === 'event' ? g.index : this.hoverEvent;
    s.source = this.currentSource();
    this.view.draw(s);

    if (clock) this.requestDraw();
  };

  /** Play the track's clips from the clock's position. */
  private scheduleTrack(clock: TransportClock, track: AudioTrack | null): void {
    if (!this.trackPlayer) return;
    if (track) this.trackPlayer.setGain(trackGain(track));
    this.trackPlayer.schedule(clock, track?.clips ?? [], track ? this.currentSource() : null);
  }

  /** Where edits at "the cursor" happen: the play cursor while playing, else the start marker. */
  private cursorMs(): number {
    return this.clock ? Math.max(0, this.playheadMs) : this.startMs;
  }

  private currentSource(): AudioSource | null {
    const track = this.history.present.audio;
    return track ? (this.sources.get(track.sourceId) ?? null) : null;
  }

  /** Drop decoded files nothing in the history plays any more. */
  private pruneSources(keep: number): void {
    if (this.sources.size <= 2) return;
    const current = this.history.present.audio?.sourceId;
    for (const id of [...this.sources.keys()].slice(0, -2)) if (id !== keep && id !== current) this.sources.delete(id);
  }

  /** The notes playback plays, through the recorded pedal, or ringing as if it were down when there's none. */
  private timedNotes(): TimedNote[] {
    if (!this.prefs.hearNotes) return [];
    const doc = this.history.present;
    return withMapPedal(
      doc.notes.map((n) => {
        const timeMs = this.tempo.tickToMs(n.tick);
        return { timeMs, durationMs: this.tempo.tickToMs(n.tick + n.durationTicks) - timeMs, note: n.note, velocity: n.velocity };
      }),
      doc.pedal ? pedalToMs(doc.pedal, this.tempo) : null,
    );
  }

  /** The metronome's clicks: grid beats, accented on bar lines (but not a pickup's, which is an upbeat). */
  private readonly beats: BeatSource = (fromMs, toMs, visit) => {
    const { tempo, grid } = this;
    grid.forEachLine(tempo.msToTick(fromMs), tempo.msToTick(toMs), 0, (tick, kind, bar) => {
      const ms = tempo.tickToMs(tick);
      if (ms >= fromMs && ms < toMs) visit(ms, kind === 'bar' && !(bar.index === 0 && grid.pickupEnd > 0));
    });
  };

  /** How long a one-bar count-in into `ms` lasts (see `MeterGrid.countInStart`). */
  private countInBefore(ms: number): number {
    return ms - this.tempo.tickToMs(this.grid.countInStart(this.tempo.msToTick(ms)));
  }

  private selectedNotes(): EditorNote[] {
    return this.history.present.notes.filter((n) => this.selected.has(n.id));
  }

  private partForNote(note: number): string {
    const doc = this.history.present;
    const hand = this.prefs.hand;
    return partForHand(doc, hand === 'auto' ? (note >= 60 ? 'R' : 'L') : hand).id;
  }

  private stepTicks(): number {
    return stepTicks(this.history.present.ppq, this.prefs.snap);
  }

  private noteLengthTicks(): number {
    const { ppq } = this.history.present;
    const length = this.prefs.noteLength;
    return length > 0 ? stepTicks(ppq, length) : this.stepTicks() || ppq;
  }

  /** Shortest a note can be drawn or resized: a grid step, or with Alt (`free`) a 1/128 note, still wide enough to grab. */
  private minNoteTicks(free = false): number {
    const { ppq } = this.history.present;
    if (free) return Math.max(1, Math.round(ppq / 32));
    return this.stepTicks() || ppq / 16;
  }

  private tickAt(x: number): number {
    return this.tempo.msToTick(this.view.vp.msAt(x));
  }

  /** Snap to the grid; `free` (Alt held) or a grid that's off snaps to whole ticks only. */
  private snapTick(tick: number, mode: 'round' | 'floor' | 'ceil', free: boolean): number {
    const step = this.stepTicks();
    return free || step === 0 ? Math.round(tick) : this.grid.snap(tick, step, mode);
  }

  private snapMs(ms: number, free: boolean): number {
    if (free || this.stepTicks() === 0) return ms;
    return this.tempo.tickToMs(this.snapTick(this.tempo.msToTick(ms), 'round', false));
  }
}
