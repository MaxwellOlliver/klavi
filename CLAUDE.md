# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Klavi is a browser rhythm game for MIDI pianos: notes fall onto a keyboard and the player plays them. It is piano-faithful (every chart note is a real pitch). The current code is the **phase 1 spike**: MIDI in → falling notes → judge, plus wait mode. It also has a map editor (the **Create** tab, `src/engine/editor/`). README.md lists what is deliberately not built yet (calibration, note-off judging, soundfonts, `AudioTrackClock`, song library). Don't add those as a side effect of other work.

## Commands

Dependencies are installed with **pnpm** (`pnpm-lock.yaml`, `node_modules/.pnpm`). The README says `npm`, but the scripts are the same.

```bash
pnpm dev                                   # Vite dev server, http://localhost:5173
pnpm test                                  # vitest run (all engine tests)
pnpm vitest run src/engine/judge/Judge.test.ts   # one test file
pnpm vitest run -t "wait mode"             # tests whose name matches
pnpm typecheck                             # tsc --noEmit
pnpm build                                 # typecheck + vite build
```

There is no linter. `tsc` is strict, with `noUnusedLocals`, `noUnusedParameters` and `verbatimModuleSyntax`, so type-only imports must use `import type`.

Vitest runs in the `node` environment and only picks up `src/**/*.test.ts`. Tests cover the pure engine logic (clock, judge, scheduler, map compile/import, tempo, keyboard layout, MIDI parsing). There are no DOM, React or Pixi tests.

Running the app needs Chrome or Edge (Web MIDI needs a secure context, and `localhost` counts). The piano samples stream from `smpldsnds.github.io` on the first Start, so audio needs network access. Without a MIDI device, the computer keyboard maps `A W S E D …` to C4 and up.

## Architecture

Three layers, with strict dependency direction `app → state → engine` (the engine imports only *types* from `state/store.ts`):

- `src/engine/`: framework-free TypeScript, no React imports. `Game.ts` is the composition root: it owns the renderer, audio, inputs, clock, judge and scheduler, and exposes imperative methods (`loadMap`, `start`, `pause`, `resume`, `stop`, `destroy`).
- `src/state/store.ts`: one **vanilla** zustand store. The engine writes to it with `store.setState`. React reads it through `useKlavi(selector)`. Settings changes reach the engine through `store.subscribe` → `Game.applySettings`. `updateSettings` persists to localStorage (`klavi.settings.v1`) and merges stored values over `DEFAULT_SETTINGS` on load, so adding a setting is safe.
- `src/app/`: React shell (sidebar, overlays, results). `GameStage` mounts one `Game` into a div. It guards against StrictMode's double effect with a `disposed` flag, so keep that pattern if you touch mounting.

### Data pipeline

`KlaviMap` (`map/types.ts`, format v1) stores time in **ticks plus a tempo map**, like MIDI, so `.mid` import is lossless. `compileMap(map, hands)` turns it into a `CompiledChart` in **milliseconds**, once at load:

- It splits notes into `player` and `accompaniment` based on the chosen hands (`resolveRole`).
- It groups player notes that start within 30 ms into chords (`chordStartMs`, `PlayNote.chord`).
- It sorts everything by time, then pitch. `Judge`, `Renderer` and `AccompanimentScheduler` all rely on that order.

Changing hands recompiles the chart only while nothing is playing. `importMidi` assigns hands heuristically: a single piano track is split at C4; with several piano tracks, the highest is the right hand, the lowest is the left hand, and the rest are accompaniment; drums are dropped.

### Time domains (the part that is easy to get wrong)

There are three timebases. Keep them apart:

1. **perf ms** (`performance.now()`): MIDI `event.timeStamp` and key event timestamps. `TransportClock` advances on this timebase too.
2. **song ms**: chart note times and `clock.nowMs()`. It is negative during the lead-in, because `start()` seeks to `-max(1500, scrollMs)`.
3. **AudioContext seconds**: scheduled audio. `TransportClock.toCtxTime(songMs)` converts song time to context time using `getOutputTimestamp()`, so accompaniment is *heard* on time, not just scheduled on time.

Rules the code depends on:

- **Judge on input timestamps**, never on frame time. `Game.judgePress` computes `clock.fromPerfTime(perfMs) - settings.inputOffsetMs`.
- `TransportClock` is the single song clock (`SongClock` interface). It supports pause, seek, rate changes and the wait-mode barrier.

### Wait mode

Wait mode places a **barrier** on the clock at the next unplayed chord (`judge.nextPendingChordStart()`):

- `fromPerfTime` clamps to the barrier, so time freezes exactly there and never overshoots.
- `moveBarrier` re-anchors the clock, so play resumes from the barrier rather than from wherever wall-clock time has reached.
- The scheduler schedules strictly `< barrier`, so accompaniment at the chord waits for the player.

Invariants to keep:

- After moving the barrier, call `scheduler.pump()`.
- After a pause, resume or rate change, call `scheduler.resync()` and then `pump()`. `Game.syncBarrier` and `Game.applySettings` do this.
- In wait mode, playing the pending chord early scores Meh.
- If wait mode was on at any point in a run, the results are marked `practice`.

### Keyboard range

Web MIDI can't report how many keys a keyboard has, so the player measures it:

