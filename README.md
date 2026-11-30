# Klavi

A rhythm game for MIDI pianos: notes fall onto a keyboard and you play them. It's piano-faithful (every chart note is a real pitch) and built for pianists from beginner to pro.

This is the **phase 1 spike**: MIDI in → falling notes → judge, plus wait mode.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine unit tests (vitest)
npm run build      # typecheck + production build
```

Use **Chrome or Edge** on desktop. Firefox also works, but it asks you to install a site-permission add-on the first time. Safari and iOS have no Web MIDI.

Web MIDI needs a secure context; `localhost` counts. Piano samples stream from `smpldsnds.github.io` the first time you press Start.

### Controls

| | |
|---|---|
| MIDI keyboard | Plug in before or after opening the page (hot-plug is supported) |
| Computer keyboard | `A W S E D F T G Y H U J K O L P ; '` = C4 upwards, `Z`/`X` = octave down/up, `Space` = sustain |
| `Esc` | Pause / resume |
| Drop a `.mid` file | Load it (Mutopia is a good source of public-domain pieces) |

## How it fits together

```
src/
  engine/                 framework-free, no React imports
    Game.ts               wires input → judge → renderer, clock → scheduler
    clock/
      SongClock.ts        interface shared by both clock kinds
      TransportClock.ts   virtual transport: pause, seek, rate, wait-mode barrier
    audio/
      AudioEngine.ts      AudioContext + sampled piano (smplr), live notes, sustain pedal
      AccompanimentScheduler.ts  lookahead scheduler, never past the wait barrier
    input/
      midiInput.ts        Web MIDI, judged on event.timeStamp
      keyboardInput.ts    QWERTY fallback
    judge/Judge.ts        hit windows, combo, accuracy, pending chord for wait mode
    map/
      types.ts            Klavi map format v1 (ticks + tempo map, parts with hands)
      tempo.ts            tick ↔ ms over tempo changes
      compile.ts          map + chosen hands → notes in ms, player vs accompaniment
      importMidi.ts       .mid → map (hand split heuristics)
      demo.ts             Bach, Prelude in C BWV 846, bars 1–11
    render/
      Renderer.ts         PixiJS, pooled sprites, HUD drawn in canvas
      keyboardLayout.ts   key geometry, range → displayed octaves
  state/store.ts          zustand vanilla store (settings persist to localStorage)
  app/                    React shell: sidebar, overlays, results
```

Design rules the code follows:

- **React never renders during play.** The game loop runs on Pixi's ticker. Score, combo and judgments are drawn in the canvas, and React only shows menus, overlays and results.
- **One song clock.** `TransportClock` advances with `performance.now()`, the same timebase as MIDI and key event timestamps. `toCtxTime()` maps song time onto the AudioContext clock through `getOutputTimestamp()`, so accompaniment is *heard* on time.
- **Hits are judged on input timestamps**, never on frame time.
- **Wait mode** = a barrier on the clock at the next unplayed chord. The clock clamps to the barrier (it doesn't overshoot), and the scheduler holds accompaniment notes at the barrier until the chord is played.

## Scoring

| Judgment | Window | Points | Combo |
|---|---|---|---|
| Perfect | ±30 ms | 300 | +1 |
| Great | ±60 ms | 200 | +1 |
| Good | ±100 ms | 100 | +1 |
| Meh | ±140 ms | 50 | +1 |
| Miss | not played | 0 | reset |

These follow the decided rules: a note you never hit breaks the combo, and an early or late hit keeps the combo but scores less. Wrong notes aren't penalised; they're counted as "extra notes". In wait mode you may play the pending chord early, which scores as Meh, and the run is marked as practice.

Grades: SS = 100%, S ≥ 95% with no misses, A ≥ 90%, B ≥ 80%, C ≥ 70%, else D.

## Not in the spike yet

- Calibration screen (an input-offset slider stands in for now)
- Note-off judging for held notes (only note starts are judged)
- Soundfont instruments for non-piano accompaniment (everything plays on the grand piano)
- `AudioTrackClock` and the hybrid audio layer: the editor's audio track isn't played in the game yet
- Song library in IndexedDB, song select (phases 2–3)

## Create (map editor)

The **Create** tab is a piano roll for making maps, with the song's audio on a track above the notes.

- **Record**: press `R`, and after a one-bar count-in play along on your MIDI keyboard (or the computer keyboard). Notes land where you played them, and the take comes in selected so `Q` snaps it to the grid.
- **Place**: click the grid to add a note, drag right to set its length. Drag notes to move them, drag their right edge to resize, right-click to delete.
- **Grid and metronome** follow the map's tempo and time signature. Set the tempo by typing it or with Tap. Changing it keeps notes on their beats.
- **Audio track**: load an MP3/OGG/WAV, drag the clip to line its beats up with the grid, drag its ends to trim, Alt+drag an end (or type a speed) to stretch it. Speed changes keep the pitch (time-stretched in a worker). Split (`B`) and delete clips to make a shorter version.
- **Play it** loads the map in the game. **Save…** downloads a `.klavi.json` (the audio file stays separate). The draft, audio included, is kept in the browser.

```
src/engine/editor/
  Editor.ts            composition root: transport, recording, pointer gestures, shortcuts
  EditorView.ts        canvas piano roll (ruler, audio lane, notes, keys)
  doc.ts               immutable editor doc + edit operations (notes in ticks, clips in ms)
  history.ts           undo/redo over doc snapshots, drag gestures as one step
  grid.ts              bars, beats and snapping over meter changes
  Metronome.ts         lookahead click scheduler
  AudioTrackPlayer.ts  schedules audio clips on the transport
  AudioSource.ts       decoded file, waveform peaks, stretched copies (worker)
src/engine/audio/timeStretch.ts   pitch-preserving time stretch (WSOLA)
```
