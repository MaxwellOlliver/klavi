# Klavi

A rhythm game for MIDI pianos: notes fall onto a keyboard and you play them. It's piano-faithful (every chart note is a real pitch) and built for pianists from beginner to pro.

This is the **phase 1 spike**: MIDI in → falling notes → judge, with four play modes.

## Run it

Play it at **https://maxwellolliver.github.io/klavi/**. Every push to `main` deploys there.

To run it locally:

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine unit tests (vitest)
npm run build      # typecheck + production build
```

Use **Chrome or Edge** on desktop. Firefox also works, but it asks you to install a site-permission add-on the first time. Safari and iOS have no Web MIDI.

Web MIDI needs a secure context; `localhost` counts. Instrument samples stream from `smpldsnds.github.io` and `gleitz.github.io` the first time you press Start or pick a sound.

### Controls

| | |
|---|---|
| MIDI keyboard | Plug in before or after opening the page (hot-plug is supported) |
| Computer keyboard | `A W S E D F T G Y H U J K O L P ; '` = C4 upwards, `Z`/`X` = octave down/up, `Space` = sustain |
| `Esc` | Pause / resume |
| Drop a `.mid` file | Load it (Mutopia is a good source of public-domain pieces) |

### Modes

Pick one in song select, above Hands and Speed:

| Mode | What it does |
|---|---|
| Practice | Wait mode: the song stops at each chord until you play it. Never sets a personal best. |
| Normal | The song plays on whatever you do. Scored. |
| Survival | Normal with a health bar. Misses drain it, good hits refill it, and the run fails when it empties. |
| Auto play | Klavi plays your part so you can watch and listen. Not scored or saved. |

### Run events