- **Device identity.** MIDI events carry `device`, a `deviceKey(name, manufacturer)` string. It deliberately isn't the port id, which isn't guaranteed stable between sessions.
- **Setup.** `range/RangeSetup.ts` is the lowest-key → highest-key → review state machine. `Game` opens it by itself (`firstTime`) when an unmeasured device is connected and nothing is playing. It also opens from the sidebar or the ready card.
- **Saved profiles.** Ranges are persisted in `store.keyboards` (`klavi.keyboards.v1`). `range: null` means the player skipped measuring that device.
- **Octave shift.** Octave buttons and transpose change which notes a keyboard sends, so `Game.trackDevice` infers a per-session `octaveShift` from notes outside the measured range (`followOctaveShift`). The shift is not persisted.
- **Checking a song.** Songs are checked with `fitRange(song.playerRange, measured + shift)`. `playerRange` covers only the notes the player plays, so accompaniment doesn't count.
- **Which keyboard.** `range/activeKeyboard.ts` decides which keyboard is in use and what it sends right now. Both `Game.syncKeyboard` (renderer) and `useActiveKeyboard` (UI) use it, so they always agree.
- **On-screen keyboard.** When the range is known, the renderer draws exactly that keyboard's keys (`keyboardDisplayRange`), so on-screen keys line up with the physical ones. If the part goes beyond it, the display widens and those keys and lanes are drawn as not on the keyboard. With no known range it zooms to the chart (`displayRange`), as before.
- **Persistence.** The store persists `keyboards` through its own subscription, so the engine never imports store values.
- **Wait mode and unplayable notes.** In wait mode only, `Game.syncPlayable` gives the judge the keyboard's current range (`Judge.setPlayableRange`). Notes outside it never hold the barrier or get key hints. When their time passes they're *skipped*: not a miss, no combo break, and left out of `total`. They show as `skipped` in the results. Outside wait mode the range is null, so unplayable notes stay misses and real scoring is unchanged.

### Rendering and performance

- **React never renders during play.** The game loop is Pixi's ticker (`Game.tick`).
- Score, combo and judgments are drawn in the canvas. Never push per-frame data into the store.
- `Renderer` is allocation-free per frame. It reuses one `FrameState` object and pooled `NineSliceSprite`s, and rebuilds HUD text only when `judge.version` changes. Keep new per-frame code allocation-free.

### Map editor (Create tab)

`App` shows either Play (`GameStage`) or Create (`EditorScreen`), never both: each mounts its own `MidiInput` and `KeyboardInput`, and two `MidiInput`s would steal each other's `onmidimessage`. Both use `sharedAudioEngine()`, so the piano loads once and `Game.destroy` only silences it.

- `Editor.ts` is the editor's composition root (like `Game`). It writes coarse state to `editorStore` (a second vanilla store, prefs persisted to `klavi.editor.v1`). The playhead goes straight to the DOM through `onPosition`, not the store.
- **The doc is immutable** (`doc.ts`): every edit returns a new `EditorDoc`, and `History` keeps snapshots. Drags call `history.begin()`, `preview()` on each move, then `end()`, so a gesture is one undo step. Call `Editor.changed()` after any doc or selection change. It re-derives the `TempoMap`/`MeterGrid`, syncs playback (`AccompanimentScheduler.replaceNotes`, metronome resync, clip reschedule) and publishes.
- **Notes are in ticks, audio clips in ms.** Changing the tempo moves notes with the grid and leaves the audio alone, on purpose.
- Recording follows the game's timing rules: note times come from `clock.fromPerfTime(event.perfMs) - inputOffsetMs`. The take stays outside the doc until recording stops, then lands as one undo step, selected.
- Clip speed changes keep the pitch: `AudioSource.bufferFor(rate)` renders a stretched copy in `stretch.worker.ts` (`timeStretch.ts`, WSOLA) and returns null until it's ready.
- In the editor, Space is play/pause (`KeyboardInput`'s `spaceSustains = false`). Shortcuts avoid the QWERTY-piano letters (A–', Z, X).
- The draft persists in `state/editorDraft.ts`: the map in localStorage, the audio blob in IndexedDB. Exported maps carry an optional `audio` field (clip layout and file name, not the audio itself).

### Testability pattern

Engine classes take narrowed interfaces and injectable time so tests can fake them. Follow the same pattern for new engine code rather than reaching for globals:

- `TransportClock(output: OutputClock, now = performance.now)`
- `AccompanimentScheduler(clock, notes, instrument: ScheduledInstrument)`
- `parseMidiMessage(data, perfMs)` as a pure function

`AudioEngine` creates the `AudioContext` and must be created or resumed from a user gesture (`Game.enableAudio()` is called from Start). One sampled piano plays both live notes and accompaniment. Accompaniment notes are tagged with a stopId so they can be cut without touching live notes.

## Decided game rules

These are settled product decisions. Don't change them without asking:

- **Hit windows:** ±30 / 60 / 100 / 140 ms for Perfect / Great / Good / Meh, worth 300 / 200 / 100 / 50 points.
- **Combo:** a never-hit note is a Miss and resets the combo. An early or late hit keeps the combo.
- **Wrong notes:** not penalised, only counted as `extraNotes`.
- **Accuracy:** points ÷ (judged × 300).
- **Grades:** SS = 100%, S ≥ 95% with no misses, A ≥ 90%, B ≥ 80%, C ≥ 70%, otherwise D.
- **Keyboard size:** the minimum supported keyboard is 49 keys, with no octave folding. The rendered keyboard is the chart's range widened to whole octaves, clamped to A0–C8 (MIDI 21–108).
