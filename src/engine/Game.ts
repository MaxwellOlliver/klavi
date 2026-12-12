import type { KeyboardProfile, KlaviStore, Results, Settings } from '../state/store';
import { AccompanimentScheduler, type TimedNote } from './audio/AccompanimentScheduler';
import { existingAudioEngine, sharedAudioEngine, type AudioEngine } from './audio/AudioEngine';
import { withMapPedal, withPedal } from './audio/sustain';
import { soundInfo, type SoundId } from './audio/sounds';
import { switchSound } from './audio/switchSound';
import { COUNT_BEAT_MS, COUNT_BEATS, COUNT_MS } from './clock/countdown';
import { TransportClock } from './clock/TransportClock';
import { AudioSource, Stretcher, type DecodedAudio } from './editor/AudioSource';
import { AudioTrackPlayer } from './editor/AudioTrackPlayer';
import { WebAudioClick } from './editor/Metronome';
import { KeyboardInput } from './input/keyboardInput';
import { MidiInput, type MidiDeviceInfo } from './input/midiInput';
import type { InputEvent } from './input/types';
import { AutoPlayer } from './judge/AutoPlayer';
import { DEFAULT_WINDOWS, gradeFor, Judge, type JudgeEvent, type Judgment, type JudgeStats, type PressEvent } from './judge/Judge';
import { countsInOnResume, FULL_HEALTH, healthAfter, isFailed, MODE_NAMES, waitsAtChords, type PlayMode } from './judge/modes';
import { compileMap, type CompiledChart, type PlayNote } from './map/compile';
import { eventKindAt } from './map/events';
import { mapFingerprint } from './map/fingerprint';
import { previewStartMs } from './map/songStats';
import type { KlaviMap } from './map/types';
import { activeKeyboard } from './range/activeKeyboard';
import { followOctaveShift, type KeyRange } from './range/keyRange';
import { RangeSetup } from './range/RangeSetup';
import { Renderer, type FrameState } from './render/Renderer';

/** Song time that passes after the last note before results show. */
const OUTRO_MS = 1500;
/** Minimum lead-in so the first notes fall in from the top of the screen. */
const MIN_LEAD_IN_MS = 1500;
/** The song's recording fades out this fast when the results show. */
const FINISH_FADE_S = 0.6;
/** Loudness of the tick on each number of the count before a paused run goes on (0…1). */
const COUNT_CLICK_VOLUME = 0.4;

const toTimedNote = (n: PlayNote): TimedNote => ({
  timeMs: n.timeMs,
  durationMs: n.endMs - n.timeMs,
  note: n.note,
  velocity: n.velocity,
});

const HAND_LABELS = { both: 'Both hands', R: 'Right hand', L: 'Left hand' } as const;
/** The score so far and where the song is, read once when the pause menu opens. */
export interface RunSnapshot {
  /** The score: points with run events' multipliers. */
  points: number;
  accuracy: number;
  combo: number;
  /** Song ms, from 0. */
  positionMs: number;
  durationMs: number;
  mode: PlayMode;
  /** Survival health 0…1, or null in the other modes. */
  health: number | null;
}

/**
 * Wires the engine together: input → judge → renderer, transport clock →
 * accompaniment scheduler. Framework-free; the React shell only calls its
 * methods and reads the store.
 */
export class Game {
  private audio: AudioEngine | null = null;
  private map: KlaviMap | null = null;
  private chart: CompiledChart | null = null;
  private judge: Judge | null = null;
  private clock: TransportClock | null = null;
  private scheduler: AccompanimentScheduler | null = null;
  /** The mode of the current run, fixed when it starts (settings.mode can change while song select is up). */
  private runMode: PlayMode = 'normal';
  /** Survival health, 0…1. */
  private health = FULL_HEALTH;
  /** Plays the player's part in auto mode; null otherwise. */
  private autoPlayer: AutoPlayer | null = null;
  private destroyed = false;
  private rangeSetup: RangeSetup | null = null;
  /** What the keyboard in use sends right now, or null if unknown. */
  private keyboardRange: KeyRange | null = null;
  /** The map's recording (map.audio's file), or null when the map has none or it wasn't handed over. */
  private songAudio: AudioSource | null = null;
  private songAudioId = 1;
  private stretcher: Stretcher | null = null;
  private track: AudioTrackPlayer | null = null;
  /** A song playing while the player browses (song select), on its own clock. */
  private preview: { clock: TransportClock; scheduler: AccompanimentScheduler } | null = null;
  /** The loaded map's fingerprint, worked out once per map (hands changes republish the song). */
  private fingerprintOf: { map: KlaviMap; fingerprint: string } | null = null;
  /** While a paused run counts 3, 2, 1 (status 'resuming'): when it goes on, in perf ms. Null otherwise. */
  private resumeAtPerf: number | null = null;
  /** Ticks the numbers of that count; made the first time. */
  private countClick: WebAudioClick | null = null;