A map can mark stretches of the song that play by different rules (placed in Studio's events lane). A band falls with the notes to warn you one is coming, the arena changes while it runs, and a banner at the top shows how long is left.

| Event | What it does | How it looks |
|---|---|---|
| Spotlight | Every note that starts inside it scores double (accuracy and grades still use plain points). | A gold stage: sweeping lights, gold-edged notes with a sheen, spark bursts on Perfect and Great, burning crackle on held notes. |
| Freestyle | Play whatever you like. Its notes still fall, as faint ghosts, if you'd rather play them as written, but nothing in it is judged: no misses, no combo break, not in the total. | An aurora with stars. Your own notes send a ripple along the line and a ribbon of light up their lane; a ghost you play as written fills in and turns to dust. |

## How it fits together

```
src/
  engine/                 framework-free, no React imports
    Game.ts               wires input → judge → renderer, clock → scheduler
    clock/
      SongClock.ts        interface shared by both clock kinds
      TransportClock.ts   virtual transport: pause, seek, rate, wait-mode barrier
    audio/
      AudioEngine.ts      AudioContext + the chosen instrument (smplr), live notes, sustain pedal
      sounds.ts           sound catalog: grands, uprights, electric pianos, harpsichord, clavinet, organ…
      vcslPiano.ts        reads the Versilian pianos' SFZ files into smplr presets
      AccompanimentScheduler.ts  lookahead scheduler, never past the wait barrier
      sustain.ts          how notes ring: through the recorded pedal, or the automatic one
    input/
      midiInput.ts        Web MIDI, judged on event.timeStamp
      keyboardInput.ts    QWERTY fallback
    judge/Judge.ts        hit windows, combo, accuracy, score, pending chord for wait mode
    judge/modes.ts        play modes and survival health
    judge/AutoPlayer.ts   presses the player's notes on time in auto play
    map/
      types.ts            Klavi map format v1 (ticks + tempo map, parts with hands)
      tempo.ts            tick ↔ ms over tempo changes
      compile.ts          map + chosen hands → notes in ms, player vs accompaniment
      importMidi.ts       .mid → map (hand split heuristics, sustain pedal)
      pedal.ts            sustain pedal spans: merge, replace a stretch, ticks → ms
      events.ts           run events (Spotlight, Freestyle): parse, keep apart, ticks → ms
      demo.ts             Bach, Prelude in C BWV 846, bars 1–11
      songs/              bundled maps made from MIDI files (Chopin, Nocturne Op. 9 No. 2)
    render/
      Renderer.ts         PixiJS neon playfield, pooled sprites, HUD drawn in canvas
      EventFx.ts          run events: arenas, warning bands, banner, tile effects, particles
      keyboardLayout.ts   key geometry, range → displayed octaves
  state/store.ts          zustand vanilla store (settings persist to localStorage)
  state/songLibrary.ts    the songs song select lists (imports kept in IndexedDB)
  app/                    React shell
    App.tsx               top bar; the URL hash picks Play, Studio or a map in the editor
    components/           reusable UI: Base UI controls, knob, modal, icons, sound picker
    hooks/                store bindings (useKlavi, useMaps, …) and useRoute
    lib/                  helpers without React: routes, formatting, note names, song and cover files
    features/
      play/               game stage, song select, pause menu, results
      keyboard/           keyboard range setup and fit line
      settings/           settings screen
      studio/             map library, and editor/ for the map editor
    styles/               global CSS split by area; index.css imports it in cascade order
```

Design rules the code follows:

- **Places have URLs, runs don't.** The hash names where you are (`#/`, `#/studio`, `#/studio/<map id>`), so Back, Forward and reload work. A run has no URL, and Back during one pauses it instead of leaving.
- **React never renders during play.** The game loop runs on Pixi's ticker. Score, combo and judgments are drawn in the canvas, and React only shows menus, overlays and results.
- **One song clock.** `TransportClock` advances with `performance.now()`, the same timebase as MIDI and key event timestamps. `toCtxTime()` maps song time onto the AudioContext clock through `getOutputTimestamp()`, so accompaniment is *heard* on time.
- **Hits are judged on input timestamps**, never on frame time.
- **Wait mode** (the Practice mode) = a barrier on the clock at the next unplayed chord. The clock clamps to the barrier (it doesn't overshoot), and the scheduler holds accompaniment notes at the barrier until the chord is played.
- **The song's recording follows the transport.** A map's audio clips are scheduled on `TransportClock` with `toCtxTime()`, like the accompaniment, and played from a copy stretched to the game speed (pitch kept). A clip that drifts more than 40 ms off the transport (the audio clock can stall) is restarted in the right place. In wait mode the recording fades out at the barrier and picks up from it when the chord is played; play the chord in time and it never stops.

## Scoring

| Judgment | Window | Points | Combo |
|---|---|---|---|
| Perfect | ±30 ms | 300 | +1 |
| Great | ±60 ms | 200 | +1 |
| Good | ±100 ms | 100 | +1 |
| Meh | ±140 ms | 50 | +1 |
| Miss | not played | 0 | reset |

These follow the decided rules: a note you never hit breaks the combo, and an early or late hit keeps the combo but scores less. Wrong notes aren't penalised; they're counted as "extra notes". In Practice you may play the pending chord early, which scores as Meh.

The score on screen and in the results is these points with run events applied: a Spotlight doubles the points of its notes. Accuracy is always worked out from the plain points, so a Spotlight never pushes it past 100%. Freestyle notes aren't judged at all; Practice doesn't wait for them, and Survival health doesn't change during a Freestyle.

Survival health starts full and changes on every judgment: Miss −12%, Meh −4%, Good −1%, Great +1%, Perfect +2%. Nine misses in a row from full health fail the run, which then shows grade F.

Grades: SS = 100%, S ≥ 95% with no misses, A ≥ 90%, B ≥ 80%, C ≥ 70%, else D.

Personal bests come only from Normal or Survival runs at 100% speed or faster. Each song keeps one per hand choice (Left, Right, Both), shown in song select with its grade on the song's row. Slower and Practice runs count as plays and show as your last practice run. A failed Survival run counts as a play only, and Auto play isn't recorded. Bests follow a song's notes, not its file: re-importing a song keeps its best, and editing its notes (or its run events) starts a new one.

## Bundled songs

| Song | Source | License |
|---|---|---|
| J. S. Bach, Prelude in C major, BWV 846 (bars 1–11) | Written for Klavi | Public domain |
| Frédéric Chopin, Nocturne in E♭ major, Op. 9 No. 2 | [Mutopia Project, piece 1590](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1590), maintained by Renato Biolcati Rinaldi, from the G. Schirmer edition (1881) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |

The nocturne's map (`src/engine/map/songs/chopin-nocturne-op9-no2.klavi.json`) was made from Mutopia's MIDI file and is shared under CC BY-SA 3.0 like its source. Changes from the source:
- the pickup has a bar of its own;
- the dynamics, which the file keeps as channel volume, became note velocities;
- a sustain pedal was added (the file has none).

## Not in the spike yet

- Calibration screen (an input-offset slider stands in for now)
- Note-off judging for held notes (only note starts are judged)
- Per-part instruments for accompaniment (every part plays on the one chosen sound)
- `AudioTrackClock` (a clock that follows the audio file): the transport stays the master and the recording is scheduled on it
- A player profile
- More bundled songs: the library ships with the Bach demo and Chopin's Nocturne Op. 9 No. 2, and you can import `.mid` files

## Studio (map editor)

The **Studio** tab opens on your maps, kept in this browser. **New map** starts an empty one, **Import** starts one from a `.klavi` package (the map with its song), a `.mid` or a `.klavi.json`, and clicking a map opens it in the editor (its ⋯ menu duplicates, exports or deletes it). Click the thumbnail next to the title in the editor header (or drop an image on the editor) to give the map a cover: it becomes the song's thumbnail in Studio and song select and the dimmed background behind the falling notes, and goes along when you export. The map details (same button) also hold the map's two colours, from a preset or a hue slider each: the first colours the right hand's falling notes and the second the left hand's, and a map without a cover shows them as its thumbnail gradient. The map details also set the difficulty song select shows: Auto estimates it from how many notes a second the part has, or pick a level from 1 to 5. **Edit in Studio** on song select copies a song into a new map. The editor is a piano roll with the song's audio on a track above the notes, and it saves as you go.

- **Record**: press `R`, and after a one-bar count-in play along on your MIDI keyboard (or the computer keyboard). Notes land where you played them, and the take comes in selected so `Q` snaps it to the grid.
- **Sustain pedal**: play your keyboard's pedal while recording and it's kept with the map, in the pedal lane under the audio track, so the song sounds the way you pedalled it in Studio, song select and the game (it's never scored). A take that uses the pedal replaces the pedal where it plays. Adjust it by hand like notes: drag a press to move it, drag its ends to change when the pedal goes down and comes up (Alt ignores the grid), double-click the lane to add a press and right-click to delete one. Remove pedal in the lane's menu goes back to the automatic pedal, which lets each note ring a little. Imported `.mid` files bring their pedal too.
- **Run events**: the lane under the pedal holds the map's Spotlights and Freestyles (see Run events above). Double-click it to add a Spotlight two bars long, double-click an event to switch it between Spotlight and Freestyle, drag an event or its ends to move or resize it, and right-click to delete it. The lane's ⋯ menu adds either kind at the start marker. Each event tints the notes it covers.
- **Two cursors, like Reaper**: the violet start marker (click the bar numbers) is where playback and recording begin; the play cursor moves while playing and jumps back to the start marker when you stop, so you can retake. `Shift+Space` pauses where you are instead.
- **Add notes like Reaper's MIDI editor**: double-click the grid to add a note in that lane (its length is the Length setting, its hand the Hand setting). Drag a note to move it or change its lane, drag its right edge to resize it (Alt ignores the grid), right-click to delete. Drag on empty grid to select a box of notes; `[` and `]` put the selection in the left or right hand.
- **Grid and metronome** follow the map's tempo and time signature. Set the tempo by typing it or with Tap. Changing it keeps notes on their beats.
- **Audio track**: load an MP3/OGG/WAV, drag the clip to line its beats up with the grid, drag its ends to trim, Alt+drag an end (or type a speed) to stretch it. Speed changes keep the pitch (time-stretched in a worker). Split (`B`) and delete clips to make a shorter version.
- **Play it** loads the map in the game, with its recording: it plays along with the notes at any speed, pauses with the game, and waits with wait mode. **Export** downloads a `.klavi` file: one zip holding the map and its audio file, so the song travels with it. Song select imports `.klavi` files too and plays their recording in the preview and the game. Each map, audio included, is kept in the browser.

```
src/engine/editor/
  Editor.ts            composition root: transport, recording, pointer gestures, shortcuts
  EditorView.ts        canvas piano roll (ruler, audio lane, notes, keys)
  doc.ts               immutable editor doc + edit operations (notes in ticks, clips in ms)
  history.ts           undo/redo over doc snapshots, drag gestures as one step
  grid.ts              bars, beats and snapping over meter changes
  Metronome.ts         lookahead click scheduler
  AudioTrackPlayer.ts  plays audio clips on the transport, holding at wait mode's barrier (editor and game)
  AudioSource.ts       decoded file, waveform peaks, stretched copies (worker)
src/engine/audio/timeStretch.ts   pitch-preserving time stretch (WSOLA)
```
