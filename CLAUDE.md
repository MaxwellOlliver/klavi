# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Klavi is a browser rhythm game for MIDI pianos: notes fall onto a keyboard and the player plays them. It is piano-faithful (every chart note is a real pitch). The current code is the **phase 1 spike**: MIDI in → falling notes → judge, with play modes (Practice, which is wait mode, Normal, Survival and Auto play). It also has a map editor (the **Studio** tab, `src/engine/editor/`) and a song select screen over a small song library. README.md lists what is deliberately not built yet (calibration, note-off judging, soundfonts, `AudioTrackClock`, profiles). Don't add those as a side effect of other work.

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

Every push to `main` deploys to GitHub Pages (`.github/workflows/deploy.yml`: typecheck, test, then `vite build --base=/klavi/`). The site is served from `/klavi/`, not the domain root, so reach assets through imports or `new URL(…, import.meta.url)`, never a root-absolute path like `/songs/x`.

There is no linter. `tsc` is strict, with `noUnusedLocals`, `noUnusedParameters` and `verbatimModuleSyntax`, so type-only imports must use `import type`.

`@/…` imports resolve to `src/` (tsconfig `paths`, read by Vite and Vitest through `resolve.tsconfigPaths`). In `src/app`, an import that leaves its own folder uses `@/` (`@/engine/…`, `@/state/…`, `@/app/components/…`) and a same-folder import stays `./`. Import blocks are ordered: packages, `@/engine`, `@/state`, `@/app/components`, `@/app/hooks`, `@/app/lib`, `@/app/features`, then `./`. The engine and state keep their relative imports.

Vitest runs in the `node` environment and only picks up `src/**/*.test.ts`. Tests cover the pure engine logic (clock, judge, scheduler, map compile/import, tempo, keyboard layout, MIDI parsing). There are no DOM, React or Pixi tests.

Running the app needs Chrome or Edge (Web MIDI needs a secure context, and `localhost` counts). Instrument samples stream from `smpldsnds.github.io` (the sampled grands, uprights and electric pianos) or `gleitz.github.io` (General MIDI soundfonts) on the first Start or when a sound is chosen, so audio needs network access. Without a MIDI device, the computer keyboard maps `A W S E D …` to C4 and up.

## Architecture

Three layers, with strict dependency direction `app → state → engine` (the engine imports only *types* from `state/store.ts`):

- `src/engine/`: framework-free TypeScript, no React imports. `Game.ts` is the composition root: it owns the renderer, audio, inputs, clock, judge and scheduler, and exposes imperative methods (`loadMap`, `start`, `pause`, `resume`, `stop`, `destroy`).
- `src/state/store.ts`: one **vanilla** zustand store. The engine writes to it with `store.setState`. React reads it through `useKlavi(selector)`. Settings changes reach the engine through `store.subscribe` → `Game.applySettings`. `updateSettings` persists to localStorage (`klavi.settings.v1`) and merges stored values over `DEFAULT_SETTINGS` on load, so adding a setting is safe. A run's options (`mode`, `hands`, `rate`) are the exception: they're never stored, so every visit starts at Normal, both hands, 100% (decided with the user), and a choice lasts until the page closes.
- `src/app/`: React shell, organised by responsibility (below). `App` has the top bar (Play / Studio, settings gear) and shows the one screen the URL names (see Routing). `GameStage` mounts one `Game` into a div. It guards against StrictMode's double effect with a `disposed` flag, so keep that pattern if you touch mounting. Over the canvas it shows `SongSelect` while nothing runs (`empty`/`ready`/`error`), then `PauseMenu`, `Results` or the loading notice. While a run is on (`playing`/`paused`/`resuming`/`finished`/`loading-audio`) the top bar hides and the game fills the window. `SettingsScreen` (the gear) holds the MIDI keyboard, sound, input offset and note fall time.

### `src/app` layout