  private readonly pressed = new Set<number>();
  private readonly hint = new Set<number>();
  private readonly midi: MidiInput;
  private readonly keyboard: KeyboardInput;
  private readonly unsubscribe: () => void;

  /** Reused every frame so rendering allocates nothing. */
  private readonly frame: FrameState = {
    nowMs: 0,
    scrollMs: 2000,
    pressed: this.pressed,
    hint: this.hint,
    judgmentOf: (i: number): Judgment | undefined => this.judge?.judgmentOf(i),
    statsVersion: 0,
    getStats: (): JudgeStats | null => this.judge?.stats ?? null,
    waiting: false,
    health: Number.NaN,
    countdownMs: Number.NaN,
  };

  static async create(host: HTMLElement, store: KlaviStore): Promise<Game> {
    const renderer = await Renderer.create(host);
    return new Game(renderer, store);
  }

  private constructor(
    private readonly renderer: Renderer,
    private readonly store: KlaviStore,
  ) {
    this.midi = new MidiInput(this.handleInput, this.handleDevices);
    this.keyboard = new KeyboardInput(this.handleInput, (base) => store.setState({ keyboardOctaveBase: base }));
    this.keyboard.attach(window);
    this.unsubscribe = store.subscribe((state, prev) => {
      if (state.settings !== prev.settings) this.applySettings(state.settings, prev.settings);
      if (state.midi !== prev.midi || state.keyboards !== prev.keyboards || state.octaveShift !== prev.octaveShift) this.syncKeyboard();
    });
    this.syncKeyboard();
    document.addEventListener('visibilitychange', this.handleVisibility);
    renderer.app.ticker.add(this.tick);
    void this.connectMidi();
  }