- `App.tsx`: the shell (top bar, which screen shows).
- `components/`: reusable UI with no feature of its own, one component per file: the Base UI controls (`Select`, `Slider` (an optional `className` styles one, like the drawer's hue sliders), `NumberField`, `Knob`, `Modal`), `Toggle`, `Choices`, `IconChoices` (the same as icons: the chosen one's name sits by the label, and pointing at another previews its name), `Stepper`, `Kbd`, `ToolButton`, `DifficultyBars`, shared `icons.tsx`, and `SoundPicker` (the sound list, used by Settings and the Tone window). One-off icons stay in the component that draws them.
- `hooks/`: the store bindings (`useKlavi`, `useBests`, `useLibrary`, `useMaps`, `useEditor`), and `useRoute` for the URL.
- `lib/`: non-React helpers: `routes.ts` (see Routing), `format.ts` (`formatDuration`, `formatTime`), `music.ts` (note and range names), `tiles.ts`, `colors.ts` (map colour presets, hue helpers), `difficulty.ts` (the five levels and their tones), `coverImage.ts`, `songFiles.ts`, `download.ts`.
- `features/`: one folder per area, each owning its screens: `play/` (`GameStage`, `SongSelect`, `PauseMenu`, `Results`, `useRunBackGuard`, `RunIcons`), `keyboard/` (range setup card, keyboard fit line, `useActiveKeyboard`), `settings/`, `studio/` (`StudioLibrary`, and `editor/` with `EditorScreen` and its toolbar, audio lane, context bar, drawer and dialogs). A feature may use another one's exports (song select shows the keyboard fit line); shared pieces move to `components/`, `hooks/` or `lib/`.
- Component files export components (and their prop types) only, so Fast Refresh keeps state; constants, hooks and helpers they share go in their own module (`toneColors.ts`, `setCoverFromFile.ts`, `knobScale.ts`, `useActiveKeyboard.ts`).
- `styles/`: one global stylesheet split by what it styles, mirroring the folders above (`base`, `shell`, `common`, `components/*`, `features/**`). `styles/index.css` imports the parts **in cascade order**, so a later file wins a tie: put a new file where it belongs in that list, not at the end. Every class is global, so give a feature's classes its prefix (`ss-`, `ed-`, `lane-`, `tone-`, `ctx-`, `drawer-`…): the pause menu's `.menu-item` once leaked into the editor's file menu and back.

### Routing

There's no router library. The URL's hash names the place (`app/lib/routes.ts`: the `Route` type, `parseRoute`, `routeHash`, tested), `useRoute()` reads it (it listens to `hashchange`), and `navigate(route, { replace })` changes it:

- `#/` (or no hash) is Play, `#/studio` is Studio's library, `#/studio/<mapId>` is that map in the editor. Anything else is Play. `App` corrects the URL without adding history: an odd hash is rewritten the usual way, and a map that doesn't exist (deleted, or a link from another browser, since maps live in IndexedDB) goes to the library.
- **Hash URLs, not paths** (decided with the user): GitHub Pages serves `/klavi/` and has no fallback for other paths.
- **Only places get a URL** (decided with the user): never a run, the pause menu, results, dialogs or the selected song. A URL couldn't start a run anyway (audio needs a click, and the run lives in the engine).
- **Back during a run** pauses it (decided with the user); from the pause menu or the results it goes back to song select. It never leaves Play while a run is on. `useRunBackGuard` (used by `GameStage`) does this with one extra history entry on the Play URL (`history.state.klaviRun`), pushed when a run starts and stepped off with `history.back()` once it ends, so the next Back leaves Play at once. `isRunStatus` is the one definition of "a run is on" (`playing`/`paused`/`resuming`/`finished`/`loading-audio`). Back during the resume count goes back to the pause menu, like Esc.
- The top bar's tabs, **Edit in Studio**, **Play it**, the library's tiles and the editor's back button all call `navigate`. The screen and the open map are no longer kept in localStorage (the old `klavi.screen.v1` and `klavi.studio.open.v1` keys aren't read).
- Play and Studio are still never mounted together (two `MidiInput`s would steal each other's messages), because `App` renders only the screen the route names.

### Controls (Base UI)

Form controls are built on `@base-ui/react` (headless), live in `app/components/` and are styled in `app/styles/components/`; there are no native `<select>`, range or number inputs left, so don't add new ones:

- `Select` (`components/Select.tsx`): options are `{ value, label }` or `{ group, options }`; values can be strings, numbers or null. `variant` 'field' (filled box) or 'bare' (toolbar text with a caret). It needs an `ariaLabel`, since visible labels are plain text next to it, not `<label>`s.
- `Slider` (`components/Slider.tsx`) and `NumberField` (`components/NumberField.tsx`). `NumberField` keeps a draft while typing and commits through `onValueCommitted` (blur or Enter, release of the − / + buttons or of the scrub, each arrow key). Its `unit` is a Base UI ScrubArea (drag it sideways), and `buttons` adds − / +. Its classes are `nf-*`, because `.num` is the pause menu's stat number.
- `Modal` is a Base UI Dialog. Render it only while open; closing calls `onClose`.
- Keyboard: `isTyping` counts a select's trigger (role combobox) and open list (role listbox) as typing, so Space and letters pick options instead of playing or toggling playback. `Slider` and `Knob` stop arrow keys from reaching the editor. Escape inside a dialog is the dialog's (the editor ignores it there). Any other window-level Escape handler that runs first must leave Escape to an open list (see `SettingsScreen`).
- **No light shadows** (decided with the user): the UI is dark, so elements get no white `box-shadow` rings or inset highlights and no coloured or neon `box-shadow` / `drop-shadow` glows. Separate surfaces with a 1px `border` (about `rgba(255,255,255,0.08)`), show focus with `outline`, and use only dark (`rgba(0,0,0,…)`) drop shadows. The neon text glow on the logo and grade letters is the exception, and sharp `inset 0 -2px 0` underlines on a selected segment are indicators, not shadows.
- Base UI keeps a closed select's list mounted (`data-closed`), so a `.sel-popup` in the DOM doesn't mean it's open: check the trigger's `data-popup-open` / `aria-expanded`.

### Data pipeline

`KlaviMap` (`map/types.ts`, format v1) stores time in **ticks plus a tempo map**, like MIDI, so `.mid` import is lossless. `compileMap(map, hands)` turns it into a `CompiledChart` in **milliseconds**, once at load:

- It splits notes into `player` and `accompaniment` based on the chosen hands (`resolveRole`).
- It groups player notes that start within 30 ms into chords (`chordStartMs`, `PlayNote.chord`).
- It sorts everything by time, then pitch. `Judge`, `Renderer` and `AccompanimentScheduler` all rely on that order.

Changing hands recompiles the chart only while nothing is playing. `importMidi` assigns hands heuristically: a single piano track is split at C4; with several piano tracks, the highest is the right hand, the lowest is the left hand, and the rest are accompaniment; drums are dropped. It also reads the sustain pedal (CC64, down from 64) from the hands' tracks and from tracks without notes; a file that never touches it gets no `pedal`.

### Sustain pedal

`map.pedal` (optional) is the pedal as it was played: sorted, non-overlapping `PedalSpan`s (`tick`, `durationTicks`), so it keeps its beats like the notes. The span helpers are pure, in `map/pedal.ts` (`normalizePedal`, `pedalFromEvents`, `replacePedal`, `parsePedal`, `pedalToMs`), and `compileMap` gives it in ms as `chart.pedal` (null without one).

- **Absent means nobody recorded a pedal; an empty list is a pedal that was never pressed** (decided with the user). Without one, the preview and Studio ring notes with `withAutoPedal` as before, and the game plays notes as written.
- Playback: `withPedal` (`audio/sustain.ts`) lets a key released while the pedal is down ring until the pedal comes up, cut at the next strike of the same key. A key released exactly when the pedal goes down isn't caught, so a pedal change on a beat clears the chord ending there. Touching spans stay apart for the same reason (an up-and-down on one tick is a re-pedal). `withMapPedal` picks the recorded pedal or the automatic one.
- It's sound only: never judged, no effect on falling notes, and not in `mapFingerprint` (so it keeps bests). The game's accompaniment and Auto play use it; the player's own pedal still controls only their live notes.
- `parseKlaviMap` keeps the valid spans and drops a `pedal` that isn't a list, like the tone and cover.

### Time domains (the part that is easy to get wrong)

There are three timebases. Keep them apart:

1. **perf ms** (`performance.now()`): MIDI `event.timeStamp` and key event timestamps. `TransportClock` advances on this timebase too.
2. **song ms**: chart note times and `clock.nowMs()`. It is negative during the lead-in, because `start()` seeks to `-max(1500, scrollMs)`.
3. **AudioContext seconds**: scheduled audio. `TransportClock.toCtxTime(songMs)` converts song time to context time using `getOutputTimestamp()`, so accompaniment is *heard* on time, not just scheduled on time.

Rules the code depends on:

- **Judge on input timestamps**, never on frame time. `Game.judgePress` computes `clock.fromPerfTime(perfMs) - settings.inputOffsetMs`.
- `TransportClock` is the single song clock (`SongClock` interface). It supports pause, seek, rate changes and the wait-mode barrier.

### Play modes

The mode is `settings.mode` (`engine/judge/modes.ts`), chosen in song select and fixed for the run when it starts (`Game.runMode`; the pause menu only shows it). Rules are in "Decided game rules" below.

- **Practice** is wait mode (next section). Its results are marked `practice`.
- **Normal** is a plain scored run.
- **Survival** keeps `Game.health` (0…1, starts full). Every judgment goes through `Game.onJudged`, which applies `healthAfter`; when `isFailed`, `finish(true)` ends the run there and the results are marked `failed`. The renderer draws the bar from `FrameState.health` (NaN hides it).
- **Auto play**: the scheduler gets every chart note, not just the accompaniment (through the map's recorded pedal, if it has one), and `AutoPlayer` presses each player note on its time (judged as hits, so the playfield reacts as usual) and holds its key until the note ends. The player's own keys still sound but aren't judged. Auto runs aren't recorded in bests.
- **Resume count**: in Normal and Survival (`countsInOnResume`), Resume counts 3, 2, 1 (`clock/countdown.ts`, a second each, a `WebAudioClick` tick on each) over the still playfield, as status `resuming`, so the player can find the keys before the notes move. The renderer draws it from `FrameState.countdownMs`. The song goes on from the exact moment the count ended (`TransportClock.play(atPerfMs)`), not the next frame. A key during the count is judged as if the song were running up to where it stands, so one played just before the end hits the notes at the hit line early; keys earlier than the Meh window are ignored (not extra notes). Esc, Back or hiding the tab during the count goes back to the pause menu. Practice and Auto play resume at once.

### Run events (Spotlight, Freestyle)

`map.events` (optional) marks stretches of a song that play by different rules: sorted, apart, at most touching `MapEvent`s (`tick`, `durationTicks`, `kind`), in ticks so they keep their beats. The pure helpers are in `map/events.ts` (`normalizeEvents`, `parseEvents`, `eventsToMs`, `eventIndexAt`, `eventKindAt`, `EVENT_MULTIPLIER`). Designed with the user from canvas mockups; the scoring details below were chosen when it was built (the user hadn't settled them), so check with the user before changing them.

- **Absent and empty mean the same** (no events): `parseEvents` drops invalid ones and unknown kinds and returns undefined for nothing left, `mapFromDoc` and `deleteEvent` leave the field out.
- `compileMap` gives `chart.events` in ms and tags each note with `PlayNote.event`, the kind it **starts** in (start inclusive, end exclusive).
- **Spotlight**: the judge adds `JudgeStats.score` = points × `EVENT_MULTIPLIER` (×2). `points` stay plain, so accuracy and grades never change. The HUD, pause menu and `Results.points` (and so the saved bests and their points tiebreak) are the score.
- **Freestyle**: its notes are never judged (`Judge.isRequired` is false): not waited for in Practice, closed without a miss when their time passes, left out of `total`, and no Survival health change. A press that matches one (and no judged note) is "played as written": `press()` returns a `FreeNoteEvent` (`judgment: null`). Other presses during a Freestyle count as `freestyleNotes`, not `extraNotes`. `Game.onPressed` splits the two kinds of press; `Game.judgePress` sends the player's own Freestyle notes to `Renderer.flashFreestyle`.
- **In `mapFingerprint`** only when a map has events, so maps without any keep their bests, and editing events starts new ones.
- **Rendering** is `render/EventFx.ts` (with the pure timing in `eventVisuals.ts`, tested): the arenas (Spotlight: gold glow, floor, bars, three sweeping cones, rising sparks, gold hit line; Freestyle: stronger violet glow, aurora, stars, violet hit line), the warning band that falls with each coming event (tinted region, label pill, a line where it ends), the banner (time left), and the tile effects (Spotlight: sheen, glints, crackle and embers on a held note, spark burst and ring sized by judgment via `burstFor`, gold flakes on a miss; Freestyle: ripples, ribbons that grow from held keys and float off, dust when a ghost is played as written). Its containers sit in the Renderer's stage (`arena` in the backdrop, `bands` under the notes, `noteFx` over them, `lines` by the hit line, `particles` over it, `hud` in the HUD). Arenas fade in as the event's start reaches the hit line (`easeMix`, wall-clock); the Renderer fades its own backdrop, hit line and HUD against `fx.spotMix` / `fx.freeMix` (`paintEventMix`). The note textures for events (gold-edged, ghost) are baked with the others and rebaked in `setNoteColors`. Everything is pooled: particles live in typed arrays, nothing is allocated per frame.
- **Studio**: the events lane (`EventsLane`, `EVENTS_TOP`/`EVENTS_HEIGHT`, regions `events` / `events-label`) sits between the pedal lane and the notes. Editing mirrors the pedal: drag an event or its ends (the `event` gesture, `moveEvent` / `setEventEdge`), double-click empty lane to add a Spotlight two bars long (`addEvent`), double-click an event to switch its kind (`setEventKind`), right-click to delete (`deleteEvent`); the lane's menu adds either kind at the start marker or clears them. The view washes the notes under each event in its colour. Opening a .mid over a map drops its events (`keepingLook` doesn't keep them: they're about the notes).

### Wait mode (Practice)

Wait mode places a **barrier** on the clock at the next unplayed chord (`judge.nextPendingChordStart()`):

- `fromPerfTime` clamps to the barrier, so time freezes exactly there and never overshoots.
- `moveBarrier` re-anchors the clock, so play resumes from the barrier rather than from wherever wall-clock time has reached.
- The scheduler schedules strictly `< barrier`, so accompaniment at the chord waits for the player.

Invariants to keep:

- After moving the barrier, call `scheduler.pump()` and `track.hold(barrier)`.
- After a pause, resume or rate change, call `scheduler.resync()` and then `pump()`, and restart the recording (`Game.scheduleTrack`; `track.stop()` on pause). `Game.syncBarrier` and `Game.applySettings` do this.
- In wait mode, playing the pending chord early scores Meh.
- The song's recording can't freeze, so it **stops at the barrier** (decided with the user): `AudioTrackPlayer.hold` moves each clip's stop to the barrier with a short fade. If the chord is played before the barrier, the stop just moves on and the recording plays on untouched. If the transport froze there, a fresh node picks up from the barrier once it moves.

### Keyboard range

Web MIDI can't report how many keys a keyboard has, so the player measures it:

- **Device identity.** MIDI events carry `device`, a `deviceKey(name, manufacturer)` string. It deliberately isn't the port id, which isn't guaranteed stable between sessions.
- **Setup.** `range/RangeSetup.ts` is the lowest-key → highest-key → review state machine. `Game` opens it by itself (`firstTime`) when an unmeasured device is connected and nothing is playing. It also opens from the settings screen or song select's keyboard-fit line.
- **Saved profiles.** Ranges are persisted in `store.keyboards` (`klavi.keyboards.v1`). `range: null` means the player skipped measuring that device.
- **Octave shift.** Octave buttons and transpose change which notes a keyboard sends, so `Game.trackDevice` infers a per-session `octaveShift` from notes outside the measured range (`followOctaveShift`). The shift is not persisted.
- **Checking a song.** Songs are checked with `fitRange(song.playerRange, measured + shift)`. `playerRange` covers only the notes the player plays, so accompaniment doesn't count.
- **Which keyboard.** `range/activeKeyboard.ts` decides which keyboard is in use and what it sends right now. Both `Game.syncKeyboard` (renderer) and `useActiveKeyboard` (UI) use it, so they always agree.
- **On-screen keyboard.** When the range is known, the renderer draws exactly that keyboard's keys (`keyboardDisplayRange`), so on-screen keys line up with the physical ones. If the part goes beyond it, the display widens and those keys and lanes are drawn as not on the keyboard. With no known range it zooms to the chart (`displayRange`), as before.
- **Persistence.** The store persists `keyboards` through its own subscription, so the engine never imports store values.
- **Wait mode and unplayable notes.** In Practice only, `Game.syncPlayable` gives the judge the keyboard's current range (`Judge.setPlayableRange`). Notes outside it never hold the barrier or get key hints. When their time passes they're *skipped*: not a miss, no combo break, and left out of `total`. They show as `skipped` in the results. In the other modes the range is null, so unplayable notes stay misses and real scoring is unchanged.

### Rendering and performance

- **React never renders during play.** The game loop is Pixi's ticker (`Game.tick`).
- Score, combo and judgments are drawn in the canvas. Never push per-frame data into the store.
- `Renderer` is allocation-free per frame. It reuses one `FrameState` object and pooled `NineSliceSprite`s, and rebuilds HUD text only when `judge.version` changes. Keep new per-frame code allocation-free.
- The neon look is baked. Note textures (body, rim, and a glow in a `NOTE_PAD` margin, used as nine-slices), the hit line, the beams and the gradients are drawn once on canvases at startup. The grid floor, top bars and lane guides are rebuilt only on relayout.
- Pressed keys take the colour of the hand whose note they just hit (`keyColor`, set in `flashJudgment`); other presses are violet. The hand colours are the map's (`setNoteColors`, see Colours under the map editor).
- The song line at the top left changes only through `setSongHud` (run start, or a speed change).
- `Renderer.create` waits briefly for the Orbitron and Outfit web fonts (linked in `index.html`), because canvas text made before its font loads stays in the fallback font.
- `Game.setRendering(false)` stops the ticker while song select covers the canvas.

### Song select and the library

- `state/songLibrary.ts` is a second vanilla store with the bundled songs, the songs the player imported (`.klavi`, `.mid` or `.klavi.json`, kept in IndexedDB under `song:` keys through `state/db.ts`, which Studio's maps share; a package's audio file goes under `song-audio:<id>` and `ensureSongAudio` decodes it the first time the song is chosen), and the map Studio's **Play it** sent (`setStudioSong`, this session only). That song keeps its Studio map's id (`studioMapId`) and follows every later save of the map through a `mapStore` subscription, so a cover or note edit made after Play it still reaches song select and the game. With a cover, song select shows the selected song's cover dim and blurred behind everything (`.ss-cover`). The selection persists in `klavi.selected.v1`.
- **Bundled songs**: the Bach demo is written in code (`map/demo.ts`). Others are map JSON files in `map/songs/`, loaded through `parseKlaviMap` like an import (`songs/chopinNocturne.ts`). The Chopin nocturne was made from the Mutopia Project's MIDI (CC BY-SA 3.0), so it keeps that license, and `meta.source` and the README's Bundled songs table credit the source and list what was changed. Only bundle songs whose source allows it (public domain or a free license), never a transcription of a copyrighted song. A score that opens with a pickup gets a short first bar (here 1/8, then 12/8), so the bar lines fall where the score has them. Padding the pickup to a full bar would add silence, because the game always starts from song time 0.
- The selected song is the loaded song. `SongSelect` calls `game.loadMap` when the selection changes, so keyboard fit and note counts come from the normal `song` state. Song select only shows when nothing runs, so this never interrupts a run.
- **A run's options** sit on one row under the best line: Mode and Hands are `IconChoices` with the icons in `play/RunIcons.tsx`, then a boxed Speed `Stepper`, with a one-line mode hint under the row (pointing at a mode previews its hint). The hand icons are drawn in the song's falling-note colours (`handColors`, through `--hand-r` / `--hand-l`), and a hand is shown from above as it lies on the keys, so the right hand's thumb is on the left. The panel is placed from the top and is short on height (in a 640px window it already reaches the key hints), so keep this row to one line. It fits the panel's narrowest width (about 422px, at a 961px window).
- Previews: `Game.startPreview()` plays the whole chart through `audio.accompaniment` on its own `TransportClock`, from `previewStartMs` (just before the first note). It starts only after the player picks a song themselves (audio needs a gesture) and loads the sound quietly if needed. `stopPlayback`, `loadMap` and the range setup all stop it. `previewing` in the store drives the "Now previewing" label. When the game has the map's recording (a `.klavi` import, or a map sent with Studio's **Play it**), the preview plays it too through the same `AudioTrackPlayer` on the preview clock, at 100% (`prepareSongAudio` keeps those copies as well as the game-speed ones).
- The song preview and Studio playback play notes through the map's recorded pedal (`withPedal`), or, when it has none, through `withAutoPedal` (`audio/sustain.ts`): each note rings at least 1.2 s, cut at the next strike of the same key. Only the sound changes; the map, falling notes and scoring don't. In-game accompaniment uses only a recorded pedal, never the automatic one.
- Difficulty (1–5) is the map's own `meta.difficulty` when Studio gave it one, for every hand choice, else `estimateDifficulty` (notes per second of the chosen player part); `songDifficulty` picks. Either way it's for browsing, not a game rule.
- Personal bests: `state/bests.ts` (`bestsStore`, localStorage `klavi.bests.v1`) subscribes to `klaviStore` and records every run that reaches `finished` (Auto play excepted), keyed by `recordKey(song.fingerprint, hands)`. The rules are pure, in `engine/judge/bests.ts` (`applyRun`, `countsAsBest`, `isBetterRun`). `Game.publishSong` adds `song.fingerprint` (`mapFingerprint`: notes, hands and tempo only, so renaming keeps a best and editing notes resets it). `lastRun` tells the results screen whether the run was a new best. The engine knows nothing about bests.

### Map editor (Studio tab)

`App` shows either Play (`GameStage`) or Studio, never both: each mounts its own `MidiInput` and `KeyboardInput`, and two `MidiInput`s would steal each other's `onmidimessage`. Both use `sharedAudioEngine()`, so the piano loads once and `Game.destroy` only silences it.

- Studio is `StudioLibrary` (the map tiles, `#/studio`) until a map is open, then `EditorScreen` for it (`#/studio/<mapId>`, keyed by map id, so switching maps remounts the editor). The editor has its own header, so the top bar hides.
- `state/mapLibrary.ts` (`mapStore`) keeps the maps in IndexedDB: `map:<id>` holds `{ id, map, createdAt, updatedAt }` and `map-audio:<id>` the audio file, since maps don't contain it. Which map is open is the URL, not the store, so a reload comes back to it. On first load an empty library takes in the old single draft (`state/editorDraft.ts`, now read-only) and clears it.
- `EditorScreen` saves the doc to its map 400 ms after each edit, and only when the map's JSON actually changed, so opening a map doesn't bump its "edited" time. The audio file is saved when the track's source changes.
- **Edit in Studio** (song select) copies the song into a new map; it never replaces another map.
- **Covers**: `map.meta.cover` is the song's thumbnail, a base64 image data URL kept *in* the map (unlike audio), so it travels with Play it, Edit in Studio, duplicates and every export with no extra plumbing. The cover in the map details drawer (or dropping an image on the editor) shrinks the image to fit 960 × 540 as WebP (`app/lib/coverImage.ts`, around 10–100 KB) and sets it with `Editor.setCover` (one undo step). `parseKlaviMap` drops any cover that fails `isCoverImage` (only png/jpeg/webp/gif base64, at most 2 MB), which is what makes `tileFor`'s `url("…")` safe. Opening a .mid or map file over a map keeps its cover (and its colours and tone) unless the file brings its own. In the game, `Game.loadMap` passes the cover to `Renderer.setCover`, which bakes it once (slight blur, darker at the top for the HUD) and shows it at 30% behind the notes, above the grid floor; a song without one gets the plain backdrop.

- **Colours**: `map.meta.colors` (optional) is two `#rrggbb` strings, kept in the map like the cover. The first is the right hand's, the second the left hand's. `parseKlaviMap` keeps them only if both are six-digit hex (`isMapColors`, lowercased), which is what makes them safe in CSS. They're set in the map details drawer (`ColorsEditor`: Auto, presets from `app/lib/colors.ts`, and one hue slider per hand, each drag one undo step through a coalesce key) with `Editor.setColors` (null goes back to Auto). Opening a .mid or map file over a map keeps them, like the cover. Where they show:
  - **Tiles**: `tileFor(id, { cover, colors })` (`app/lib/tiles.ts`) is the cover, else `linear-gradient(135deg, from, to)` from the colours, else the old hue from the id (`colorsFor`). Song select's glow is the first colour.
  - **Falling notes**: `Game.loadMap` calls `Renderer.setNoteColors`, which rebakes the right and left note textures (`noteColors.ts`: the lightness is clamped to 0.5–0.8 so dark or pale colours stay readable, and the rim is the fill toward white) and moves pooled sprites onto them. Without colours the notes stay cyan (right) and pink (left). Lit keys follow the hand colour. The Studio piano roll still uses its fixed hand colours, and the colours aren't in `mapFingerprint`.
- **Difficulty**: `map.meta.difficulty` (optional, 1–5) is the difficulty song select shows for the song, kept in the map like the colours. `parseKlaviMap` keeps only a whole number from 1 to 5 (`isDifficulty`). It's set in the map details drawer (`DifficultyEditor`: Auto, or a click on one of five bars, which hovering previews) with `Editor.setDifficulty` (one undo step; null goes back to Auto). Without one, song select estimates it for the hands the player chose; the drawer's Auto shows the both-hands estimate, dimmed. A set difficulty shows for every hand choice. It's about the notes, so opening a .mid over a map drops it (`keepingLook` doesn't keep it), and it isn't in `mapFingerprint`, so changing it keeps bests.
- **Tone**: the header's Tone button opens `ToneModal`, a plugin-style window: the map's instrument, a preset, and four effect modules with knobs (`app/components/Knob.tsx`): EQ → chorus → delay → reverb. Both are `map.tone` (`engine/map/tone.ts`), kept *in* the map like the cover, so they travel with .klavi files, Play it, Edit in Studio and duplicates, and the song sounds the same in song select and the game. `map.tone` is optional (older maps play dry), and `EditorDoc.tone` stays undefined until first changed, so opening an old map doesn't rewrite it. `parseTone` clamps every field and fills in defaults rather than rejecting. A knob turn passes a per-knob coalesce key to `Editor.setTone`, so one turn is one undo step; turning a knob on a module that's off switches it on. A preset is effects only: choosing one keeps the instrument (`withSound`), and `presetOf` ignores it.
- **The map's instrument** is `map.tone.sound` (a `SoundId`; absent = "Player's own sound", the player's `settings.sound`, which Settings now calls "Your sound"). `Editor.setInstrument` sets it (one undo step, plays a chord when loaded). Both `Game` and `Editor` play `wantedSound()` = map's sound ?? settings sound, and `syncSound()` switches the shared engine when the loaded map wants a different one: quietly (`switchSound(…, audition = false)`, no chord) when a song is selected or a map opened, so the previous sound plays until the new one is ready. `Game.enableAudio` waits for the song's sound before a run (status `loading-audio`); if it fails but another sound is loaded, the run goes on with that one. Changing your sound only switches when the loaded song has none of its own. Song select shows a Sound stat for songs that bring one, and `song.sound` in the store is the map's own (null otherwise). `parts[].instrument` is an old, unused field from the spike; the tone's sound is the one that plays. The delay syncs to the map's first tempo unless its division is `free`. The tone isn't in `mapFingerprint`, so changing it keeps bests.
- **No sidebar**: the piano roll takes the whole width. What used to be in a side panel lives where it's used:
  - **Map details** (`MapDrawer`, a Base UI Drawer from the left): the header's cover + title (with a pencil) is one button that opens it. It holds the cover, title, composer, license and difficulty.
  - **Tempo and metronome** (`MetronomeButton` in `EditorToolbar`): the metronome button shows the tempo and meter. A click toggles the metronome (the popover ignores Base UI's `trigger-press` reason). Hovering or focusing it opens a Base UI Popover with the tempo (and Tap), time signature, metronome volume and count-in. Once you click or focus inside, it's pinned: leaving with the pointer doesn't close it (outside click and Escape do).
  - **Pickup bars**: a first bar shorter than the bars after it (the meter changes at or before its end, sooner than a bar of the next meter: `pickupTicks` in `grid.ts`) is a pickup, like the 1/8 bar before Chopin's 12/8 or a .mid with an anacrusis. The button shows and edits the meter after it (`meterOf` / `setMeter`, which keep the pickup; a meter whose bars are no longer than the pickup replaces it from tick 0), and the popover says there's one. Before tick 0, `MeterGrid` continues that meter backwards from the first downbeat, so the bar before tick 0 is short by the pickup and the count-in's beats fall on the song's pulse. The count-in into the pickup (`MeterGrid.countInStart`) starts on the bar line nearest a full bar back: a short pickup finishes the counted bar (eleven eighths, then the pickup), a long one gets a whole bar before its own. The metronome doesn't accent the pickup's bar line. Without a pickup, all of this is as it was: the first meter, and a full bar of the bar before the start marker.
  - **Audio track** (`AudioLane`): HTML laid over the canvas's audio lane, using `RULER_HEIGHT`, `AUDIO_HEIGHT` and `KEYS_WIDTH` from `viewport.ts`. Its label column has the volume knob (`Knob size="small"`), mute, and a Base UI Menu for the file (replace, load again, remove). An empty lane shows the drop hint and Load audio. The canvas no longer draws the lane's label or hint. The overlay is `pointer-events: none` except its controls, so the lane's clips still get the pointer.
  - **Pedal lane** (`PedalLane`): a strip between the audio lane and the notes (`PEDAL_TOP`, `PEDAL_HEIGHT`; regions `pedal` / `pedal-label`). The canvas draws the presses (`drawPedal`, a bright edge where each goes down, the hovered or dragged one brighter, and the take's presses live in the take colour); the overlay has the label, a hint when there's no recorded pedal or no presses, and a menu with Remove pedal (`Editor.clearPedal`, one undo step, back to the automatic pedal). It reuses the audio lane's `.lane-*` classes.
  - **Editing presses** works like notes: drag a press to move it, drag an end to move where the pedal goes down or comes up (`hitPress`, the `press` gesture; snapped to the grid, Alt for whole ticks, and only after the pointer moves 3 px, so a click doesn't snap an off-grid press), double-click empty lane to add one as long as the Length setting (`addPress`), right-click to delete (`deletePress`). The doc ops in `doc.ts` are pure and refer to a press by its index in `doc.pedal`: they keep presses sorted and apart (touching is allowed, it's a re-pedal), so the index holds for a whole drag. A drag is one undo step. Adding the first press to a map without one gives it a recorded pedal (the hint says so), and deleting the last leaves `[]`, not the automatic pedal.
  - **Events lane** (`EventsLane`): Spotlights and Freestyles, under the pedal lane (see Run events).
  - **Selection** (`ContextBar`): a bar floating at the bottom of the piano roll, for selected notes (hand, quantize, duplicate, delete) or a selected clip (start with − / +, speed, trim, split, delete).
  - **Errors** (`EditorAlert`) float over the piano roll until dismissed. Help is the header's ? button (`HelpModal`), and hear-the-notes is in the Tone window's "Studio monitor" row.
- `Modal` (Base UI Dialog) closes on Escape, and an open list inside it closes first. Other keys still reach the editor, so Space plays and the computer keyboard plays piano while a dialog is open. Knobs stop arrow keys from reaching the editor. A Base UI number field takes focus when you press its − / +, so Ctrl+Z there is the input's own undo, like in any text field.
- `Editor.ts` is the editor's composition root (like `Game`). It writes coarse state to `editorStore` (a second vanilla store, prefs persisted to `klavi.editor.v1`). The playhead goes straight to the DOM through `onPosition`, not the store.
- **The doc is immutable** (`doc.ts`): every edit returns a new `EditorDoc`, and `History` keeps snapshots. Drags call `history.begin()`, `preview()` on each move, then `end()`, so a gesture is one undo step. Call `Editor.changed()` after any doc or selection change. It re-derives the `TempoMap`/`MeterGrid`, syncs playback (`AccompanimentScheduler.replaceNotes`, metronome resync, clip reschedule) and publishes.
- **Two cursors**: `startMs` (start marker, set from the ruler) is where play and record begin; `playheadMs` (play cursor) follows the clock and returns to `startMs` on `stop()`. `pauseHere()` moves the start marker instead. Edits "at the cursor" (paste, split) use `cursorMs()`.
- **Notes are in ticks, audio clips in ms.** Changing the tempo moves notes with the grid and leaves the audio alone, on purpose.
- Recording follows the game's timing rules: note times come from `clock.fromPerfTime(event.perfMs) - inputOffsetMs`. The take stays outside the doc until recording stops, then lands as one undo step, selected.
- The take records the sustain pedal the same way (`Recording.pedal`; a press during the count-in, or a pedal already down when Record is pressed, starts the take with it down). **Only a take that used the pedal touches it** (`pedalUsed`): it then replaces the doc's pedal from the take's start to where it stopped (`recordPedal`), in the same undo step as its notes, and a press held across either edge joins up. A take without pedal leaves it alone, so a keyboard without one, or the computer keyboard (Space is play/pause in Studio, so it can't sustain), never wipes it. A pedal-only take still lands. `syncPlayback` reschedules notes when `doc.pedal` changes.
- Clip speed changes keep the pitch: `AudioSource.bufferFor(rate)` renders a stretched copy in `stretch.worker.ts` (`timeStretch.ts`, WSOLA) and returns null until it's ready.
- In the editor, Space is play/pause (`KeyboardInput`'s `spaceSustains = false`). Shortcuts avoid the QWERTY-piano letters (A–', Z, X).
- **`.klavi` packages** (`engine/map/klaviPackage.ts`, fflate): a zip with `map.json` (the KlaviMap) and the audio file under `audio/<map.audio.fileName>`. **Export** (header, or the library's ⋯ menu) writes one with the map's audio when it has some; Import and drag-and-drop in song select, the Studio library and the editor read them (`app/lib/songFiles.ts`). A map's `audio` field itself is only the clip layout and file name. `.mid` and `.klavi.json` still import, without audio.
- **Play it** hands the game the decoded file too, since maps don't contain it: `Editor.exportAudio()` → `App` → `setStudioSong` → song select → `Game.loadMap(map, audio)`. The game makes its own `AudioSource` (with its own `Stretcher`) and plays the clips with the same `AudioTrackPlayer`, at `clip.rate × settings.rate`. Copies are rendered at speeds rounded to 0.001, and `clipPlayback` makes up the rest with the node's `playbackRate`, so long songs don't drift. `track.check()` runs from `Game.tick` (it looks every 250 ms) and restarts a clip that is more than 40 ms off the transport, because a stall of the AudioContext clock would otherwise leave the recording behind for good. `Game.start` waits for the copy at the current speed (status `loading-audio` with `preparingSong`).

### Testability pattern

Engine classes take narrowed interfaces and injectable time so tests can fake them. Follow the same pattern for new engine code rather than reaching for globals:

- `TransportClock(output: OutputClock, now = performance.now)`
- `AccompanimentScheduler(clock, notes, instrument: ScheduledInstrument)`
- `parseMidiMessage(data, perfMs)` as a pure function

`AudioEngine` creates the `AudioContext` and must be created or resumed from a user gesture (`Game.enableAudio()` is called from Start). One instrument plays both live notes and accompaniment: the loaded song's own sound (`map.tone.sound`) or else the player's `settings.sound` (catalog in `audio/sounds.ts`). `AudioEngine.setSound()` + `load()` switch it without going silent: the old instrument plays until the new one is ready, and a later choice overtakes one still loading. Both screens call `switchSound()` when the sound they want changes. Accompaniment notes are tagged with a stopId so they can be cut without touching live notes.

Five of the acoustic pianos (Steinway B, Kawai, older Kawai, Knight and Yamaha uprights) come from the Versilian Community Sample Library. `audio/vcslPiano.ts` reads their SFZ itself, because smplr's own Versilian loader ignores `trigger=release`, `locc64`/`hicc64` and per-region `seq_length`, so every key-down would also play the key-off noise and both pedal sets. The pure `vcslPianoPreset` (tested) keeps only the pedal-up attack samples (the engine does the pedal by holding notes), gives each set of round robins its own group limited to its keys and velocities (smplr advances a group's counter on every note the group matches), and gives regions whose file the host lacks the nearest available sample (`MISSING_SAMPLES`: smplr counts a failed sample as loaded and plays nothing). Each catalog entry's `gainDb` matches the default grand's loudness, measured by offline render.

Every instrument plays through `ToneRack` (`audio/ToneRack.ts`), built with the first instrument: EQ (shelves and a bell) → chorus → delay (stereo, ping-pong optional, a high cut in the loop) → reverb (smplr's Dattorro `Reverb`, an AudioWorklet; silent until it loads or where AudioWorklet is missing). Each effect blends dry and wet at equal power, and an effect that's off just has wet 0 and dry 1, so nothing is ever reconnected and the dry path adds no latency. `AudioEngine.setTone(tone, bpm)` sets it; `bpm` is the tempo as heard (map tempo × run speed) for synced delays. `Game.syncTone` uses the run's speed while a run is on and 100% otherwise (preview, your own notes in song select); `Editor.syncTone` uses the doc's tempo. Both set it whenever their map loads or changes, and reset it to dry on destroy. The song's recording and the metronome don't go through it. The numbers come from the pure `toneSettings()`, which is what the tests cover.

## Decided game rules

These are settled product decisions. Don't change them without asking:

- **Hit windows:** ±30 / 60 / 100 / 140 ms for Perfect / Great / Good / Meh, worth 300 / 200 / 100 / 50 points.
- **Combo:** a never-hit note is a Miss and resets the combo. An early or late hit keeps the combo.
- **Wrong notes:** not penalised, only counted as `extraNotes`.
- **Accuracy:** points ÷ (judged × 300).
- **Grades:** SS = 100%, S ≥ 95% with no misses, A ≥ 90%, B ≥ 80%, C ≥ 70%, otherwise D.
- **Modes:** Practice (wait mode), Normal, Survival and Auto play. Normal is the default, with both hands at 100% speed, at the start of every visit.
- **Survival health:** starts full; Miss −12%, Meh −4%, Good −1%, Great +1%, Perfect +2% (strict: nine misses in a row from full fail). The run fails the moment health is empty and shows grade F.
- **Run events:** a Spotlight doubles the score of its notes (never the points accuracy uses); Freestyle notes aren't judged. Details under Run events above (chosen when built, not yet confirmed by the user).
- **Personal bests:** only Normal or Survival runs at 100% speed or faster can set one. Each song keeps a best per hand choice (Left, Right, Both). Higher accuracy wins, then points, then max combo; a tie isn't a new best. Slower and Practice runs still count as plays and are shown as the last practice run. A failed Survival run counts as a play only. Auto play isn't recorded.
- **Keyboard size:** the minimum supported keyboard is 49 keys, with no octave folding. The rendered keyboard is the chart's range widened to whole octaves, clamped to A0–C8 (MIDI 21–108).