  async connectMidi(): Promise<void> {
    const setMidi = (patch: Partial<ReturnType<KlaviStore['getState']>['midi']>) =>
      this.store.setState((s) => ({ midi: { ...s.midi, ...patch } }));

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

  /**
   * Load a song. `audio` is the decoded file of the map's audio track (from
   * the editor; maps don't contain it), played along in time with the notes.
   */
  loadMap(map: KlaviMap, audio: DecodedAudio | null = null): void {
    this.stopPlayback();
    this.map = map;
    this.setSongAudio(map.audio && audio?.fileName === map.audio.fileName ? audio : null);
    void this.renderer.setCover(map.meta.cover ?? null); // behind the notes; song select covers it until a run
    this.renderer.setNoteColors(map.meta.colors ?? null);
    this.syncTone();
    this.syncSound();
    this.prepareChart();
    this.publishSong();
    this.store.setState({ status: 'ready', results: null, error: null });
    this.maybeOfferRangeSetup();
  }

  /**
   * Creates and unlocks audio, then loads the song's sound (the map's own, or
   * the player's). Call from a click or key press.
   */
  async enableAudio(): Promise<AudioEngine | null> {
    const audio = (this.audio ??= sharedAudioEngine());
    const sound = this.wantedSound();
    audio.liveSound = this.store.getState().settings.liveSound;
    audio.setSound(sound);
    await audio.resume();
    if (audio.playingSound !== sound) {
      const previous = this.store.getState().status;
      this.store.setState({ status: 'loading-audio', audioProgress: { loaded: 0, total: 0 } });
      try {
        await audio.load((p) => this.store.setState({ audioProgress: { loaded: p.loaded, total: p.total } }));
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        if (!audio.isLoaded) {
          this.fail(`Could not load the ${soundInfo(sound).name.toLowerCase()} samples (${reason}). Check your connection and try again.`);
          return null;
        }
        // The song's own sound didn't load, but another one did: play on with that.
        this.store.setState({ soundError: `Couldn't load ${soundInfo(sound).name} (${reason}), so this song plays on the previous sound.` });
      }
      this.store.setState({ status: previous === 'loading-audio' ? 'ready' : previous, audioProgress: null, audioReady: true });
    } else if (!this.store.getState().audioReady) {
      this.store.setState({ audioReady: true });
    }
    if (this.destroyed) return null;
    this.syncTone();
    return audio;
  }

  async start(): Promise<void> {
    if (!this.map || this.rangeSetup) return;
    this.stopPlayback();
    const audio = await this.enableAudio();
    if (!audio || !this.map) return;
    if (!(await this.songAudioReady())) return;

    const settings = this.store.getState().settings;
    this.runMode = settings.mode;
    this.health = FULL_HEALTH;
    this.prepareChart();
    const chart = this.chart!;
    const auto = this.runMode === 'auto';

    const clock = new TransportClock(audio.ctx);
    clock.seek(-Math.max(MIN_LEAD_IN_MS, settings.scrollMs));
    clock.setRate(settings.rate);
    this.clock = clock;
    this.syncTone(); // at this run's speed, for tempo-synced delays
    // In auto play the game plays the player's part too, and it plays through the map's pedal if one was recorded.
    const played = (auto ? chart.notes : chart.accompaniment).map(toTimedNote);
    this.scheduler = new AccompanimentScheduler(clock, chart.pedal ? withPedal(played, chart.pedal) : played, audio.accompaniment);
    this.autoPlayer = auto ? new AutoPlayer(chart.player) : null;
    this.track ??= new AudioTrackPlayer(audio.ctx);

    this.syncBarrier();
    this.publishHud();
    clock.play();
    this.scheduler.start();
    this.scheduleTrack();
    this.store.setState({ status: 'playing', results: null, error: null });
  }

  /**
   * Play the loaded song for browsing, from just before its first note, through
   * the chosen sound. Loads the sound quietly if it isn't yet (call it from a
   * click or key press so audio can start). Anything else that plays stops it.
   */
  async startPreview(): Promise<void> {
    this.stopPreview();
    const map = this.map;
    if (!map || this.clock || this.rangeSetup) return;
    const audio = (this.audio ??= sharedAudioEngine());
    audio.liveSound = this.store.getState().settings.liveSound;
    audio.setSound(this.wantedSound());
    try {
      await audio.resume();
      await audio.load(); // the song's sound, if it brings its own
    } catch {
      if (!audio.isLoaded) return; // no preview; Start reports the problem if it persists
    }
    const chart = this.chart;
    if (this.destroyed || this.map !== map || !chart || this.clock || this.rangeSetup) return;
    this.stopPreview(); // a newer preview may have started while this one waited
    this.syncTone();
    const clock = new TransportClock(audio.ctx);
    clock.seek(previewStartMs(chart));
    // With the map's recorded pedal, or, without one, ringing notes as if it were down.
    const scheduler = new AccompanimentScheduler(clock, withMapPedal(chart.notes.map(toTimedNote), chart.pedal), audio.accompaniment);
    clock.play();
    scheduler.start();
    // The song's recording plays along when the game has it (a map sent from Studio).
    if (this.songAudio && map.audio) {
      const track = (this.track ??= new AudioTrackPlayer(audio.ctx));
      track.setGain(map.audio.gain);
      track.schedule(clock, map.audio.clips, this.songAudio);
    }
    this.preview = { clock, scheduler };
    this.store.setState({ previewing: true });
  }

  stopPreview(): void {
    if (!this.preview) return;
    this.preview.scheduler.dispose();
    this.preview = null;
    this.audio?.accompaniment.stop();
    this.track?.stop();
    this.store.setState({ previewing: false });
  }

  /** Stop drawing while another screen covers the game (song select), and start again. */
  setRendering(on: boolean): void {
    const { ticker } = this.renderer.app;
    if (on && !ticker.started) ticker.start();
    else if (!on && ticker.started) ticker.stop();
  }

  /** The score so far and the song position, or null outside a run. */
  runSnapshot(): RunSnapshot | null {
    const { judge, clock, chart } = this;
    if (!judge || !clock || !chart) return null;
    const stats = judge.stats;
    return {
      points: stats.score,
      accuracy: stats.accuracy,
      combo: stats.combo,
      positionMs: Math.max(0, clock.nowMs()),
      durationMs: chart.durationMs,
      mode: this.runMode,
      health: this.runMode === 'survival' ? this.health : null,
    };
  }

  pause(): void {
    const { status } = this.store.getState();
    if (status === 'resuming') {
      // Back to the pause menu in the middle of the count: the song hasn't moved yet.
      this.cancelCount();
      this.store.setState({ status: 'paused' });
      return;
    }
    if (status !== 'playing' || !this.clock) return;
    this.clock.pause();
    this.scheduler?.resync();
    this.track?.stop();
    this.store.setState({ status: 'paused' });
  }

  /**
   * Go on with a paused run. A scored run counts 3, 2, 1 first (status
   * 'resuming'), with a tick on each number, over the still playfield, so the
   * player can find the keys again before the notes move: the song goes on
   * where the next tick would be.
   */
  resume(): void {
    const { clock, audio } = this;
    if (this.store.getState().status !== 'paused' || !clock) return;
    if (!audio || !countsInOnResume(this.runMode)) {
      this.goOn();
      return;
    }
    const now = performance.now();
    this.resumeAtPerf = now + COUNT_MS;
    const click = (this.countClick ??= new WebAudioClick(audio.ctx));
    click.volume = COUNT_CLICK_VOLUME;
    for (let i = 0; i < COUNT_BEATS; i++) click.click(clock.perfToCtxTime(now + i * COUNT_BEAT_MS), false);
    this.store.setState({ status: 'resuming' });
  }

  togglePause(): void {
    const { status } = this.store.getState();
    if (status === 'playing' || status === 'resuming') this.pause();
    else if (status === 'paused') this.resume();
  }

  /** Stop and go back to the start of the song, ready to play again. */
  stop(): void {
    this.stopPlayback();
    if (this.map) {
      this.prepareChart();
      this.store.setState({ status: 'ready' });
    }
    this.maybeOfferRangeSetup();
  }

  /** The keyboard range setup in progress (the setup screen drives it), or null. */
  get keyboardSetup(): RangeSetup | null {
    return this.rangeSetup;
  }

  /**
   * Measure a keyboard's range. `device` limits it to one device; null takes
   * whichever device plays first. Stops the song if one is running.
   */
  beginRangeSetup(device: string | null = null): void {
    const { status } = this.store.getState();
    if (status === 'playing' || status === 'paused' || status === 'resuming') this.stop();
    this.openRangeSetup(device, false);
  }

  /** Save the measured range and close the setup. */
  saveRangeSetup(): void {
    const result = this.rangeSetup?.result();
    if (!result) return;
    const { midi, keyboards, octaveShift } = this.store.getState();
    const name = midi.devices.find((d) => d.key === result.device)?.name ?? keyboards[result.device]?.name ?? 'MIDI keyboard';
    const { [result.device]: _measuredAgain, ...otherShifts } = octaveShift;
    this.store.setState({ keyboards: { ...keyboards, [result.device]: { name, range: result.range } }, octaveShift: otherShifts });
    this.closeRangeSetup();
  }

  /**
   * Close the setup without saving. If it opened by itself for a new keyboard,
   * connected keyboards that are still unmeasured are remembered as skipped,
   * so it doesn't keep coming back (they can still be measured from settings).
   */
  closeRangeSetup(): void {
    const setup = this.rangeSetup;
    if (!setup) return;
    this.rangeSetup = null;
    if (setup.state.firstTime) {
      const { midi, keyboards } = this.store.getState();
      const skipped: Record<string, KeyboardProfile> = {};
      for (const d of midi.devices) if (!(d.key in keyboards)) skipped[d.key] = { name: d.name, range: null };
      if (Object.keys(skipped).length) this.store.setState({ keyboards: { ...keyboards, ...skipped } });
    }
    this.store.setState({ rangeSetup: null });
  }

  /** Forget the octave shift inferred for a keyboard this session. */
  resetOctaveShift(device: string): void {
    const { [device]: _reset, ...rest } = this.store.getState().octaveShift;
    this.store.setState({ octaveShift: rest });
  }

  destroy(): void {
    this.destroyed = true;
    this.unsubscribe();
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.renderer.app.ticker.remove(this.tick);
    this.stopPlayback();
    this.countClick?.dispose();
    this.countClick = null;
    this.track?.dispose();
    this.track = null;
    this.stretcher?.dispose();
    this.songAudio = null;
    this.keyboard.dispose();
    this.midi.dispose();
    this.renderer.destroy();
    // The audio engine is shared with the editor (see sharedAudioEngine): silence it, don't close it.
    this.audio?.allNotesOff();
    (this.audio ?? existingAudioEngine())?.setTone(undefined, 120); // whatever opens next sets its own
    this.audio = null;
  }

  /** The loaded map, e.g. to open it in the editor. */
  get currentMap(): KlaviMap | null {
    return this.map;
  }

  /** The loaded map's recording, to load the same song again later. */
  get currentAudio(): DecodedAudio | null {
    return this.songAudio?.decoded ?? null;
  }

  private readonly tick = (): void => {
    const perfNow = performance.now();
    if (this.resumeAtPerf !== null && perfNow >= this.resumeAtPerf) this.goOn(this.resumeAtPerf);
    const { settings, status } = this.store.getState();
    const { clock, judge, chart } = this;

    if (clock && judge && chart && status === 'playing') {
      const now = clock.nowMs();
      this.autoPlayer?.update(now, this.pressed, this.autoPress);
      for (const event of judge.update(now)) this.onJudged(event);
      this.track?.check(); // keeps the recording on the transport if the audio clock stalls
      this.syncBarrier();
      if (now > chart.durationMs + OUTRO_MS || (judge.finished && now > chart.durationMs)) this.finish();
    }

    const waiting = !!clock?.isWaiting && waitsAtChords(this.runMode);
    if (waiting && judge) judge.pendingChordNotes(this.hint);
    else this.hint.clear();

    const frame = this.frame;
    frame.nowMs = clock ? clock.nowMs() : -settings.scrollMs * 0.5;
    frame.scrollMs = settings.scrollMs;
    frame.statsVersion = judge?.version ?? -1;
    frame.waiting = waiting;
    frame.health = clock && this.runMode === 'survival' ? this.health : Number.NaN;
    frame.countdownMs = this.resumeAtPerf === null ? Number.NaN : this.resumeAtPerf - perfNow;
    this.renderer.render(frame);
  };

  /** Auto play: Klavi plays the note right on time (Freestyle notes too, as written). */
  private readonly autoPress = (n: PlayNote): void => {
    const event = this.judge?.press(n.note, n.timeMs);
    if (event) this.onPressed(event);
  };

  /** A press the judge matched to a note: judged, or a Freestyle note played as written (never judged). */
  private onPressed(event: PressEvent): void {
    if (event.judgment === null) this.renderer.flashAsWritten(event);
    else this.onJudged(event);
  }

  /** Every judgment goes through here: the label on the key, and survival health. */
  private onJudged(event: JudgeEvent): void {
    this.renderer.flashJudgment(event);
    if (this.runMode !== 'survival') return;
    this.health = healthAfter(this.health, event.judgment);
    if (isFailed(this.health)) this.finish(true);
  }

  private readonly handleInput = (event: InputEvent): void => {
    // Whoever loaded the sound (Start, the sound picker, the editor), the player hears their keys.
    const audio = this.audio ?? existingAudioEngine();
    switch (event.kind) {
      case 'noteon':
        this.pressed.add(event.note);
        audio?.noteOn(event.note, event.velocity);
        if (event.device !== undefined) {
          this.trackDevice(event.device, event.note);
          this.rangeSetup?.noteOn(event.note, event.device);
        }
        this.judgePress(event.note, event.perfMs);
        break;
      case 'noteoff':
        this.pressed.delete(event.note);
        audio?.noteOff(event.note);
        this.rangeSetup?.noteOff(event.note);
        break;
      case 'sustain':
        audio?.setSustain(event.down);
        break;
    }
  };

  /**
   * Notes which keyboard is in use and follows its octave shift. Writes to the
   * store only when either changes, never per note.
   */
  private trackDevice(device: string, note: number): void {
    const { midi, keyboards, octaveShift } = this.store.getState();
    if (midi.active !== device) this.store.setState({ midi: { ...midi, active: device } });
    const range = keyboards[device]?.range;
    if (!range || this.rangeSetup) return;
    const current = octaveShift[device] ?? 0;
    const next = followOctaveShift(range, current, note);
    if (next !== current) this.store.setState({ octaveShift: { ...octaveShift, [device]: next } });
  }

  /** Draw the keyboard in use (its measured range, shifted), or zoom to the chart when unknown. */
  private syncKeyboard(): void {
    const range = activeKeyboard(this.store.getState())?.range ?? null;
    this.keyboardRange = range;
    this.renderer.setKeyboard(range);
    this.syncPlayable();
  }

  /**
   * In practice (wait mode), notes the keyboard can't play aren't waited for
   * and are skipped rather than missed. In the other modes they still count as
   * misses (scoring rules unchanged).
   */
  private syncPlayable(): void {
    if (!this.judge) return;
    this.judge.setPlayableRange(waitsAtChords(this.runMode) ? this.keyboardRange : null);
    this.syncBarrier();
  }

  private readonly handleDevices = (devices: MidiDeviceInfo[]): void => {
    const { midi } = this.store.getState();
    const active = devices.some((d) => d.key === midi.active) ? midi.active : (devices[0]?.key ?? null);
    this.store.setState({ midi: { ...midi, devices, active } });
    this.maybeOfferRangeSetup();
  };

  /** Opens the range setup by itself when an unmeasured keyboard is connected and nothing is playing. */
  private maybeOfferRangeSetup(): void {
    if (this.rangeSetup || this.destroyed) return;
    const { status, midi, keyboards } = this.store.getState();
    if (status === 'playing' || status === 'paused' || status === 'resuming' || status === 'loading-audio') return;
    if (midi.devices.some((d) => !(d.key in keyboards))) this.openRangeSetup(null, true);
  }

  private openRangeSetup(device: string | null, firstTime: boolean): void {
    this.stopPreview(); // the setup listens for the player's keys
    this.rangeSetup = new RangeSetup(device, firstTime, (rangeSetup) => this.store.setState({ rangeSetup }));
    this.store.setState({ rangeSetup: this.rangeSetup.state });
  }

  private judgePress(note: number, perfMs: number): void {
    const { clock, judge } = this;
    const { status, settings } = this.store.getState();
    // In auto play the player's keys still sound, but Klavi does the playing.
    if (!clock || !judge || this.autoPlayer) return;
    let songMs: number;
    if (status === 'playing') songMs = clock.fromPerfTime(perfMs) - settings.inputOffsetMs;
    else if (status === 'resuming' && this.resumeAtPerf !== null) {
      // The song stands still during the count, but a key is judged as if it were running up to here, so one
      // played a little before the count ends hits the notes at the hit line early instead of being lost.
      const standsAt = clock.nowMs();
      songMs = standsAt - (this.resumeAtPerf - perfMs) * clock.playbackRate - settings.inputOffsetMs;
      if (songMs < standsAt - DEFAULT_WINDOWS.meh) return; // earlier keys are the player finding their place
    } else return;
    const event = judge.press(note, songMs, { waitMode: waitsAtChords(this.runMode) });
    if (!event) {
      // No note of the chart: during a Freestyle, that's the player's own.
      if (this.chart && eventKindAt(this.chart.events, songMs) === 'freestyle') this.renderer.flashFreestyle(note);
      return;
    }
    this.onPressed(event);
    this.syncBarrier();
  }

  /** Keeps the wait-mode barrier on the next unplayed chord (or removes it). */
  private syncBarrier(): void {
    const { clock, judge } = this;
    if (!clock || !judge) return;
    const target = waitsAtChords(this.runMode) ? judge.nextPendingChordStart() : Number.POSITIVE_INFINITY;
    if (target === clock.barrier) return;
    clock.moveBarrier(target);
    this.scheduler?.pump(); // don't wait up to a scheduler tick to play the notes that were held back
    this.track?.hold(target); // the recording stops at the chord too, and picks up from it once played
  }

  private applySettings(next: Settings, prev: Settings): void {
    if (this.clock && next.rate !== prev.rate) this.publishHud();
    if (next.rate !== prev.rate) {
      this.prepareSongAudio();
      if (this.clock) {
        this.clock.setRate(next.rate);
        this.syncTone();
        this.scheduler?.resync();
        this.scheduler?.pump();
        this.scheduleTrack();
      }
    }
    if (next.liveSound !== prev.liveSound && this.audio) this.audio.liveSound = next.liveSound;
    if (next.sound !== prev.sound) {
      // A song with its own sound keeps it; the player's choice is for the others.
      const audio = this.audio ?? sharedAudioEngine();
      const wanted = this.wantedSound();
      if (audio.sound !== wanted) switchSound(audio, this.store, wanted);
    }
    if (next.hands !== prev.hands && this.map && !this.clock) {
      this.prepareChart();
      this.publishSong();
    }
  }

  /** The run is over: the song ended, or (`failed`) survival health ran out. */
  private finish(failed = false): void {
    const { judge, clock } = this;
    if (!judge || !clock || this.store.getState().status === 'finished') return;
    clock.pause();
    this.scheduler?.dispose();
    this.scheduler = null;
    this.track?.stop(FINISH_FADE_S);
    if (failed) this.audio?.accompaniment.stop(); // the song stops where the run failed
    this.autoPlayer?.releaseAll(this.pressed);

    const stats = judge.stats;
    const settings = this.store.getState().settings;
    const results: Results = {
      points: stats.score,
      accuracy: stats.accuracy,
      grade: gradeFor(stats.accuracy, stats.counts.miss),
      counts: stats.counts,
      maxCombo: stats.maxCombo,
      total: stats.total,
      extraNotes: stats.extraNotes,
      skipped: stats.skipped,
      freestyleNotes: stats.freestyleNotes,
      rate: settings.rate,
      hands: settings.hands,
      mode: this.runMode,
      practice: waitsAtChords(this.runMode),
      failed,
    };
    this.store.setState({ status: 'finished', results });
  }

  /** The song line in the corner of the playfield: title, composer, mode, hands and speed. */
  private publishHud(): void {
    const { map } = this;
    if (!map) return;
    const { hands, rate } = this.store.getState().settings;
    const mods = [MODE_NAMES[this.runMode],HAND_LABELS[hands], `${Math.round(rate * 100)}%`].join('  ·  ');
    this.renderer.setSongHud({ title: map.meta.title, composer: map.meta.composer, mods });
  }

  /**
   * A paused run goes on. After the count, `atPerfMs` is the moment it ended,
   * which may be a frame ago: the song goes on from exactly then.
   */
  private goOn(atPerfMs?: number): void {
    const clock = this.clock;
    this.resumeAtPerf = null;
    if (!clock) return;
    this.scheduler?.resync(); // from where the song stands, so notes right there still play
    clock.play(atPerfMs);
    this.scheduler?.pump();
    this.scheduleTrack();
    this.store.setState({ status: 'playing' });
  }

  private cancelCount(): void {
    this.resumeAtPerf = null;
    this.countClick?.stop();
  }

  private stopPlayback(): void {
    this.cancelCount();
    this.stopPreview();
    this.scheduler?.dispose();
    this.scheduler = null;
    this.autoPlayer?.releaseAll(this.pressed);
    this.autoPlayer = null;
    this.track?.stop();
    const wasRunning = this.clock !== null;
    this.clock = null;
    this.audio?.accompaniment.stop();
    if (wasRunning) this.syncTone(); // back to the song's own tempo
  }

  /** The sound the loaded song plays on: the map's own instrument, else the player's. */
  private wantedSound(): SoundId {
    return this.map?.tone?.sound ?? this.store.getState().settings.sound;
  }

  /**
   * Start loading the song's sound when it brings its own (or no longer does),
   * quietly: the previous sound plays until it's ready. Before any click there
   * is no audio engine yet, and enableAudio() loads the right one.
   */
  private syncSound(): void {
    const audio = this.audio ?? existingAudioEngine();
    const wanted = this.wantedSound();
    if (audio && audio.sound !== wanted) switchSound(audio, this.store, wanted, false);
  }

  /**
   * Play the instrument through the map's tone (its effects), at the tempo
   * the song is heard at: the run's speed during a run, 100% otherwise (the
   * preview, and your own notes in song select).
   */
  private syncTone(): void {
    const audio = this.audio ?? existingAudioEngine();
    if (!audio) return;
    const map = this.map;
    const rate = this.clock ? this.store.getState().settings.rate : 1;
    audio.setTone(map?.tone, (map?.tempo[0]?.bpm ?? 120) * rate);
  }

  private prepareChart(): void {
    if (!this.map) return;
    this.chart = compileMap(this.map, this.store.getState().settings.hands);
    this.judge = new Judge(this.chart.player, this.chart.chordStartMs, DEFAULT_WINDOWS, this.chart.events);
    this.renderer.setChart(this.chart);
    this.syncPlayable();
  }

  private publishSong(): void {
    const { map, chart } = this;
    if (!map || !chart) return;
    if (this.fingerprintOf?.map !== map) this.fingerprintOf = { map, fingerprint: mapFingerprint(map) };
    this.store.setState({
      song: {
        fingerprint: this.fingerprintOf.fingerprint,
        title: map.meta.title,
        composer: map.meta.composer,
        source: map.meta.source,
        license: map.meta.license,
        range: map.range,
        playerRange: chart.playerRange,
        playerNotes: chart.player.length,
        audio: !map.audio ? 'none' : this.songAudio ? 'ready' : 'missing',
        sound: map.tone?.sound ?? null,
      },
    });
  }

  // ── The song's recording ─────────────────────────────────────────

  private setSongAudio(audio: DecodedAudio | null): void {
    if (!audio) this.songAudio = null;
    else if (this.songAudio?.buffer !== audio.buffer) {
      const source: AudioSource = new AudioSource(this.songAudioId++, audio.fileName, audio.blob, audio.buffer, (this.stretcher ??= new Stretcher()), (error) =>
        this.onStretched(source, error),
      );
      this.songAudio = source;
    }
    this.prepareSongAudio();
  }

  /** Speeds the recording plays at this run: each clip's speed times the game speed. */
  private songSpeeds(): number[] {
    const rate = this.store.getState().settings.rate;
    return (this.map?.audio?.clips ?? []).map((c) => c.rate * rate);
  }

  /**
   * Start rendering the copies of the recording this speed needs (pitch kept),
   * plus the ones the song select preview plays at 100%, and free the others.
   */
  private prepareSongAudio(): void {
    const source = this.songAudio;
    if (!source) return;
    const previewSpeeds = (this.map?.audio?.clips ?? []).map((c) => c.rate);
    const speeds = [...this.songSpeeds(), ...previewSpeeds];
    for (const speed of speeds) source.bufferFor(speed);
    source.retain(speeds);
  }

  /**
   * Waits until the recording is rendered at this speed, so it starts with the
   * notes. False if the game was destroyed or the song changed meanwhile.
   */
  private async songAudioReady(): Promise<boolean> {
    const source = this.songAudio;
    const map = this.map;
    if (!source) return true;
    const speeds = this.songSpeeds();
    if (speeds.every((speed) => source.bufferFor(speed))) return true;
    this.store.setState({ status: 'loading-audio', preparingSong: true });
    const rendered = await Promise.all(speeds.map((speed) => source.ready(speed)));
    this.store.setState({ preparingSong: false });
    if (this.destroyed || this.map !== map) return false;
    if (!rendered.every(Boolean)) console.warn('Klavi: the recording could not be prepared at this speed; playing without it.');
    return true;
  }

  /** (Re)start the recording from the clock's position, stopping at the wait-mode barrier. */
  private scheduleTrack(): void {
    const { clock, track, songAudio, map } = this;
    if (!clock || !track) return;
    if (!songAudio || !map?.audio) {
      track.stop();
      return;
    }
    track.setGain(map.audio.gain);
    track.schedule(clock, map.audio.clips, songAudio, clock.barrier);
  }

  private onStretched(source: AudioSource, error?: string): void {
    if (error) console.warn(`Klavi: couldn't change the recording's speed: ${error}`);
    else if (source === this.songAudio) this.track?.hold(); // clips waiting for this speed join in, on time
  }

  private fail(message: string): void {
    this.stopPlayback();
    this.store.setState({ status: 'error', error: message, audioProgress: null });
  }

  private readonly handleVisibility = (): void => {
    if (document.hidden) this.pause();
  };
}
