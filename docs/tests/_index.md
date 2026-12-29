---
title: Testing strategy and coverage map
updated: 2026-12-29
---

# Tests

**Pyramid.** Vitest unit tests on pure modules and the server (with real git against a bare repo);
Playwright e2e for every flow, against the built server, with a bare repo standing in for GitHub and a
generated 110 Hz tone as a fake microphone. CI runs all of it on every pull request and every merge to `main`, and a
pull request merges only when it is green (ADR 0051)
(`pnpm gate` runs the same locally; before a push only `pnpm quick`, everything but e2e, plus a changed flow's own spec). The coverage gate is 75% lines, functions and statements, and 70%
branches (currently about 93% of lines). On CI the e2e run stops itself after 20 minutes, the step after 22 and the
job after 32, so a hang fails the step and uploads the Playwright report; on 4 Dec 2026 a hang ran into the job's
25-minute limit instead, and GitHub kept neither the log nor the report. The run's own limit was 13 minutes until
11 Dec 2026, when the suite (167 tests) took 12.1 minutes and one retry pushed two runs past it with 8 tests unrun;
keep about 5 minutes above the slowest green run.

**Evidence for a pull request** (ADR 0052). CI keeps the results of every unit and e2e test, and every picture in `evidence/`,
so a claim under "📸 Evidence" can point at a test by a part of its name, or at a picture by its id. For a new picture, add
`await page.screenshot({ path: 'evidence/<id>.png' })` to a test that already has the screen open. The id is small letters,
digits and dashes. The repo is public, so a picture holds only test data. A run may keep 50 files, the test reports included: when
it is full, take out pictures no open pull request names, and keep the checks around them.

**Exempt from the unit coverage gate, covered by e2e instead** (listed in `vitest.config.ts`): React
components (`*.tsx`), the Web Audio metronome engine, the microphone hook and its shared pitch stream (`pitch-stream.ts`, whose pure helpers are unit tested), the `MediaRecorder` wrapper for Record myself (`mic-recording.ts`, covered by `record-myself.spec.ts`), the Play-along sample player, the annotation autosave hook,
the pdf.js loader, the sync polling hook, and the server's `main.ts`/`log.ts` wiring. These are thin
adapters over browser or process APIs; their logic lives in pure modules that are unit tested.

## Unit and integration (Vitest)

Each heading is a suite; each bullet is something it covers.

### `apps/server/test/git.test.ts`

- a fake `git` that takes 0.6 s: an ordinary command is cut off at a 200 ms exec timeout, a push is not, and a push timeout can be set on its own (red first)

### `apps/server/test/sync-engine.test.ts`

- batching, flush, outage then retry, rebase over a remote commit, crash recovery, local mode
- a save landing while a commit is being made waits for it and is never folded in under another change's message (red first: a pin went into the 'Annotate' commit and its own message was lost, seen in the library e2e on 4 Nov 2026)
- an edit saved between a commit and the rebase that conflicts with GitHub's copy of the same file is reported as a conflict, the next commit is refused (`commit-failed`) and the remote never gets conflict markers (red first)
- autostash conflict advice and recovery, a hand-made stash, the startup message (red first)
- a failed commit is still retried when the push in the same flush succeeds, because an earlier push had failed and left a commit unpushed (red first: the push cancelled the retry and the edits stayed uncommitted)
- commits made on GitHub (ADR 0061), against real git: a new one arrives, by itself every so often and when asked, though not more often than the gap; a save waiting here is left alone and both arrive later; a save that lands during the fetch goes first; GitHub out of reach is quiet and is caught up with; nothing is touched when files changed without a save or the copies have diverged

### `apps/server/test/piece-versions.test.ts` (ADR 0061)

- a piece's folder and description and a version's level, recording and checks survive every other kind of edit, also a whole `music` list from an older page, and are not written until used
- several versions are transposed in one save and an unknown file changes none; the composer's key is kept until it is cleared (ADR 0062)
- one version is described at a time; a description or folder typed over a newer one is refused with what is stored; a removed track is dropped as a recording

### `packages/shared/test/folders.test.ts` (ADR 0061)

- a piece saved before folders reads as it was; what a folder, a level, a check and a recording may be; the text a person types; the folders and pieces of a level

### `apps/server/test/data-repo.test.ts`

- slugs, uploads and caps, patch rules, annotations, PDF-mark import once, loops, setlists, log, path traversal, what counts as an edit, pins, metronome settings (first save, change described, older save ignored, no-op not written, range), music files (zip, XML and MIDI header checks, a .mid stored under its own name, transposition message, removal)
- drawings on a music file are described by bar and removed with the file (red first)
- drawings on a music file's falling notes are kept in their own file beside the stave's, described by bar (`Draw on the falling notes in … (file bar N)`), skip no-op saves, are removed with the file, and are refused for a PDF
- fingering is kept per written note per music file with a commit naming the note, refuses an unknown file, a made-up key or a finger outside 1–5, and goes with its music file
- a switch to drums is described in the commit message and a `settings.json` from before drums reads with defaults
- a gap click change is described (`gap.enabled false → true`), a `settings.json` from before it reads with the default gap, and a play or mute outside 1–16 is refused (red first)
- one music file is transposed by name (`transposeFile`) without sending or overwriting the others, an unknown file and a transposition out of range refused (red first)
- a finger on a grace note before the first beat keeps its negative-tick key
- a file's own source is set and removed through `fileSource` with its own commit message, the piece's source is untouched, a rename of the file lists keeps it and a `source` smuggled into a file list is dropped, an unknown file refused (red first)
- the practise-today facts (only pinned or hard-bit pieces, each person's own best speeds, last practised and best BPM, empty library)
- the practise-today facts also list a piece tagged warm-up (`Warm-Up`, `warmup`) that is neither pinned nor has a bit, carry every listed piece's tags, and leave out a `warm-ups` lookalike (ADR 0045, red first)

### `apps/server/test/http.test.ts`

- trusted networks, CRUD, error mapping, byte ranges, SPA caching
- every served file (PDF and MuseScore; whole, 206 and 416) carries `nosniff` and `Content-Security-Policy: sandbox` (red first)
- fingering set by one person is what the other reads, and a finger of 7 is a 400
- drawings on the falling notes round-trip through `/annotations/:file/falling`, apart from the stave's, and a PDF refuses them (422)
- a page turn is stored in quarters (45° and page 0 refused), survives a drawing change and a PDF-mark import, and turning back to 0 removes it (red first)

### `packages/shared/test/annotation-changes.test.ts`

- a drawing's changes name what was added, edited, moved to another page and removed, and nothing for the same drawing
- applied to what the server holds they keep marks made elsewhere since, keep the drawing order and the PDF import marker, drop an emptied page, move rather than copy, and ignore removing a mark already gone

### `packages/shared/test/gap-click.test.ts`

- `gapSilent` over whole cycles for 2/2, 1/3, 3/1 and 1/1 and a long run, bar 0 always sounds, a disabled gap never silences, the default is off with two bars on and two off, play and mute are whole numbers from 1 to 16, and the metronome settings and play-along preferences default, keep and refuse a gap (red first)

### `apps/web/test/gap-click.test.ts`

- which bar a click counts from (the loop's first bar when looping, else the bar Play started from), every click in a bar answers alike
- through the real `PianoPlayer` on a fake audio clock (`fake-audio.ts`, which now records each oscillator's start time): every click plays while the gap is off, the silent bars are skipped and the change is logged once, a loop counts from its own first bar, a seek counts again from where it lands, changing the notes while it runs keeps its place, and the count-in always sounds (red first)
- with Click on, a loop, no count-in and a gate that holds at the loop's first beat once the wrap is scheduled, the first click of the next pass is not scheduled at the wrap and the player is held (red first: the click transport was pumped before the note transport re-aimed the limit)

### `packages/shared/test/files.test.ts`

- .mid and .midi are music with an `audio/midi` type and are offered by the upload pickers
- MIDI and zip headers told apart

### `apps/server/test/files.test.ts`

- git-friendly JSON, path containment

### `apps/web/test/distraction-free.test.tsx`

- the controls of distraction-free mode: shown at first, hidden after a rest, back on a move of 4 pixels but not on a shake, held by the mouse but not by a finger's tap, by the keyboard, a box being typed in and an open menu, focus let go when they hide, away during and between strokes, not under a clicking mouse, back for a touch
- full screen: ended by the browser, closed by the app, refused, granted too late, missing
- the button, `\` and Esc, a text box that keeps them, an Esc handler added later that wins, a notice only while the mode is on

### `apps/web/test/metronome.test.ts`

- spacing, accents, subdivisions, no drift over an hour, trainer, tap tempo
- the gap click: off by default so every tick sounds, ticks keep their times and bars while only the sounding bars make a click, it opens on sounding bars, drums are silent too, the speed trainer is untouched and the bar count survives a change of tempo while running (red first)

### `apps/web/test/drums.test.ts`

- every groove at every subdivision bar by bar (kick, snare, side stick, hat, ride, swing and shuffle placement), accent, picking a groove sets the beats and a longer or shorter bar cycles the groove, swung rides exact an hour in, the trainer with drums, settings written before drums parse with defaults (and a bad groove falls back), the play-along's groove per meter and 6/8 in eighths, the side-stick count-in, and every drum voice schedules a source that starts and stops (fake audio context)
- the play-along plays the same groove at every hits-per-beat level: the rock kick on the and of 3 and 6/8's last-eighth open hat at one a beat, only hats added as the level goes up (1–4 a beat in four, 8 thirty-seconds too; 1, 3 or 6 a dotted beat in 6/8, 12 thirty-seconds too, plus its open hat), clicks only between the beats above one a beat, Auto adds hits as the speed drops so no gap passes 0.6 s, a hit between the beats lands later at a slower speed (all three timing checks red with the offset ignored), and a stored Half-beats reads as eighths

### `apps/web/test/wait-for-me.test.ts`

- Wait for me: which lanes are yours (muted ones, else visible ones; hidden and ✂️ thinned-out notes never), targets grouped by onset in sounding pitches after transposing, a chord in any order and by held keys, a chord forgotten after 300 ms, wrong keys counted without moving on and not right first time, early keys, loop jumps, time waited across pauses, stats kept when targets change
- judging the pass so far (red first): a pass with every target played and no wrong key is clean, one with a wrong key (even put right afterwards, or at the target still being waited for) is not, one that began after the span start is not whole, a span with none of your targets says so, and a wrap closes the pass with the span that ended and starts the next at the new span's start (how a loop grows backward)

### `apps/web/test/pass-record.test.ts`

- pass accuracy (hits over everything judged), clean at or above a threshold, never for an empty pass
- the timing bias (median of the hits' real-millisecond offsets rounded to 5 ms, early negative, nothing under 8 hits, misses and wrong keys left out, a per-hand figure only when both hands have 8 hits and the lanes are hands, never a negative zero)
- the Rhythm and Wait for me pass records (and `RhythmSession.timed()`, the timed hits of every pass since a reset, kept by the bias) are in `rhythm-session.test.ts` and `wait-for-me.test.ts` (timing in real milliseconds, pending targets left out of the provisional pass, settled at a wrap, a finish or a jump, per-target wrongs and waits)
- a Rhythm wrap to a different span closes the pass with the span that ended and starts the next at the new span's start (`rhythm-session.test.ts`, red first)

### `apps/web/test/wrap-plan.test.ts`

- the wrap plan through the real `PianoPlayer` on a fake audio clock (`fake-audio.ts`, shared with `rhythm-loop.test.ts`): the planner is asked once per wrap although the notes and click transports both reach it, its speed and loop take over at the wrap, the whole pass is still reported with the loop that ended, setting the loop the planner chose does not restart the pass, no planner or a declining one ramps as before
- the transport-level plan, `takeWraps`, equal-loop and `previousPassSpeed` cases are in `music-play.test.ts`
- the gate's `wrapped` and `looped` are told the loop that ended and the loop the next pass plays, when the wrap is scheduled and when it is played (red first)
- a pause in the last 0.15 s of a pass, which drops a scheduled wrap, leaves Wait for me able to hold again (a gate with a variable limit and a held spy, on a loop that is then switched off and sought) and puts the ramp's speed back, so the next Play steps once and not twice (both red first)
- a whole pass delivered after the loop was changed still carries the loop that ended

### `apps/web/test/clean-gate.test.ts`

- the clean-pass gate's verdicts: advance after a clean pass, hold after one that was not or had nothing judged, step back by the ramp never below the speed Play was pressed at, several clean passes in a row and a miss starting the count again, a pass that began mid-loop never counting nor stepping back, no verdict when none of your notes are in the loop, a reset on seek, the best speed credited only to a settled clean pass, a settled pass worse than the decision restarting the run, and the wording of each verdict
- `judgePass` on its own (red first): a pass that began at the loop start is judged with the gate's threshold, one that began later or judged nothing is never clean, and a span with none of your notes says so and leaves the call to the caller

### `apps/web/test/clean-gate-flow.test.ts`

- the gate end to end with the real hook, `PianoPlayer` and Rhythm session on a fake audio clock: a pass nobody plays holds the speed and is not credited, the next pass played cleanly advances by one ramp step and is credited

### `apps/web/test/transport-hold.test.ts`

- the transport's limit: nothing scheduled from it on, no note lost or repeated on resume, a limit behind the music ignored, pause at a given song position, running only after the lead-in, the wrap hook

### `apps/web/test/midi-input.test.ts`

- MIDI messages (note-on, velocity-0 note-off, channels, ignored messages), every connected keyboard heard, hot-plug and unplug (held keys let go), no MIDI, permission refused two ways, other failures, stop

### `apps/web/test/computer-keys.test.ts`

- the computer keyboard as a piano: A W S E D F T G Y H U J are C to B, K and M and every shortcut key left alone, Z and X shift the octave within limits, key repeat, modifiers and text boxes ignored, held keys released at their own pitch, the key claimed from other handlers
- while drawing every key goes to the drawing tools, and the piano plays again after (red first: H E T A S played notes)

### `apps/web/test/keyboard-hit.test.ts`

- which piano key is under a point (black keys on top, overlaps, edges), the same place the canvas draws it, where to click each key, and expected, pressed and both painted in different colours

### `apps/web/test/falling-marks.test.ts`

- where a mark on the falling notes belongs: a pitch to the middle of its key and back, between keys and past both ends, any width and fitted range
- a mark's place in its bar at any look-ahead, through a transposition and across a bar line
- a mark shown on every pass of a repeated bar from each pass's own length and nothing for a bar never played
- a new mark filed under the bar passing where it began (before and after the music too), an update or erase on a later pass acting on the one mark, and a change of look-ahead, speed, key and keyboard between drawing and showing

### `apps/web/test/tuner.test.ts`

- note maths, cents, nearest string, median
- the drone's pitch (12 Dec 2026, ADR 0043, red first: `droneHz` and the A4 limits did not exist): each open string of standard tuning at 440, A2 at 432 and 442, every tuning's strings at 438, drop D's low string, nothing for a string the tuning lacks, and nothing while A4 is outside 400 to 480

### `apps/web/test/drone.test.ts`

- the engine's drone on the fake audio clock (12 Dec 2026, ADR 0043, red first: the module and `setDrone` did not exist): one triangle oscillator at the pitch, a fade in from silence to a soft level, a fade out with the oscillator stopped after the fade and never at once, a switch that fades one out as the other starts, the same pitch held again starting nothing, releasing with nothing held doing nothing, a start overtaken by a release never sounding, and a running metronome untouched

### `apps/web/test/tuner-drone.test.tsx`

- the tuner's string buttons with the tuner hook and the metronome provider mocked (12 Dec 2026, ADR 0043, red first: the strings were spans): six buttons released to start with and a tooltip each, a tap holds the pitch and shows pressed and a second tap releases, another string switches, the A4 box is respected and followed, a tuning change lets go, starting a drone stops a listening tuner once and never starts it again, a tuner that is not listening is left alone, and leaving the page lets go
- Start tuner lets go of a sounding drone, and a sound that cannot start shows a red line and lets the button go
  (red first: the drone stayed on, and the failure was only logged)

### `apps/web/test/looper.test.ts`

- loop normalising, wrap, peaks, time format

### `apps/web/test/history.test.ts`

- undo/redo, coalesced drags, no-ops, limits, imports added to every undo step

### `apps/web/test/geometry.test.ts`

- hit-testing every item kind, bounds, paths

### `apps/web/test/turn.test.ts`

- page turns from the top, tall pages, spreads, bounds

### `apps/web/test/practice.test.ts`

- timer, durations, totals, best tempo, streaks

### `apps/web/test/search.test.ts`

- fuzzy search, tags, setlist ordering
- words in a folder, in what a piece is about and in what a version is about (ADR 0061)

### `apps/web/test/folder-route.test.ts` (ADR 0061)

- a folder to its address and back, accents, spaces and a percent sign too; an address that is no folder is the library itself

### `apps/web/test/version-checks.test.ts` and `version-cards.test.tsx` (ADR 0061)

- checks newest first; the last day and every open one; a track that is a version's recording is not a backing track
- a card says it all, a plain file stays plain; the form sends only what changed, asks when the text was changed elsewhere and keeps what was typed when a save fails
- every version has 🎧 Listen; they play one at a time and stop when something else starts or the page is left; one that cannot be played says so

### The app plays every version (29 Dec 2026, ADR 0062)

- `apps/web/test/performance-file.test.ts`, `piano-graph.test.ts`, `strikes.test.ts`: what a performance file may hold, starts on the 44.1 kHz
  grid, the level of each key and layer, the fade, the level followed over time, octaves at the ends of the keyboard, which note gives way
- `apps/web/test/listen.test.ts`: every key starts exactly where the list says, a jump lands on a whole sample, the end leads back to the
  start, a stop while getting ready plays nothing; which address a library card opens
- `apps/web/test/piano-graph.test.ts` also adds up a note's way to each ear (`test/support/wired-audio.ts`) and counts the nodes a note
  makes, which go when it is unplugged
- `apps/web/test/ceiling.test.ts`: nothing changes up to 0.95, and nothing passes 1
- `apps/web/test/gain-line.test.ts`: a level that changes while sound plays glides, and playback from the start is exact; in another
  key the level is 0.8 of the same line, and in the written key it is untouched (also `piano-graph.test.ts` and `listen.test.ts`)
- `apps/web/test/player-sound.test.ts`, `stutter.test.tsx`: the sound buffer on each kind of screen, live notes that fade, a note's nodes that go when the browser says it has ended, and a stutter that is
  counted, logged and said, or nothing at all where the browser does not count; a player says what it is doing to whoever measures it
- Recording a sound problem ([ADR 0063](../adr/0063-recording-a-problem.md)):
  - `packages/shared/test/problem-report.test.ts`: the shape and its bounds; sign-ins, tokens, email addresses and address queries are taken out;
    lines made to be slow (long runs of `/`, `a-`, `x@` and more), as many as fit in the greatest report, are cleaned quickly
  - `apps/server/test/problem-reports-http.test.ts`: passed on with the phone's key, the person key and never an email; another kind, a bad key
    and one that is too big are refused; the report box down, slow, full or without a number is an error in words; off without `REPORTS_URL`
  - `apps/web/test/problem-log.test.ts`: the console works as before, the oldest lines go first and are counted
  - `apps/web/test/problem-sampler.test.ts`: `not supported` where a browser cannot tell, the sound's clock falling behind, a late timer,
    loudness from beside the signal, heard from the moment a player sounds until it leaves or changes its output, and players let go at the end
  - `apps/web/test/problem-page.test.ts`: how often the page was stuck and by what, failed promises, and what the device tells about itself
  - `apps/web/test/problem-queue.test.ts`, `problem-recorder.test.tsx`: kept before it is sent, the same key again, a sign-in page is a
    failure, the limit of 10 minutes, a closed or hidden page, a page that goes away before the report is written down, another tab that sends an older draft, never more than
    five, a device that can store nothing (and says so), a new try by itself after a longer and longer wait, too big means the oldest lines go
- `apps/web/test/expressive-playing.test.ts`: the pedal down, changed, up, repeated and jumped over, a key struck again, rolled chords, the
  loudness of single notes, and that none of it moves a written time
- `apps/web/test/like-a-person.test.ts`: a performance's notes paired with the score's, its slow drift taken out and the hands left apart,
  a note nobody played, a list for other music; the app's own touch: the same every time, written times unchanged, what the file says wins, piano only
- `apps/web/test/key-story.test.ts`, `choose-version.test.tsx`: the key in words, the learning key and back, a key the versions share,
  the question with its way to carry on, one save for all versions

### `apps/web/test/settings-store.test.ts`

- metronome settings stamped locally, old key read as never synced, reconcile with the repo (adopt newer, push newer, none) a stored sound or groove it does not know falls back to click and rock (in drums.test.ts)
- settings saved before the gap click gain the default gap (off, two bars on, two off), a chosen gap is kept, a partial one is filled in and a nonsense one falls back, and a gap-only change is pushed (red first).

### `apps/web/test/music-parse.test.ts`

- one waltz (tie across a bar, repeat with endings, triplet, grace note, two hands) as MuseScore 1.14/2.06/3.02/4.50 .mscx, .mscz, MusicXML and .mxl gives identical notes
- linked tab and percussion staves skipped
- voice offsets, repeated bars, dynamics, tempo changes, section breaks, transposing parts, D.C./D.S. from MusicXML
- local time signatures (red first)
- MuseScore 2.06/3.02/4.50 converted to MusicXML play exactly the same, with beams, tuplets, grace notes, ties, endings and repeats written
- clicks per beat (dotted beats in 6/8) and the count-in bar
- export respells MusicXML for the transposed key (up and down, pitches +n, key signature), writes a type-1 MIDI with a track per staff, and names files `Name (+2).ext`
- slurs survive the converter in 2.06, 3.02 and 4.50 (3.x red first)
- MuseScore 1 files: a pickup bar from the time signature list, clefs from the clef lists, the opening key, title and composer from the title frame's HTML, fingering from note text, a second voice placed by its own tick, 0.9-style pitches as attributes and lengths in ticks, drums left out, an old two-note tremolo as two halves
- a two-note tremolo in MuseScore 3–5 plays its real length (red first)
- unnumbered staves (MuseScore 5) match their parts (red first)
- a note that starts while its voice still holds a longer one keeps its place in MusicXML (red first, Tempest bar 364)
- the combined bar MuseScore 3–5 save for a multi-measure rest is skipped (red first)
- export moves every key change by one interval with notes spelled in the key in force (red first), and the MIDI is parsed event by event against the performance
- title and composer from every encoding and from a MuseScore title frame, first line only (red first)
- a two-line title frame joins its lines while the composer keeps its first (red first)
- clicks lie on a grid inside each beat (halves, thirds and quarters; sixths of a dotted beat in 6/8), each knowing its beat's length, and carry their meter's groove: waltz in three, rock in four, 6/8 in two dotted beats
- a pickup bar plays as the last beats of the bar after it (a waltz pickup is an unaccented beat 3, red first: it was a rock downbeat)
- a grace note before the first beat gets a fingering key the server accepts, in MuseScore and MusicXML (red first: `t-60` was refused)

### `apps/web/test/midi.test.ts`

- the MIDI reader: running status, velocity-0 note-off, overlapping notes of one pitch first in first out, a note never switched off, stray note-offs, sysex and controllers skipped, a format 0 file split by channel with the percussion channel left out, two staves joined into one piano part with the higher one on the right, bars from the time signature (3/4, 4/4 default, a change to 6/8 with dotted beats), tempo, key and title (a "Track 0" placeholder ignored), GM program to instrument and the file check's verdict, any division scaled, SMPTE, format 2, a truncated file and a file with no notes refused with a reason
- the round trip: the app's own MIDI export of both fixture waltzes (and one at 90 bpm, and one transposed) reads back with the same pitches, velocities, starts and ends within 1 ms, bar count, tempo and key (red against the old exporter, which wrote neither key nor bars), plus the fixture writer's file read for ties, bars and tempo changes

### `apps/web/test/loop-range.test.ts`

- loops by the beat: the bar and beat under a time, a loop from two beats in either order (a whole-bar edge left out), its seconds (whole bars exactly as before), To here ending at the nearest beat line, comparing loops beats included, and the label's bar and beat numbers
- `findLoopBySpan` finds the saved loop that plays exactly the span a pass played (whole bars and a beat loop), and nothing for a span no loop plays, which is how a pass is credited to its hard bit whatever loop is on when it is reported (red first)

### `apps/web/test/grow-loop.test.ts`

- grow the loop (red first): the first span is one bar or one beat from the start of the goal (forward) or the end (backward), each step adds one bar or one beat toward the goal's other end and stops at the goal, a one-bar or one-beat goal is whole at once, growth through a repeat follows the order the bars are played and a goal that starts and ends inside a bar never grows past either end
- `isWhole` compares spans whatever the way they are written
- `growProgress` counts what the readout says (bars played, a repeated bar counted each time it plays, beats when growing by the beat or when either end of the goal falls inside a bar, forward and backward)
- the `GrowLoop` state: a reset says why, an advance after a clean pass widens and after a pass that was not clean keeps the span, never shrinks, tells listeners only when something changed, and a changed goal or setting starts again at one step

### `apps/web/test/shuffle-bag.test.ts`

- shuffling hard bits (red first): a bag holds every bit once in a shuffled order without changing the list, never opens with the bit just played (the repeat is swapped for another), and one bit plays again
- a run stays on a bit for its passes then moves to the next in the bag counting the bits still to come, plays every bit once per bag and never the same bit twice in a row across bags over 100 seeds, takes a new number of passes at once, forgets a deleted bit and moves on at once when it was the one playing, and puts a bit saved meanwhile into the next bag
- the store needs two bits to start, tells the page on every change and gives the same snapshot when nothing changed, stops with a logged reason, turns itself off when a delete leaves fewer than two, and moves on once per wrap however many times that wrap is planned

### `apps/web/test/music-play.test.ts`

- repeat unrolling (endings, D.C. al Fine, D.S. al Coda, jumps on the last pass, sections, runaway repeats), transport timing, a count-in held at the loop start before every pass, speed and loop wrap, the 5% floor and each pass exactly a chosen share faster than the last (or, in fixed mode, the same points faster: 60% → 61% → 62%, with the next-pass hint following), stopping at its target, `rampAtTarget` agreeing with when the next-pass hint is gone, key names and transposition, keyboard fit and layout, sample choice, on-screen notes
- interval names for each transposition
- timemap spans, sounding notes and playback time to written score
- a seek, speed or loop change during a count-in keeps the music waiting (red first)
- during a loop pass's count-in the speed reads as the coming pass's and a change keeps the count-in (red first)
- the transport is not running during a loop count-in, as during the first, so Wait for me does not stop the music and does not judge keys inside it (red first)
- a loop pass counts for best speed only when it ran whole, at its own speed, and passes nobody collects are capped at the latest 16 as wraps are (red first)
- clicks lie on a grid inside each beat (halves, thirds, quarters; sixths of a dotted beat), each knowing its beat's length, and carry their meter's groove
- a piece counts as piano unless a part is a guitar
- a tied note joins across the barline even when another voice on the same staff plays the same pitch (red first)
- `hands.test.ts`: Gran Vals bar 17 splits with the octave's lower note in the left hand and the chords under the right, a high melody goes right and a low bass left, and 300 beats of seeded guitar-like texture never cross the hands
- ✂️ thin octaves leaves out Gran Vals bar 18's lower A so no hand holds an octave, keeps a bass octave, an unequal copy and an inner octave under a held tune, and puts a left-out note in no lane, and the grand staff leaves it out too
- a comfortable repeated chord stays in one hand, alone or over a held bass (red first)
- with ringing tails a key is up after its 0.2 s strike (or sooner for a short note) and the split still never crosses
- `grand-staff.test.ts`: a guitar-style score becomes one part with a treble and a bass staff holding C3 and G3 below and the rest above, and a tied note stays in the hand that struck it (red without tie-following), and the first playing of a repeated note decides its hand (red)
- a grow step at the wrap (red first): the planner widens the loop keeping the speed and the place with no restart, and the next pass starts at the new span's start
- a shuffle step at the wrap (red first): the planner moves to the next shuffled hard bit's loop after its passes, holding the speed and the place with no restart, and the wrap reports the loop that ended and the one that follows

### `apps/server/test/http.test.ts` (two people)

- `/api/today` gives each person their own best speeds, last practised and best BPM
- with an owner set, each person's practice log, resume state and hard-bit best speeds stay apart, old log lines and no-email requests are the owner's, and a person's best never overwrites the owner's (red when everyone counts as the owner)
- removing one music file keeps the other person's bests on another (red: 0 instead of 0.35)
- a best raised through its own call never drops a bit added meanwhile and is kept only if faster
- replies carry `X-Person` and a resume push carrying someone else's cache is refused with 409
- the owner's sessions still list once the owner setting is unset (red: stamped sessions hidden)
- drawings on the falling notes round-trip through `/annotations/:file/falling`, apart from the stave's, and a PDF refuses them (422)
- a hard bit keeps its beats (red without the schema fields)

### `apps/web/test/practice-session.test.ts`

- play-along practice logging: only time played counts, loops and top speed in the note, due after two minutes paused once a minute is played, resets, tempo out of range left out
- a flush while playing (the page being hidden) logs the session so far and keeps timing the rest at the same speed, while a flush when paused starts nothing (red first)

### `apps/web/test/music-corpus.test.ts`

- **opt-in** (`MUSIC_CORPUS=<dir>`): MuseScore's 69 repeat test scores must play in MuseScore's bar order (67 match, 2 tracked as known differences)
- MuseScore's 26 MuseScore 1 compatibility files (`compat114/`) must play the same as MuseScore's own conversion of each (24 match; 2 tuplet files where MuseScore's conversion nests the triplets, tracked as known differences)
- the 27 old MuseScore demos (`ms1/`, formats 1.9–1.24) must read every written note
- real files (OpenScore CC0 songs, MuseScore demos, W3C MusicXML samples, Gran Vals) must parse to exactly the number of notes a plain text count finds (silent `play=0` notes and part extracts left out), and every real MuseScore file must convert to MusicXML that plays the same (bars and notes exactly, grace notes by pitch)
- every corpus file exported transposed by +3 and −5 keeps every note moved by exactly that and the key moved with it
- the export check runs at +1, −1, +3 and −5 and requires every key within seven and every note spelled the same relative to its key (red on the old transposer for Reunion, Goldberg and Gran Vals)
- every real MuseScore file redrawn by hand as a grand staff keeps every note (Goldberg differs by 3, its cross-staff ties becoming real ties on one staff), has two staves and never crosses the hands (red on the first grand staff: Gran Vals +2, Reunion +4, Goldberg's whole timing shifted)
- the hand split never crosses on any corpus file, keeps every hand within an octave except a few known moments (Reunion 12, Goldberg 30), and agrees with the written hands of the piano scores at least as well as recorded (Chopin 100%, songs 96%, Schubert 90%, Reunion 86%, Goldberg 82%, Après un rêve 60%)
- a MIDI file there (the Mutopia Nocturne, 697 + 1017 notes, B-flat minor, 6/4, 116 bpm) must read as exactly the notes a plain byte count finds, as one two-staff part, survive the MIDI round trip, and split into hands without crossing

### `apps/web/test/practise-today.test.ts`

- the Practise-today ranking with fixed dates: slow vs stale bits, a bit tried within a day rests, no try on record, best above 100%, tie order, two bits per piece and five in all, pinned pieces by days since practised, never beside their own bit, done today hides until tomorrow, empty library, the reason text, the link to a bit
- a hand's own best reads like the play-along chip (red first)
- warm-up first (ADR 0045, red first): a piece tagged warm-up leads a ranked item that scores far higher; one that is neither pinned nor has a bit is still listed, as a whole-piece item opening the piece; `warmup` and any case count and `warm-ups` does not; warm-ups do not count against the limit of five; they are ordered by their own title; done today hides one and tomorrow brings it back; a pinned warm-up is listed once; its own slow bit still ranks after it; its line reads `🎼 Scales: not practised yet`; with nothing tagged the ranking is as it was

### `packages/shared/test/warm-up.test.ts`

- `isWarmUp` takes `warm-up` and `warmup` in any case with stray spaces, takes `暖身`, finds the tag among others, and refuses `warm-ups`, `warm up`, `warm`, `cool-down`, `pre-warm-up` and an empty list (red first)
- the practise-today facts default to no tags so an older server's answer parses, and keep a piece's tags (red first)

### `apps/web/test/hard-spots.test.ts`

- the tempo prompt (whole BPM, a fraction rounds, empty clears, words and 19 or 401 refused)
- the `?spot=&file=` link and the bookmark it finds on that file only
- which bookmarks are hard spots

### `apps/web/test/ladder.test.ts`

- the tempo ladder's pure part (12 Dec 2026, ADR 0044, red first: the module did not exist): the start is ten under the best, 70% of the target when there is none, never under 20 bpm and never over the target; the settings are the person's own with the trainer on and the target as its ceiling, the step and bars taken from the trainer even while it is off and held to its limits, the person's settings untouched; the rungs through `bpmForBar` (a step every N bars, ending exactly on the target, holding from the first bar when there is nothing to climb); the owner key per piece and spot

### `apps/web/test/spot-ladder.test.tsx`

- the Ladder control on a hard spot with the metronome mocked (12 Dec 2026, ADR 0044, red first: there was no button): offered on a hard spot only, asks the metronome for the start tempo, target and trainer step and bars, shows the tempo reached and a holding line at the target, stops with the same button, is not shown on a spot that is not the one climbing, offers to record only a tempo faster than the best and never by itself, records through the best route with ⏳ then ✅ and marks the spot tried, keeps the offer after a failed save, and says where a slower stop ended
- the spot's own start that cannot get the sound going (12 Dec 2026, red first): one red alert line after that spot asked for the sound, none on a spot that did not ask, and none once the provider clears the error

### `apps/web/test/metronome-provider-ladder.test.tsx`

- the real provider on the fake audio clock (12 Dec 2026, ADR 0044, red first: no `startLadder`): a ladder runs at its own start tempo with the saved settings, the browser's copy and the pushes untouched; it keeps its own settings when the saved ones are retuned; stopping remembers the tempo reached (mid-climb, at the target, before any tick); dismiss; a plain start afterwards clears it; a second ladder replaces the first

### `apps/web/test/metronome-start-error.test.tsx`

- a sound that cannot start says so (12 Dec 2026, ADR 0044, red first: the provider had no `startError` and the failure was only a `console.error`), with the real provider and the engine's `start` rejecting: no error before a start; the engine's reason is kept (an Error's message, or the text of anything else) and the metronome stays stopped; the next attempt clears it, and so does a start that works; a ladder that cannot start sets it and leaves no ladder behind
- the metronome panel and its compact form (the piece page's dock) show one red alert line, `❌ Could not start the sound: <why>`, until the next attempt; two panels at once show it twice, from the one error the provider holds
- the Ladder control's own line is in `spot-ladder.test.tsx` below

### `packages/shared/test/hard-spots.test.ts`

- bookmarks written before hard spots still parse and gain no fields
- tempo bounds
- a plain patch strips tempo fields
- the owner's best in the plain field and another person's in the map, each person reading only their own
- a whole-list save keeps every stored tempo by bookmark id
- practise-today facts default to no spots

### `apps/server/test/data-repo.test.ts` (hard spots)

- target set, described, not an edit, cleared to a plain bookmark keeping the best
- raise-only best, refused with no target
- out-of-range and unknown bookmark refused
- two people's bests apart
- a whole-list save keeps tempos
- an old `piece.json` reads and writes only its own fields
- spots in the practise-today facts
- removing the PDF drops them

### `apps/server/test/http.test.ts` (hard spots)

- `PUT …/bookmarks/:id/target` and `/best` per person, 422 for a best with no target and 404 for an unknown bookmark, a whole-list PATCH by the second person keeps the owner's numbers, `/api/today` carries each person's own spot best

### `apps/web/test/practise-today.test.ts` (spots)

- a spot ranks by best over target with the hard-bit rules (rest, 90% line, stale comeback, two per piece, never beside its piece), reads `best 60 of 100 BPM` or `no best tempo yet`, keeps a key apart from a bit's, and links to `?spot=&file=`

### `packages/shared/test/cold.test.ts`

- cold first try: the schema (day shape, speed range, hand default, clean optional)
- a hard bit written before it existed still parses with no cold try
- `coldDue` is true with none on record or a later day and false on the same or an earlier day, across month and year ends
- the owner's or sole user's lives in `cold`, a second person's in `coldBy`, each is handed only their own and never the map
- a list save cannot write one and keeps the stored ones

### `apps/web/test/cold-try.test.ts`

- which pass is the cold try (the first of the local day, 23:59 vs 00:01, month and year ends, never a second pass the same day or one from an earlier day, skipped for any-key and varied-rhythm passes with the reason, the day left open after a skip)
- whether it was clean per mode (unknown with no judged mode, Rhythm by the accuracy setting, Wait for me by no wrong key or reveal, Self-check by no mark)
- the built try
- the chip text with ✅ or ❌ and the hand, and the tooltip's day and age

### `apps/server/test/data-repo.test.ts` (cold try)

- the first cold try of a day kept and described, replaced only on a later day, a same-day or earlier one never written
- a missing bit, a bad day or a speed out of range refused
- two people's tries apart
- a list save keeps stored tries and ignores sent ones
- Practise today's facts unchanged by one
- an old file reads with none

### `apps/web/test/client.test.ts` (cold try)

- the cold route and body over HTTP: day, moment, speed, hand and clean

### `apps/web/test/static-backend.test.ts` (cold)

- the same first-of-the-day rule through the browser-only backend

### `packages/shared/test/best-mark.test.ts`

- the shape of a best line (12 Dec 2026, ADR 0048, red first: no `BestMark`): a tempo for a hard spot or a speed and hand for a hard bit, never both and never neither; a tempo from 20 to 400 whole bpm; a speed in range; a hand from the three; `who` a person key; `kind` is always `best`; a best is never a session and a session is never a best

### `apps/server/test/best-history.test.ts`

- the log line for each new best (12 Dec 2026, ADR 0048, red first: no `listBests`): a line for each raise of a hard spot (60 then 80) and of a hard bit (speed and hand, the hand always recorded), none for a best that is not faster, is refused or names nothing, in the month's one log file and with no commit message of its own
- a best line is not practised time: `listSessions`, the session totals, Practise today's last practised and best tempo are unchanged by it, a piece with only best lines has no session, a best line is not reported as a corrupt line while a line that is neither still is
- per person: the owner reads their own and the old unmarked lines, another person's carry `who` and the owner never sees them; the list can be filtered by piece

### `apps/server/test/best-history-http.test.ts`

- `GET /api/bests?pieceId=` over HTTP with two people: each sees only their own, sessions stay empty, an empty list for a piece with no bests, 400 for a piece id that is not one

### `apps/web/test/tempo-history.test.ts`

- the history derivation (12 Dec 2026, ADR 0048, red first: no `spotHistory` or `bitHistory`): the best of each local day, oldest first, however the lines came; a day with no best has no point; other spots, other pieces' keys and the other kind of line are ignored; a bit is in percent of speed (no floating-point tail), both hands together, and only what it plots is counted. Other people are separated on the server, not here

### `apps/web/test/tempo-history-view.test.tsx`

- the 📈 History popover with the API mocked: a closed button that asks for nothing; ⏳, then one point for each day with the day's best, the summary and the spot's target line; an empty message; a red failure with Retry; a bit in percent with no target; the popover is in the body, not the row, and closes with the button, Escape, Close or a press outside (and not on a press inside), asking again on each opening
- `BpmChart`'s `unit` and `empty` props, and that the practice log's own chart keeps its wording

### `packages/shared/test/page-bars.test.ts`

- the bars on a page (12 Dec 2026, ADR 0049, red first: no `PageBarsPut`, `Piece.pageBars` or `turnByBars`): 1 to 64 whole bars or null, nothing else and no other field; a piece with none has no `pageBars` at all; a page that is not a number, zero, or a count that is not allowed is refused
- turn by bars in the resume state: off by default, the newest choice per piece wins from either device and is symmetric, only changed pieces are sent, and a piece's entry is forgotten with the piece

### `apps/server/test/page-bars.test.ts`

- one page's bars saved on their own (12 Dec 2026, ADR 0049, red first: no `putPageBars`): set, change and clear a page, the other pages and scores untouched, an empty score and the empty field dropped, the same bars or clearing a page with none writes and commits nothing, the piece's changed time left alone, shared by both people, a score the piece does not have and a bad count or page refused with nothing written, no piece, removing a score takes its page bars (and the field when it was the only one), and bookmarks and other edits leave it alone

### `apps/server/test/page-bars-http.test.ts`

- `PUT /api/pieces/:id/page-bars/:file/:page` over HTTP: sets and clears for either person and answers the piece; 422 for a score the piece does not have; 400 for a count of 0, text, an extra field, a page that is text, zero or a fraction; 404 for no piece

### `apps/web/test/turn-by-bars.test.ts`

- the bar maths and the run of turn by bars (12 Dec 2026, ADR 0049, red first: no `turn-by-bars.ts`): beats numbered from the start; each page's turn on the last beat of its last bar and chained from the page on screen; the last page and a page with no bars set end the chain; turns due by a beat; bars left including the one being played
- `TurnByBarsRun` fed ticks: idle while off or stopped, one turn on the last beat and not a beat before, once however often the tick is seen, from the page on screen (read once), through consecutive pages, a skipped tick still turns (once for each page skipped), the countdown falling to 1 then the next page's, a page with no bars set, nothing on the last page or before the score has pages, forgotten on stop or off, counting from the bar line of the bar it was switched on in or a late first tick, bars set while it runs, three beats to a bar, and listeners told only on a change with the same snapshot object between

### `apps/web/test/turn-by-bars-view.test.tsx`

- the bars field on a page (a number field of 1 to 64, saves on leaving or Enter and not while typing, ⏳ then ✅, an empty field clears and an empty field that had none saves nothing, an unchanged number saves nothing, 0, 65, 2.5, -3 and 1e2 say `⚠️ 1 to 64`, save nothing and put the saved bars back, a failure is red and puts them back, a press on it does not reach the page)
- the choice kept in the resume state per piece; the dock's `📖 Turn by bars` button (aria-pressed, one click to switch either way) and its countdown line (`Turn in 2 bars`, `1 bar`, `Set the bars on page 2 to turn it`, gone when the metronome stops, singular and plural)
- `useTurnByBars` with the metronome mocked: turns forward on the last beat, from the page on screen, nothing while off or stopped, the metronome's own beats to a bar, and forgets its count when the page is left. The turn itself is `ScoreViewerHandle.turn(1)`, which has its own tests in `turn.test.ts`; that the page really moves is in the e2e

### `apps/web/test/library-sort.test.ts`

- every library sort, reverse with missing values last, pins on top, Continue row, Pick-for-me weights, "ago" text, remembered sort, last opened

### `apps/web/test/use-draft.test.tsx`

- edits save after a pause and are flushed with keepalive when the field goes away

### Saves from an out-of-date tab (24 Dec 2026, ADR 0057), written red first

- `packages/shared/test/versions.test.ts`: equal content has one version whatever its key order, different content differs,
  and a save is stale only when the stored value is neither one it started from nor what it saves; a save with no version
  is never stale; junk, empty and overlong version lists are refused, and setlists never store one
- `apps/server/test/changed-elsewhere-http.test.ts`: stale notes and stale setlists get 409 with what is stored, which is
  kept; a save from the stored version passes; quick saves, a retry whose first try landed, undo and redo pass; one stale
  field refuses the whole patch and only that field is named; of two stale saves at the same moment one is taken; a save with no
  version is taken
- `apps/web/test/drive-stale-writes.test.ts`: the same refusals between two devices on Google Drive, decided on a fresh read
  and not on the cached copy. `static-backend.test.ts`: the browser store refuses the same way, and the pill does not call it a
  failed save. `browser-gate.test.ts`: a second tab waits until the first has checked and written
- `apps/web/test/own-versions.test.ts`: which versions a tab names as its own, with answers out of order; a version that was
  settled on is not taken for stored when a save of the tab had landed before, or when the page opened with something else
- `apps/web/test/draft-fields.test.tsx`: each field keeps what was typed, shows the other version and sends nothing until a
  choice; Keep mine, Use the other one and Keep both; typing on, leaving the piece and coming back; a refusal that comes after the
  piece was left; no warning when its own later save is the one stored. For each field, a refusal that arrives after the piece was
  reopened puts the typed text in the new box, and keeps both when something newer was typed there; Keep both keeps all three
- `apps/web/test/piece-missing.test.tsx`: a 404 keeps the unsaved text, shows it and lets it be thrown away; the box has it once
  the piece opens; text typed in browser storage leads back there when Drive is open
- `apps/web/test/sync-pill.test.tsx`: Reconnect Drive (or Connecting) comes before `Changed elsewhere` while Drive is signed out,
  also in distraction-free mode, and the buttons that save a choice are off and say why. `static-drive-connect.test.ts`: staying on
  the page instead of signing in does not leave it on Connecting. Work that the browser's own store refused can be settled while
  Drive is signed out, and not while it is connecting or expired; a held change that cannot be saved is named
- `apps/web/test/changed-elsewhere.test.ts`: the unsaved text survives a reload of the tab, and closing asks first only while
  something is not settled; newer text in the box and the refused text are both kept and can be swapped; a damaged entry does not
  drop the others
- `apps/web/test/setlist-edits.test.ts`: another tab's new setlist is kept; a rename, delete or move of a setlist changed
  elsewhere is held back and can be done again; quick changes in one tab raise no alarm; the held list survives a reload,
  and a change stays on it until its save is answered; adding a setlist again does not double it; a refused change does not
  block the next one, and a lost connection stops the run and keeps the rest
- `apps/web/test/use-setlist-edits.test.ts`: a change made while Do it again is saving is not held; after a failure the page shows
  what the store last confirmed, also when loading again fails

### `apps/web/test/place-hard-bits.test.ts` (ADR 0057)

- a hard bit stays where its bar numbers match, moves to the bars it names when only one written passage fits (the nearest
  pass), and is lost when a bar is gone, when two written bars share the number (section breaks, a pickup) or when the bars
  lack its beats; the saved bit is not changed, and each mismatch is logged. `play-along-practice.test.tsx` shows the
  loop on the page (red first: it looped bar 2 for a bit named bar 3)

### `apps/web/test/recording-audio.test.ts`

- a recording as a WAV: header for its length and rate, signed 16-bit samples clipped at full scale, an empty file still valid
- stereo averaged to mono
- the longest take that still fits the 50 MB track limit
- the date-and-time file name is accepted by the track name rules
- which recorder format is asked for

### `apps/web/test/microphone.test.ts`

- the one microphone request: raw constraints, stream handed over then ready, closed once however often, a microphone that opens after close is released and not reported, a refusal says why, no microphone support does not throw, a caller that cannot use the stream releases it

### `apps/web/test/use-recorder.test.tsx`

- Record myself as a state machine with fake recorder, WAV and upload: each phase, one at a time, refused or unsupported or broken says why, nothing heard keeps nothing, the size limit stops it with a notice, a stop before the microphone opened, a new take frees the old URL, discard, Keep uploads once through the track upload as a WAV with the dated name, a failed save can be retried, leaving cancels and frees
- the count-in before a take (12 Dec 2026, ADR 0042, red first): start plays one bar through the count-in source and shows `counting` with the beat, opens the microphone only when the bar is over, Stop during it silences the clicks and records nothing (also when the clicks were still being scheduled), a second start while counting is ignored, a new count-in can follow a cancelled one, leaving the piece silences it, a count-in that cannot play says why and records nothing, and a count-in is not an unkept take

### `apps/web/test/count-in.test.ts`

- the shared count-in maths (12 Dec 2026, ADR 0042, red first: the module did not exist): beats of a bar rounded with a two-beat floor, a chosen number of beats, a beat's length at any speed and never dividing by a speed near zero, the first click on the start as the accent and the rest a beat apart, the metronome's count-in (4 at 120 bpm, a waltz, a one-beat bar counting two), and Play-along's `countInFor` giving the same answer for the same bar
- `MetronomeEngine.countIn` on the fake audio clock: the accent then beat clicks a beat apart on the app-wide context, the metronome left stopped, and a cancel that silences every click

### `apps/web/test/recording-controls.test.tsx`

- while counting in the Record button is enabled, reads the beat it is on, carries the cancel tooltip and cancels instead of starting (red first: it was disabled); idle starts a take and the starting phase is not clickable

### `apps/web/test/use-tuner.test.ts`

- one microphone request per double click
- a mic that opens after stop is released

### `apps/server/test/repo-gate.test.ts`

- writers share the gate, a rebase holds it alone, errors release it

### `apps/web/test/resume.test.ts`

- the browser's cached place is dropped when a different person's reply arrives, and pushes say whose cache they are (red first)
- resume store round trip, corrupt data, only safe resume targets, zoom per score, page layout with the old per-browser fallback

### `apps/web/test/zoom.test.ts`

- Ctrl/Cmd zoom keys, tenth steps, wheel and pinch scaling, limits

### `apps/web/test/pdf-marks.test.ts`

- real pdf.js on annotated fixtures: each mark kind, page coordinates, fill rule, all-or-nothing skip

### `apps/web/test/strings.test.ts`

- in both languages, every visible string starts with an emoji and no tooltip or unit does; `bpm` is never `BPM`; the same thing has the same
  name on the metronome, in the play-along and in Record myself (ADR 0058)
- the Mandarin has the same keys and the same leading emoji as the English, shows every argument the English shows, has no simplified
  characters and no mainland words from a list, and is identical to the English only for a short list (`🎸 DADGAD`, `bpm`)
- no component types text inline, Chinese included (JSX text, ternaries, `title`/`aria-label`/`placeholder`/`alt`/`label`, label tables), checked with TypeScript's parser
- both halves seen red with a planted string

### `apps/web/test/messages.test.ts`

- reads every error, warning and sync message made in `packages/shared`, `apps/server` and `apps/web` with TypeScript's parser and fails when
  one has no Mandarin, but for ten technical ones listed by name; the same for each kind of save in the pill (25 Dec 2026, ADR 0058)
- the reason inside a message is translated too; files, sites and numbers are kept; unknown text passes through
- log lines, session items and part names kept in English read in Mandarin, and a note the player wrote is left alone
- not covered: errors a browser words itself, beyond the common ones in the table

### `apps/web/test/language-switch.test.tsx`

- the switch says which language is on, turns the page both ways, sets `<html lang>` and is remembered; a second press on the same
  language records nothing
- typed text and a component's state survive and nothing is mounted again
- tables (note values, tunings, key help, hand speeds), key names, days, ratings, big numbers and an old save error follow the switch

### `apps/web/test/language-pull.test.ts`

- the kept language is on before the server is asked; a newer choice from another device applies and an older one does not; a switch made
  while the server is answering wins, for the same person and for another; another person on the same browser gets their own

### `apps/web/test/layout.test.tsx`

- phone, tablet or desktop for real sizes, upright and on their side; a change is followed without mounting anything again; no `matchMedia` means desktop

### `apps/web/test/touch-rules.test.ts`

- who draws; what is kept of a stroke the browser cut off; pinch maths (the grabbed point stays under the fingers); what counts as a tap and
  which way it turns; a long press opens once, also when Android sends `contextmenu`; several fingers on the keys

### `apps/web/test/annotation-touch.test.tsx`

- a finger draws only while drawing is on, a pen always; a second finger or a cancel by the browser leaves nothing; a palm does not stop a pen,
  whichever lands first and also on another page or bar, and is not taken for a pinch

### `apps/web/test/small-screen-rules.test.ts`

- Both becomes Notes on a phone and is never saved over; zoom is kept apart per kind of screen; the music picker shows all files on a phone

### `apps/web/test/play-along-practice.test.tsx` (on a small screen)

- the tools are `inert` when shut; Esc and the back gesture close them; music, half-typed text and the same elements survive every turn

### `apps/web/test/stay-awake.test.ts`

- the screen lock: held while something plays, let go 20 minutes after the last touch, asked for again when the page comes back, quiet
  where the browser has none

### `apps/web/test/app-worker.test.ts`

- what the service worker answers for and what it keeps, with fake caches: a sign-in page with status 200 is never kept, also not half-way
  through an install; offline, slow and broken servers; the build before this one keeps its files; other apps' caches are left alone; switching it off

### `apps/web/test/pwa-notices.test.tsx`

- which way each device installs the app, the button comes and goes with the browser's offer; the new-version notice

### `apps/web/test/shortcuts.test.ts`

- each key maps to one action in the shortcut table
- Space gets through a tick box, radio, button, slider and select
- a text box and text area keep every key, a number box every key but Space (red first)
- a slider keeps its arrows and a select its letters
- Ctrl, Cmd and Alt combinations are left to the browser

### `apps/web/test/falling-zoom.test.ts`

- 🔭 look ahead: more seconds in the same height, the − / + ladder stops at 1 and 20 s, Ctrl+wheel zooms both ways within the limits
- at 20 s note names stay 12 px and still name each pitch of a chord, two labels never overlap in one key, and every note is labelled when there is room
- piano fingering is drawn as a red 14 px number zoomed in or out, guitar fingering is not, and a note name still sits beside it
- a click finds the note under the pointer and nothing in empty space
- your finger is drawn in place of the file's and the picked note is outlined
- a suggested finger is grey and a red one wins on the same note
- turning note names on hides no finger (names give way) and the picked note's finger always shows, however crowded (both red first)
- the keys start right of the bar edge, the edge finds the bar under the pointer (and nothing on the notes or keys), and each bar on screen reports its height
- a dotted line joins a left- and a right-hand note struck together, once per moment, and none for a hand just after the other, a chord in one hand or a hidden hand
- chord names are a fixed 16 px at every look-ahead, drawn where the chord starts, never one on top of another, and gone once they reach the keys
- the notes handed to the fretboard are the ones whose keys are lit, and none for a note concealed by From memory

### `apps/web/test/fretboard.test.ts`

- where a note goes when the file does not say: open strings open, the usual C, E and F shapes with one note per string, near the hand rather than back at the nut, off the string of a ringing bass, two parts on the same note in one place
- what one hand can hold: four frets of reach, four fingers, a barre with no open string under it
- notes that do not fit are named, never lost: too low, above fret 24, a seventh note, a ten-note chord, two notes that need the same string, a ringing note cut short (but not for a 40 ms overlap)
- a long note stays on its place when the same place is struck again (found in review: it vanished, unnamed), is named when a later note on that string cuts it, and keeps the file's red ring while a guess is struck there
- string, fret and tuning read from MuseScore 2.06, 3.02 and 4.50 and MusicXML; the file's place wins over the guess, and is not used when it would sound another note; the first part on show that names a tuning decides
- the sounding pitch: guitar music written an octave up, the same shapes behind a capo, new places at −1, and every place of a piano piece at −3, 0 and +5 gives the right pitch on its own string within reach
- the drawing: thinnest string on top, a red ring for the file and a grey one for a guess, the notes that do not fit in words
- the neck gets the last frame at once and then each new one

### `apps/web/test/file-check.test.ts`

- what kind a fingering mark is (style first, then text: 1–5 piano, 0 open string, p i m a, string numbers, a plain number on a guitar part)
- piano fingering is kept on its note from MuseScore 2.06, 3.02 and 4.50 and MusicXML fingering, pluck and string marks
- the MuseScore → MusicXML conversion writes it
- the File check calls a one-part two-staff piano file with piano fingering ✅ piano, the Gran Vals shape (names piano, single staves) ⚠️ unclear, a guitar part, a tab staff or guitar fingering 🎸 guitar, and falls back to part names (a Flute is not a lute, red first)

### `apps/web/test/suggest-fingering.test.ts`

- the C major scale is fingered as taught (right hand up 1 2 3 1 2 3 4 5 and down 5 4 3 2 1 3 2 1, left hand up 5 4 3 2 1 3 2 1)
- a five-finger position keeps one finger per key
- triads are 1-3-5 (right) and 5-3-1 (left)
- no chord repeats a finger and right-hand chord fingers rise with pitch
- the thumb avoids a black key where a white one will do
- a chord too wide still gets fingers 1-5
- 4000 notes take under half a second

### `apps/web/test/stave-fingers.test.ts`

- your finger is written on the note you fingered and nowhere else, for a MuseScore source, a MusicXML source and the by-hand grand staff (keyed by where the file wrote the note, drawn in the hand it is redrawn in)
- it replaces the file's own finger on that note and keeps its other technical marks
- nothing fingered leaves the file untouched
- the finger stays on the same note after a transposition
- the mark goes ahead of a lyric on the note (red first: the module did not exist)

### `apps/web/test/stave-notes.test.ts`

- a note drawn on the stave is matched to its written note by bar, place in the bar and pitch, chords included, at any transposition
- a grace note and an unmatched note are left out
- two drawn unisons get their own written notes
- a pickup bar does not shift later notes (red first)

### `apps/web/test/learn-key.test.ts`

- the shift to C major (or A minor for a minor key) is the nearest one for every key from 7 flats to 7 sharps, never more than six semitones (G major +5, E♭ major −3, B♭ minor −1), and C major and A minor stay put
- moving a piece to C major changes one file by name and never sends the other files (red first: it read the piece and sent the whole music list)

### `apps/web/test/note-overlay-saves.test.ts`

- the last confirmed fingering is what shows when a save fails
- replies applied by request order so a late older reply never drops a newer finger
- the screen untouched while a newer save is still out (red first)
- the same tracker, `NoteOverlaySaves`, keeps hand moves: the last confirmed hands after a failed save and request order (12 Dec 2026, ADR 0050)

### `packages/shared/test/note-overlay.test.ts`

- `applyNoteEdits` (12 Dec 2026, ADR 0050, red first: no `note-overlay.ts`): several notes set in one call, `null` clears one and drops a file left empty, an edit that changes nothing counts 0, and the input document is not mutated
- the schemas: `Fingering` and `FileFingering` keep their shape, `HandMoves` and `FileHandMoves` take `right` or `left` per note key, `HandMoveChange` takes 1 to `MAX_NOTE_EDITS` notes with a hand or null and a label

### `apps/server/test/data-repo.test.ts` (hand moves)

- hand moves are empty by default, kept per written note per music file with a commit naming the note ("Left hand for B♭4 in bar 5 of 'Nocturne' (a.mscz)"), a chord is one request and one commit ("Hands for ..."), clearing is "Auto hand for ..." and drops the file, a write that changes nothing commits nothing (12 Dec 2026, ADR 0050, red first: no `putHands`)
- refuses an unknown music file, a made-up key, a bad hand and an empty list; fingering and hands are independent; removing a music file drops only that file's moves; no `hands.json` appears for a piece that never had one

### `apps/server/test/http.test.ts` (hand moves)

- `GET /api/pieces/:id/hands` and `PUT /api/pieces/:id/hands/:file` for a chord, 400 for a bad hand, 422 for an unknown file, and what one person saves is what the other reads

### `apps/web/test/hand-moves.test.ts`

- `assignHands` with pins (12 Dec 2026, ADR 0050, red first: no pins argument): no pins, or an empty map, gives exactly the old split; a pin that crosses the hands is kept; a chord's neighbours are split again around a pinned note; a pin touches only its own moment; a pin on a thinned note is ignored and the note stays out of both hands
- As written: a pinned note on a piano score moves to the other hand's lane; on a guitar score the lane stays and `sideOfNote` changes
- the grand staff redraws a pinned note in the other hand's staff
- `pickedHands` (the picked note's side, the other side, whether it is overridden, its chord, nothing for a thinned or unknown note), `handEdits` for a note and a chord, other and auto, and `pinsFor`

### `apps/web/test/hand-move-bar.test.tsx`

- the bar names the hand; `🔁 Other hand` always, `🔁 Chord to other hand` only where the chord has more than one note, `↩️ Auto hand` only on an overridden note, `↩️ Auto chord` only where a chord note is overridden; each button reports its action and scope; all disabled until the saved hands have loaded; the ⏳ and ✅ and ❌ status line

## End to end (Playwright)

Each heading is a spec; each bullet is a flow it covers. A few unit suites also sit here, filed where they were first listed.

The flows share one data repo, and Practise today shows five items at most, so pieces left by earlier flows can fill it. A
flow that looks at Practise today calls `onlyTheseInToday` (`e2e/support/helpers.ts`) with its own pieces first: the server's
real answer, cut down to those pieces. Marking the leftovers "Done for today" instead stops working at midnight.
A check that an item is _not_ listed opens the library through `untilTodayIsRanked`, because the list is empty until its
answer arrives.

### `warm-up.spec.ts`

- a piece tagged `Warm-Up` with no pin and no bit leads Practise today above a pinned piece that sorts before it by title, carries the `🔥 Warm-up` marker the pinned piece lacks, and is the first item of a timed session; the session is ended and the two pieces removed (ADR 0045, red first: the tagged piece was not listed at all)

### `next-time.spec.ts`

- a pinned piece's session runs to Time's up on a faked clock; no note field shows while it runs, one does at Time's up; the line typed there is kept on Next, filled in on the summary, shown under the item in Practise today, held by the server, and listed on the piece page; a second session that finishes the item with no new line clears it from all three (ADR 0047, red first: no field, no note, no key in the resume state)
- a line written on the summary shows `✅ Saved for next time: …` and reaches the server; saving the field empty shows `✅ Note cleared: …`, the server holds the empty tombstone and Practise today shows nothing under the item

### `library.spec.ts`

- Practise today suggests a slow hard bit with its reason, the link opens Play-along with that loop set, Done for today hides it across a reload, and playing the loop stamps the try so it rests
- create piece with PDF → in the remote
- search and tag filters
- setlist saved
- sorts remembered after reload
- a drawing makes a piece Recently edited
- a pin stays on top, reaches the remote and survives reload
- Continue row and Recently opened follow what you open
- practice badges, Needs practice and a weighted Pick for me
- search pauses the sort

### `folders.spec.ts` (ADR 0061)

- folder cards, a folder inside a folder, back, a reload inside a folder, and the way back to the top
- a search finds a piece in any folder, by its folder's name and by its description, and the card names the folder
- a piece is put in a folder, moved, described and taken out on its own page; the score does not move
- on a phone the folders open with a tap and nothing is wider than the screen

### `versions.spec.ts` (ADR 0061)

- a piece committed straight to the stand-in for GitHub is picked up without a save (`commitOnGitHub` in `e2e/support/helpers.ts`); its cards show level, description and checks, an open check without a press; every version can be heard without a recording, one at a time, and Listen and the play-along stop each other
- Play-along says it plays like a person and from what, and remembers 🤖 Plain (ADR 0062)
- the question which one to play says each key in words; one press moves every version to the learning key in one save
- a version's description and level are changed; its checks and recording stay
- on a phone the library card counts in words and opens the question; a version is heard, opened and left again for the choice, which offers to carry on
- on a phone the cards fit the tools sheet and work by finger

### `exact-sound.spec.ts` (ADR 0062)

- an invented performance file rendered through the app's own graph in the browser against a recording of it: on each channel a correlation of at least 0.99 and a
  loudness within 0.5 dB, after a constant offset of at most 5 ms; the numbers are in the log, with the time it took to make the sound
- the ceiling in the browser itself: quiet sound comes out as it went in, loud sound stays under full strength. The page's code is `apps/web/test/support/exact-sound-page.ts`
- a chord far too loud, through each of the two ways the piano is wired (a performance file, and straight from the score): it reaches the ceiling and never passes 1

### `hard-spots.spec.ts`

- a plain bookmark is not in Practise today
- giving it a target tempo (an invalid tempo is refused with a message and nothing saved) puts it there as `📌 ‘Bars 17-32’ in …: no best tempo yet, aiming for 100 BPM`
- the link opens the PDF at the bookmark's page and clears the address
- `📈 I managed…` raises the chip and the remote's `bestBpm`, adds no practice-log session and rests the spot for a day, a slower tempo keeps the best, and clearing the target makes it a plain bookmark
- the tempo ladder (12 Dec 2026, ADR 0044, red first: no ladder button): with the metronome seeded to one beat a bar, a spot with best 80 and target 100 starts the ladder at 70, the shown tempo rises to at least 80, stopping offers `🏆 Record N bpm as best` for the tempo reached with the chip unchanged and no status until the tap, the tap raises the chip and the remote's `bestBpm`, and the saved metronome settings (bpm, trainer off) never change; a spot with best 95 stopped at 85 says it is not faster and offers nothing. Each restores the metronome settings it seeded. Not covered: that the clicks themselves follow the rising tempo (the shown tempo is the scheduler's, not measured from the audio)
- a second person has their own best and never sees the first person's

### `turn-by-bars.spec.ts`

- turn by bars (12 Dec 2026, ADR 0049, red first: no button, field or route): the bars of pages 1 and 2 set in the page's corner box (Enter and leaving the box, `⚠️ 1 to 64` for 0, an empty box clears page 1), saved one page at a time in `piece.json` and read back, the pages not resized, and the choice and the bars still there after a reload
- with the metronome seeded to 240 bpm and two beats a bar (restored afterwards) and 4 bars on pages 1 and 2, starting it shows `📖 Turn in N bars` in the dock, the page turns to page 2 and then page 3 (by the scroller reaching each page's top, not a fixed height), the countdown goes at the last page and the page stays there
- counting from the page on screen: with page 2 on screen, 64 bars on page 1 and 1 bar on page 2, the count starts at `Turn in 1 bar` and the page turns within seconds
- with the button off, or on a page with no bars set (`Set the bars on page 1 to turn it`), the metronome runs for 2.5 s and the page never moves. Not covered: that the turn lands on the exact beat (the unit tests cover the beat maths; the e2e checks the page changed, since a real audio clock cannot be sampled to the beat)

### `tempo-history.spec.ts`

- tempo history (12 Dec 2026, ADR 0048, red first: no History button, no `/api/bests`): a hard spot raised twice through the existing route (60 then 80) shows `📈 2 new bests on 1 day` and one point at 80 under the target line in `📈 History`, the server holds two lines for it and no session, and the pages, the jump bar and the score frame keep their heights while the popover opens and after Escape closes it. Because the chart is the best per day, two raises on one day are one point; two points need two days, which the e2e cannot seed without writing into the server's data dir, so that is in the unit tests
- a best recorded with `📈 I managed…` joins the history and a slower one does not
- a spot with no new best says so, and a second person sees and writes only their own history
- a hard bit's History is in its chip row, in percent of speed, with the row's height unchanged

### `cold-try.spec.ts`

- a plain whole pass replaces a stored old cold try with today's inside the hard-bit chip, the rows above the score and the canvas keep their heights, a second pass the same day (at another speed) changes nothing
- a varied-rhythm pass records none and the next written-rhythm pass does
- Self-check records ✅ for a clean first pass, a later marked pass the same day does not change it, and ❌ for a first pass marked wrong
- the cold route keeps one try per day per person (same-day and earlier refused, bad body 400, unknown bit 404) and a second person has their own and sees none of the first's

### `annotate.spec.ts`

- pen, stamp, text → remote → survive reload
- undo/redo/eraser reach the remote
- bookmark saved and jumps
- a 40-page score only draws pages near the screen and frees them when far away
- drawings survive two failed saves
- two tabs stamping one score keep each other's stamps on the server and an undo in one removes only its own (red first: the second tab's save wiped the first's)
- 🔄 Turn on page 1 turns it a quarter turn (landscape on screen), an earlier stroke near the top left moves to the top right with it, a stroke drawn on the turned page lands under the pointer, the turn reaches the remote with its own commit message and survives a reload, and a second click turns it to 180°

### `devices.spec.ts`

- metronome settings reach `settings.json` in the remote and appear in a second browser
- zoom per score, page layout and library sort appear in a second browser
- a new score opens at 100%

### `play-along.spec.ts`

- a MuseScore 4 file plays as falling notes, transposes (saved to the remote with its commit message; the capo hint shows only once 🙋 I play on is 🎸 Guitar, and stays after a reload), loops by dragging across the bar strip, and after a reload keeps the key, loop, speed and hidden/muted parts
- speed up each loop goes 50% → 52.5% → 55.1% (each pass 5% faster than the last)
- speed reaches 5%, moves half a percent by − / + and `[` / `]`, takes a typed 50, and a 5% speed-up stops at its 55% target, the speed box showing 52.5% while it still has the cursor from a 50 typed during play (red before 18 Dec 2026: it stayed on 50), the hint `→ 52.5%` gives way to `✅ At your target: 55%` (`playalong-ramp-done`, with its hover text) and both are remembered after a reload
- the ➕ points toggle beside the step (✖️ % of current is the default) adds fixed points instead, 50% → 51% → 52% with the hint `→ 51%` and then `✅ At your target: 52%`, and the choice is remembered after a reload
- a speed-up step under half a percent is taken as typed: 0.25 at 46.5% in ➕ points mode reads the hint `→ 46.75%`, the box keeps showing 0.25, and still does after a reload (red first: the preferences' minimum, the shared % box's step and a rounding call each forced 0.5)
- a speed-up step typed while a 1% ➕ points speed-up is playing counts with no Enter and the box still focused: the hint
  reads the current speed + 0.5 and the speed reaches a half percent (red before 17 Dec 2026: the box showed 0.5 and
  the hint `→ 55%`, still stepping by 1%)
- PDF and notes side by side, one at a time, Space and K
- a non-music file explains itself
- the notation draws above the notes, lights up what is playing, jumps on a bar click, redraws the key signature when transposed, and its toggle survives a reload
- a count-in holds the music back one bar and the count-in and click toggles are remembered
- by hand, a guitar-style score opens on ✨ Auto with a note saying it chose Split for piano because there are no piano staves, each choice has hover text, ❓ opens and closes the explanation, with ✂️ Thin octaves on (the default, with its hover text) lights C3 left and G4 right with the doubled G3 left out, unticked lights G3 left (teal) and G4 right (purple) where by part both are one colour and the switch is gone, the notation shows a bass clef by hand and none by part, hiding the left hand leaves only G4, and the choice and the unticked switch survive a reload
- 🔔 Ringing tails keeps C3/G4 lit at 0.3 s without it and none with it, and is remembered
- `,` and `.` while paused move the 📍 Bar readout (red first)
- 🎶 Per beat appears with Click on ✨ Auto: no between-beat click at full speed, about one per beat at 50%
- ♫ gives the soft between-beat click at full speed and is remembered
- pausing while the piano is still loading stops it from starting (red first)
- a saved hard bit's best speed climbs with the loop speed-up, reaches the remote and loops again from its chip after reload
- a minute of play-along (fake clock) is logged when leaving the piece and appears on the log page without a reload
- transposed +2, the 💾 MusicXML and 💾 MIDI downloads are named `Fixture Waltz (+2)`, the XML carries the new key and the MIDI starts `MThd`
- when the hard bits fail to load the panel says so, offers no save, and Try again brings the saved ones back (red first)
- New piece from a .mscz fills title and composer, opens in Play-along and reaches the remote, and a typed title is kept
- the notation zooms by buttons and Ctrl+wheel and keeps it after a reload
- drawing on the notation saves per bar (commit says bar 2), stays on its bar after transposing, survives a reload, and Ctrl+Z in Draw mode undoes the notation mark but not the PDF one (red without the surface claim)
- with bar 1 looped, playback stays in bar 1; 🔁 Loop off plays past it with the bars still marked, the switch survives a reload, and setting the loop switches it back on
- clicking inside a notation text box keeps its text (red first), a stamp on bar 1's first note stays on it when the key signature widens (red first, 31 px before), and with no loop the 🔁 Loop box is unticked (red first)
- 🥁 Drums: the tick box plays the beat without Click, the count-in is three side sticks (square oscillators) before the music, a bar plays kicks and no clicks, and the choice survives a reload with Per beat showing
- 💃 Waltz names the groove beside 🥁 Drums.
- the count-in can be a number of beats, holds the falling notes at the loop start for its clicks each time a loop goes round, and is remembered
- with speed up each loop on too, the second and third passes still wait at the loop start for their count-ins and the speed box reads the coming pass's 57.9% (red on the transport before 804367c, which dropped every other count-in) (both count-in tests measure in audio time: the canvas carries `data-clock` beside `data-position`, and the count-in log gives when it starts; on CI the audio clock ran ahead of the wall clock and wall-clock waits failed both)
- grow the loop: with a three-bar loop set and no judged mode, ticking 🌱 Grow the loop shows the two choices and the readout at one bar, playing widens it to two and then the whole loop (`data-bars` 1, 2, 3 and `data-whole`, and the readout text `🌱 1 of 3 bars` then `🌱 2 of 3 bars`; the waltz's third bar is a repeat of bar 1, so the bar numbers alone do not tell the steps apart), the strip shows the span in the full loop colour over the goal in the pale one (pictures `grow-strip-first-bar`, `grow-ticked-page` and `grow-strip-whole` in `evidence/`), the controls disappear when unticked, and the saved preference is waited for at the end
- 🔀 Shuffle: with two one-bar hard bits saved (the button is absent with none and greyed with its tip at one), shuffling at 1 pass each and speed up each loop ticked at 50% greys the ramp, shows `data-bit` and `data-pass` and the loop text for the first bit, keeps the line on the play bar in Fewer controls with a ⏹️ Stop shuffle button there (absent before shuffling and in the full view; pressing it in Fewer controls ends the shuffle and leaves the loop on the bit that was playing), moves to the other bit and back at the wrap while the speed stays 50%, stays on when paused, and turns off when a hard bit is chosen or the loop is cleared
- ticking 🌱 Grow the loop turns shuffle off and shuffling turns grow off, and a reload starts with shuffle off
- each test waits for the server to hold the speed, ramp, passes, compact and grow it changed
- 🤫 Gap: with Click off there is nothing extra in the loop row, ticking Click shows the Gap box and ticking that shows the two numbers, one bar on and one off leaves a gap of four beats after the first bar's clicks (read from the click voices' audio start times), the first silent bar is logged as bar 2, and with a two-bar loop that starts at the second bar and Play started in the loop's second bar the first silent bar is bar 3, so the count is from the loop's first bar
- the choice survives a reload

### `falling-draw.spec.ts`

- in ✏️ Draw a stamp, a pen stroke and a text on the falling notes are saved by bar to their own file (commit names the bar; the stave's file is not touched), the stamp shows on both passes of the repeated bar, slides down by exactly the wheel's distance and keeps its musical time, stays on its note through a different look-ahead and a transposition, survives a reload, and `Ctrl+Z` undoes only the surface last drawn on
- outside Draw mode a click still picks a note for fingering and in it the click draws
- a MIDI file's falling notes can be drawn on
- the 🤖 Suggested fingering ❓ opens and closes its two lines
- with a note picked and fingered, Draw mode lets it go, and 5 then Delete on a selected mark removes the mark only, the saved finger and its remote file untouched (red first: the finger was cleared)

### `tools.spec.ts`

- metronome ticks and stops
- tuner hears A2 within 2 cents
- the tuner drone (12 Dec 2026, ADR 0043, red first: the strings were not buttons): with the tuner listening a tap on E2 presses it, stops the listening and starts one triangle voice at 82 Hz; A2 switches (pressed moves, a 110 Hz triangle voice, E2 released); a second tap releases it; with A4 at 432 A2 sounds at 108 Hz; leaving for the library lets go (the engine logs the release). Not covered: that the fade is inaudible as a click (the unit test checks the ramps, not the sound)
- Drums: choosing 🥁 Drums and the 💃 Waltz groove makes the beats 3, starting plays kicks, snares and noise and no click pitches, `settings.json` in the remote holds sound, groove and beats (and the commit message says so), and a reload keeps them
- 🤫 Gap click: at 240 bpm with one bar on and two off the status reads `Silent bar 1 of 2` then `2 of 2`, the click voices' own audio start times show the bar's beats evenly spaced and then a gap of two silent bars while the beats counter keeps rising, `settings.json` in the remote holds the gap (and the commit message says `gap.`), a reload keeps it, and the test puts the gap and tempo back and waits for the remote to hold them.

### `bar-edge.spec.ts`

- dragging up the bar numbers at the left edge of the falling notes loops those bars (🔁 Loop on, the label names them, no note gets picked), even when the pointer drifts onto the notes
- a click on the edge goes to that bar, also after the view has scrolled
- the drag snaps to beats ("bar 1 beat 2 – bar 2 beat 2"), and first beat to last beat is still whole bars (the canvas is re-measured after each loop: a longer loop label reflows the controls row)

### `keys.spec.ts`

- in the Notes view Space plays and pauses the play-along without starting the metronome (checked by its start log, not a race-prone attribute)
- Space still plays after clicking the 🔊 Click tick box (which stays as it was, red first), with the speed slider focused and after clicking ▶️ Play
- in the Both view Space and K are the play-along's
- M starts and stops the metronome
- in the PDF-only view Space runs the metronome
- ⌨️ Keys lists the bindings
- on the Metronome page Space and M run it
- a text box (the source link) still types a space
- after typing 80 in the speed % box Space plays at 80% (red first: the box swallowed every key)
- holding Space down plays once rather than flickering (red first, checked without the guard)

### `falling-room.spec.ts`

- 🔭 Look ahead starts at 3 s and steps 4 → 3 → 2 with its buttons (hover text read from strings)
- speed up each loop is on the play bar with the speed, and the loop row holds the loop, count-in and click, the key row the transposer, the show row note names
- 🔼 Fewer controls hides the settings rows but keeps Look ahead and brings the falling notes into view in the Both view
- Ctrl + scroll over the falling notes zooms out past 6 s without moving the playhead or the PDF's zoom (red first: the canvas was below the screen, and the PDF zoomed instead)
- dragging the bar under the stave makes it 100+ px taller
- after a reload look ahead, folded controls and the stave height are kept
- double-click puts the stave back to automatic
- in Fewer controls the play bar (play, position readout, speed, speed up each loop, More controls) is in the right-hand column, right of the falling notes, and comes back on More controls (the readout red first: it stayed empty once moved)
- the top menu and the piece title bar hide too, the play-along starts at the top of the window, and the right column carries ⬅️ Library, the view switch and the save status
- `openLibrary` clicks whichever Library link is showing and tries again until the library opens, because the app reopens the last piece and that piece may fold its bars away a moment later (a one-shot check clicked a link that had just hidden, 11 Nov 2026)

### `file-check.spec.ts`

- a MuseScore 4 piano file with a fingered note reads ✅ written for piano · one part on two joined staves · 1 piano fingering mark, ❓ opens the explanation, the falling notes draw its finger badge, and the stave shows the 3 in red
- a Gran Vals-shaped file reads ⚠️ not clearly piano · names piano · single staves · no fingering, with no badges

### `fingering.spec.ts`

- clicking B4 in bar 1 picks it (the falling notes do not move when the hint appears), 3 draws its finger and reaches `fingering.json` with the commit line "Finger 3 on B4 in bar 1 of 'Fingering Etude'"
- Esc lets go
- after a reload the finger is still drawn and Space still plays and pauses
- Backspace clears it in the remote (the canvas position is compared only once the layout has settled; the first version flaked 1 in 5 while the stave was still drawing)
- 🤖 Suggested fingering is ticked by default with its hover text, draws grey numbers (none red), and unticked draws none, remembered after a reload
- a finger whose save and reload both fail goes back to the last saved one (red first: the unsaved number stayed)

### `fingering.spec.ts` (stave)

- clicking B4 on the stave of a MusicXML file picks it (the same hint and the note drawn red), 4 draws a red 4 on the stave (Verovio's `fing`) and on the falling notes, reaches `fingering.json` with the commit line "Finger 4 on B4 in bar 1 of 'Stave Etude'", is still there after a reload and a transposition up two semitones, and Backspace after picking it again at the new pitch clears it
- on a MuseScore file your 5 replaces the printed 2 and clicking the staff line of bar 2 seeks to it and lets go of the note
- in the Gran Vals-shaped file the bass note redrawn in the left hand takes its finger on the grand staff
- the middle of a hollow note head picks the note (red first: the locator was refused, the head draws nothing there)

### `hand-moves.spec.ts`

- a note picked on the falling notes moves with 🔁 Other hand: its key changes colour, `hands.json` gets one line and one commit ("Left hand for ..."), it is still there after a reload, and ↩️ Auto hand clears it (12 Dec 2026, ADR 0050; the helpers `settledBox`, `clickNote` and `pressedKeys` live in `e2e/support/helpers.ts`, `settledBox` and `clickNote` moved there from `fingering.spec.ts`)
- 🔁 Chord to other hand sends one `PUT` and makes one commit for the chord, then ↩️ Auto chord clears it
- a failed save shows `❌ Could not save the hand: <reason>` and the note goes back to its saved hand
- a note picked on the stave is redrawn on the grand staff in the other hand: in the guitar-style waltz bar 1's bass
  staff holds C3 and two C4+E4 (5 noteheads; G3 is the thinned lower octave of G4), and moving C3 leaves 4 there and
  2 on the treble (the first version expected 1 bass note, a guess about the split, 17 Dec 2026)

### `learn-key.spec.ts`

- 🎵 Start in C major starts unticked with its hover text and music keeps its written G major
- ticked beside ➕ Add music, the same waltz opens in C major and `transpose: 5` reaches the remote
- the dialog then shows it ticked (remembered) and a piece made from the dialog opens in C major
- unticking is remembered

### `practice.spec.ts`

- timed session logged with tempo
- looper speed, playback, drag-loop, saved loop in the remote
- a note typed just before leaving is saved
- a loop to the end of the track keeps looping
- the looper's 🔁 Loop switch turns looping off without losing the loop and is remembered across reloads

### `changed-elsewhere.spec.ts`

- two tabs on one piece: notes typed in the tab that is out of date are refused with 409, the newer notes stay stored, the
  typed ones stay in the box, the warning and the pill show, the score frame keeps its box, a reload keeps it all,
  Keep both stores both, and the first tab is then warned in turn and takes the other version
- in distraction-free mode the warning stays in sight with the controls hidden, the score frame does not move, and a click
  leads to the choices
- two library tabs: a new setlist and a rename from a stale tab are both kept with no warning, a rename of the same
  setlist is held back and listed, survives a reload and a 🔁 Do it again that fails, and 🔁 Do it again then does it
- the browser-only build in two tabs warns the same way with no server

### `hard-bit-places.spec.ts`

- a hard bit whose saved place now holds another bar loops the bars it names when opened from Practise today, logs it, and
  its file is unchanged
- one whose bars are gone does not loop: a box over the page says so from Practise today and in a timed session, the
  score frame does not move, and the chip row names it

### `distraction-free.spec.ts`

- distraction-free mode (24 Dec 2026, ADR 0055): by the button in the Score view, with Playwright's own full screen: the score frame fills the window, page 2 stays at the top, the controls show on a mouse move and hide by themselves with the frame and the page in exactly the same box, Tab brings them back with focus in the toolbar, Esc leaves, and `\` turns it on and off; a page turn followed at once by `\` lands on the new page
- in the Both view with the music playing slowly: the play bar is in the column, the notes keep falling and keep their box as the controls come and go, `⏺️ N notes` of a running take stays in sight, Notes can be chosen inside the mode, and the browser leaving full screen ends it
- Esc lets go of a picked note, closes the loop menu and cancels a text before it leaves the mode; the controls stay under the pointer and while a menu is open; a stroke hides them at once and only the window's edge brings them back
- seen in the pictures, so now checked: the "not saved" strip is a small box at the top edge, not a band across the music, and the stave's − and + are beside the floating column, not under it
- `←` on page 1 keeps no place for a later resize to save, and `→` followed at once by `\` keeps page 2 (found in review: an old place could be saved as the newest)
- in the Two layout pages 3 and 4 stay on screen through entering and leaving (found in review: measuring at the resize read re-wrapped rows), and a bookmark clicked just before `\` still lands on its page
- full screen refused: the mode still works; a drawing save that fails shows the save status and the "not saved" strip while the controls are hidden, and both go once it is saved; a reload starts with the mode off, and leaving the piece ends it
- full screen is a stand-in in all but the first (`fakeFullScreen`). Not covered: a real browser's own Esc and its long press, which no test can send

### `score-focus.spec.ts`

- in the Score view 🔼 Fewer controls hides the top menu and the piece title bar, the score starts at the top of the window and a fitted page grows taller, the right column carries ⬅️ Library and the save status
- it is kept after a reload, and 🔽 More controls brings the bars back
- it waits for the server to hold each switch, or the next test opens with the bars hidden (CI, 11 Nov 2026: both source tests could not reach Add a source link)

### `zoom.spec.ts`

- Ctrl `=`/`−`/`0` and Ctrl+wheel zoom the score (wider pages), leave the metronome alone and stop the browser's own zoom

### `pdf-marks.spec.ts`

- a PDF with Preview-style marks: marks become drawings, the PDF's copies are not painted (canvas pixels), a moved mark reaches the remote, one copy after reload and in a second browser
- a slow check neither blocks drawing, nor breaks undo, nor moves the page

### `health.spec.ts`

- health reports version and sync
- unknown routes
- expired Google sign-in HTML page on `/api/sync` shows 🔒 Sign-in expired and reloads on click

### `people.spec.ts`

- with `OWNER_PERSON` set, a session logged with no gate email is stamped as the owner's
- a second browser sending another email sees no sessions and an empty log, logs its own (stamped with its person key), and the owner's log still shows only theirs

### `language.spec.ts`

- one press turns the piece, library, log and tools pages to Mandarin without a reload, also the question before a delete; the server holds
  it; after a reload the first paint is already Mandarin; another device of the same person opens in Mandarin and another person's in
  English (25 Dec 2026, ADR 0058)
- a switch with a stroke drawn, notes half typed, the play-along playing and the timer running keeps all of them, and the page in view
- in both languages at 1440 and 390 pixels (at 390 the piece page has the way back, the title and the bar at the bottom instead of the
  header, no Both, and its tools are opened too): the switch, the page links and Support are inside the window, no button, label or heading on any page has text outside its box, and
  the metronome button in the header does not move the score. Pictures of the header and a piece
  go to `evidence/language-*.png`; the other pages are only checked, because a pull request may hold 50 files
- each test waits until the server holds English again, because the tests share one data repo
- not covered: whether the Chinese reads well, and how it looks in the fonts of a Mac, a phone or Windows

### `touch.spec.ts`

Chromium imitates a phone (390 × 844) and a tablet (820 × 1180); touches and the pen go in through the DevTools protocol, so
the browser itself decides what is a scroll (26 Dec 2026, ADR 0059).

- phone: nothing outside the window and no sideways scroll, upright and on its side; the tools open and close while the music plays, the bar
  at the bottom keeps its size; a piece kept on Both shows Notes and is still `split` on the server
- phone: a finger scrolls the score and saves no stroke, a tap at the side turns the page, a pinch zooms; a pen draws with ✏️ Draw off, a
  finger with it on, a pinch with it on leaves no mark; exactly the two strokes reach the data repo
- tablet: Both stacked upright and side by side on its side, two fingers hold two keys, a long press on the bar strip opens the loop menu once
- phone and tablet: with every tool open, no button, link or label in the tools of a piece with a score and versions spills its words or
  lies over another, in both languages and with every folded section open; on the phone the bar at the bottom has two rows (`crampedControls`, `e2e/support/touch.ts`)
- not covered: a real iPhone, iPad, Android device or stylus, and the back gesture (a unit test uses a fake `CloseWatcher`)

### `problem-report.spec.ts`

A stand-in report box (`support/report-stub.ts`) takes what the server passes on; it can be down, or take a report and lose its answer.

- phone: from a piece's tools a recording starts, the score keeps its size and place, the bar covers neither the play button nor the bar strip
  nor the bar at the bottom, stays while the page changes, and the report that arrives has the log from before, the measurements and the mark
- a report box that is down: kept on the phone, through a new start too, and there once under one key, also after a lost answer
- the page with all versions: Listen is measured, and the end of the list can be reached above the bar
- phone, while a piece plays: the page is really held up for 400 ms, an error and a failed promise are left uncaught, and the page is left in the
  middle of a recording. The report that arrives has all of it, without the token and the email address that were logged
- a recording stopped without a network goes by itself when the network is back
- `static-mode.spec.ts` shows that the public version has no button and asks no server
- not covered: a real phone, a real crackle, a browser that counts dropouts, an app that Android ends while it is hidden, and the real report
  box on the Pi

### `installed-app.spec.ts`

The only spec that lets the service worker run (ADR 0060); `playwright.config.ts` blocks it elsewhere, because `page.route` does not see
what a worker fetches.

- the Pi's server gives `sw.js` and the manifest their type and `no-cache`
- public build: the manifest and icons load with the sizes they claim, the worker takes over, a sign-in page served with 200 for
  every address is shown but never kept, and with the server gone the app still opens

### `resume.spec.ts`

- reopening returns to the last piece, its page, a paused timer and the looper speed
- leaving from the library reopens the library
- a second browser profile opens on the first's piece and page
- two quick turns move two pages
- a stale tab takes the newer position instead of overwriting it

### `midi.spec.ts`

- a .mid made by an independent writer plays as falling notes (the right keys down at the start), reads ✅ written for piano · one part on two joined staves, shows no 🎼 Notation, ✏️ Draw or 💾 MusicXML but still 💾 MIDI, plays, transposes to A major (saved) and keeps that after a reload
- a new piece from a .mid is named from its title or else its file name and opens in Play-along
- a .mid that is not MIDI is refused with the reason
- a MIDI file offers ✏️ Draw (no stave, but the falling notes can be drawn on)

### `apps/web/test/chords.test.ts`

- chord naming: triads, sevenths, sus, dim, aug, sixths, add9, a seventh without its fifth
- inversions as slash chords
- the lowest note is the root when two names share the notes (Am7 over A, C6 over C)
- doublings and octaves ignored
- flats or sharps as asked
- a bare third reads as its triad (G + B = G)
- one note, an octave, a bare fifth, a cluster and seven notes are unnamed
- a bass outside the chord gives a slash chord (Am/D)
- along the bars: a waltz bar (bass then two chords) is one chord, a repeated harmony is not labelled twice, a walking bass under one chord is one harmony, a gap resets, four beats read as two chords where each half is one and three beats as one, labels follow the transposition and spelling

### `apps/web/test/hand-pose.test.ts`

- the hand model: a key is one white key per unit with a black key between
- the pressing finger is over its key and dips, the others rest one white key apart
- down at exactly an onset and not before it drops
- lifts after the note
- in the C major scale the thumb passes under finger 3 on the way to F and lands with the hand in order
- a chord presses 1-3-5 with 2 and 4 between them
- a stretch spreads, never crosses
- a held note stays under its finger
- a jump moves the hand ahead of time
- the left hand is mirrored
- a long gap fades the hand and it is back before the next note
- the first and last places are kept
- no fingered notes, no hand

### `apps/web/test/hand-draw.test.ts`

- every note presses the finger `fingerOf` gives it over its key (yours, the file's, the suggestion, red numbers win)
- a hidden lane or no fingering draws no hand
- transposing moves the hands
- five numbered tips per hand in its colours, all below the falling notes, the pressing tip lower, hands off draws nothing, numbers dropped on narrow keys

### `apps/web/test/hard-bit-best.test.ts`

- the hand a pass counts for (Right is right, Left is left, Both is both; Nothing, Custom, a lane with no hand, or a hidden hand counts as both)
- the best-speed chip text (`🏆 Right 100% · Left 85% · Both 60%`, only parts above zero; a bit with only a hands-together best, or none, reads as before)

### `apps/web/test/hand-choice.test.ts`

- the hand you play: Right/Left mute that hand and keep it drawn, Both and Nothing, switching swaps the mute, a hidden hand is shown again, lanes with no hand are left alone, several parts, the choice is read back from the lanes (Custom once a hand is hidden or half muted), only offered where a lane is a hand

### `packages/shared/test/play-along-prefs.test.ts`

- play-along preferences from before chord names read as off and keep their other fields
- from before the hands read as showing them, and off stays off
- from before the fretboard read as showing it, off stays off, and a value that is not yes or no is refused
- from before the way of playing read as like a person, a choice is kept, another word is refused
- from before the fixed speed-up step read as a share of the current speed, and fixed stays fixed
- from before the clean-pass gate read as off, 90%, one in a row and hold, with what was chosen kept and out-of-range values refused
- from before grow the loop read as off, one bar and from the start, with what was chosen kept and an unknown step or direction refused
- from before shuffling hard bits read as three passes each, with what was chosen kept and a count outside 1 to 20 or a fraction refused

### `hands-over-keyboard.spec.ts`

- in a scale the right finger is down over the right key at the start of bars 1, 2 and 3 (finger 1 on C, finger 1 on F after the thumb goes under, finger 4 on B) with the fingertips in order and the left hand mirrored
- 🖐️ Show hands is on to start with, has hover text, shows both hands with the pressing finger over the key of the first note, can be unticked (no hands), is remembered after a reload, and is not offered when you play on guitar

### `fretboard.spec.ts`

- 🎸 Fretboard is on for a guitar file with its hover text; bar 1 lights the file's five places in the colour of the keys, bar 2 the app's own six, bar 3 names a note too low and one too high; the counts are above the neck; +2 draws capo 2 with the same shapes, −1 has no capo and new places (four pictures of the neck); with Fewer controls the neck is inside a 1440 × 900 window
- a muted part stays on the neck and a hidden one leaves it; off is remembered after a reload; a piano piece has no toggle and no neck until 🙋 I play on is 🎸 Guitar
- at 1366 × 768 in Both, switching the neck off and on leaves the score where it was; with Fewer controls the falling notes keep 200 px and the neck is inside the window; score, notes and neck keep exactly the same boxes while it plays; a stave dragged to its tallest with the neck off gives way when the neck is on, keeps its size while it plays, and is as tall as before with the neck off, also after a click on the drag bar that does not move (found in review); the neck shows in Notes and in distraction-free mode with the controls hidden (two pictures)

### `hands-and-chords.spec.ts`

- 👐 I play: Right mutes the right hand but keeps it drawn and leaves the left to the app (checked in the lanes handed to the player), Left swaps it, Both and Nothing
- the choice is back after a reload
- hiding a hand by hand reads ⚙️ Custom and showing it restores the choice
- hover text and ❓
- on the split hands of a guitar-style score it works and it is absent in As written (single-staff parts)
- 🎸 Chord names are off to start with, name the waltz's left hand G, follow a transposition (A after +2), are remembered after a reload, go when unticked, and name the split left hand of a guitar-style score (C)
- the waltz shows dotted together lines, none with the left hand hidden, back when shown

### `apps/server/test/find-normalise.test.ts`

- the Mutopia listing and the Commons answer read from saved real responses: Op. 9 No. 1 with its licence and source page, A4 before Letter, no file from another host, closed licences hidden and counted, nothing found, licence links

### `apps/server/test/find-service.test.ts`

- the sites stubbed, never the network: both asked once and Mutopia first, repeat search from memory, one site down while the other answers, a bad query asks nobody
- previews cached, an HTML page where MIDI should be refused, declared and streamed size caps
- import stores PDF and MIDI with the licence, keeps what worked, removes the piece when nothing can be stored, refuses an invented address
- the polite client spaces requests per site, follows only allowed redirects, gives up on loops
- a disk or data-repo failure part way through an import removes the half-made piece and rethrows, so a retry cannot duplicate it (red first)

### `apps/server/test/find-http.test.ts`

- `/api/find`, `/api/find/file` and `/api/find/import`: shapes, 422 for a bad query, 502 with a plain message for a down site, the licence survives a later edit
- an address that cannot be read is a 422 not a 500, and a result carrying a `javascript:`, `data:` or `file:` link is refused with a 400 (red first: 500 and 502)

### `apps/web/test/find-view.test.ts`

- what an import will bring is said exactly (first PDF + richest music file), formats get their own emoji, the client's find calls

### `find.spec.ts`

- search “chopin nocturne” (stand-in sites) → Op. 9 No. 1 with composer, licence link and source page → Choose shows the ✅ File check → Import opens it in Play-along with its licence in the header and in the remote's `piece.json`, the MIDI fetched once
- a PDF-only Commons result says there is no check and imports as a score
- nothing found and one site down are said plainly
- Enter does not submit the New piece form
- the cannot-search notice names MuseScore.com and IMSLP with buttons that carry the typed query to their own search and fetch nothing
- adding stars to a found piece keeps its licence
- when moving an imported piece to C major fails, the piece is kept and the dialog says it was imported but not moved, not that the import failed (red first)

### `wait-for-me.spec.ts`

- with a fake MIDI device the test drives: the music stops exactly at the first chord (position frozen), a wrong key is counted and does not move it, the right keys do, the piece plays through to a result of right-first-time, wrong and waited
- a chord in any order and with held keys
- a keyboard plugged in later is picked up and unplugged one dropped
- MIDI refused or missing says so while the on-screen keys (clicked, shown pressed) and the computer keys (Z/X octave, K and Space unchanged) still play
- keys sound once each and the app does not play your notes
- pausing shows the result so far and Start again resets
- the count-in comes first and a loop starts over
- muted, hidden and transposed hands
- remembered, and off lets the music run
- in Draw mode H, E, T, A and S pick the highlighter, eraser, text, arrow and stamp and play no note, and H plays again after Draw is done
- in the Both view a click on the PDF hands H, E and A to its tools (the bar says so, no note plays), a click on the falling notes gives them back to the piano, and Play does too
- the clean-pass gate is greyed out until Rhythm and Speed up each loop are on, holds the speed and the hard bit's best speed after a pass nobody played, and raises both after a pass played cleanly through the fake keyboard
- the Rhythm result card says the player drags (a round-5 `data-bias-ms` of at least 50, text from `strings`) after two passes of a one-bar loop pressed 50 ms late from inside the page (`playLoopTwice`, shared with the loop and clean-gate tests), shows no per-hand line in By part, and loses the line on Start again
- the MIDI request count is zeroed once the piece is open, because opening the app resumes the last piece, whose play-along asks for MIDI first

### `packages/shared/test/source.test.ts`

- site names from hosts (MuseScore, Mutopia Project, IMSLP, Wikimedia Commons, else the host; a lookalike host is not a known site)
- only http(s) links accepted and a scheme-less paste gets https
- counts read and shown as `15k` / `1.2M`
- stars in tenths 0 to 5
- the day a rating was noted
- the sites' own search addresses
- the old Find source shape still parses with no rating
- `applySourceEdit` (name and licence kept while the link stays, the noted date kept until the numbers change)

### `apps/web/test/rating-line.test.ts`

- the header line `⭐ 4.8 (120 ratings) · 15k views · noted 4 Nov 2026`, singular, and the cases with only some numbers

### `record-myself.spec.ts`

- Record myself with the fake microphone: record a couple of seconds, the take opens in the looper as a blob with a real duration and waveform, slows to 75% with pitch kept and loops, Save loop is disabled until it is kept and nothing is uploaded
- Keep as a track uploads one WAV that becomes the looper's track and reaches the remote as RIFF/WAVE
- a new take replaces an unkept one, Discard and leaving the piece throw it away with no upload
- next to a backing track the take is another source and the track keeps its loop
- a refused microphone shows the reason
- the count-in (12 Dec 2026, ADR 0042, red first: the phase went straight to starting): every take now goes through the `counting` phase first; one test reads the metronome's tempo and beats from `/api/settings`, sees the Record button read `🥁 n…` with the cancel tooltip and no elapsed readout, then sees the click voices (an accent at 1760 Hz then beat clicks at 1175 Hz, a beat apart, as many as the bar's beats with a floor of two), the take recording and still nothing clicking during it or after it, and the take opening in the looper with a real duration; another presses the same button during the count-in and sees nothing recorded, uploaded or shown after the bar would have ended. Not covered: that the first note after the last click is not lost to the microphone's start-up time (the fake microphone is a file, so the test cannot hear it), and that the clicks are audible

### `rhythm-variation.spec.ts`

- rhythm variation: on a one-staff file of eighth pairs at 60 BPM with the look-ahead at its minimum, the gap between the first two falling blocks grows past 1.3 times the written gap on ⏳ Long–short and drops under 0.7 on ⚡ Short–long, the bar edges (`data-bars`) and every settings row's height and the canvas top do not change, `data-pairs` counts the re-timed pairs, the choice survives a reload and Off restores the written gap
- a one-bar hard-bit loop played varied counts on the ribbon (`🎗️ ×1`) but leaves the best at 0% (`data-varied`, tooltip), then with Off the next whole pass raises it to 100%

### `self-check.spec.ts`

- a pass marked wrong is not clean and one left alone is: with Self-check on and the clean gate ticked over a one-bar loop at 50%, `;` sent from inside the page the moment the first pass ends marks the second (the panel says `data-marks` 1, then `data-last` wrong with one mark, the verdict reads "Not a clean pass: staying at 52.5%", the speed is held, the hard bit's best stays at 50% and the bar turns hot as `1:1`), the "It went wrong" button marks a later pass the same way and the clean pass between them raises the best
- the mode shuts out Rhythm and Wait for me and they shut it out, it is remembered over a reload, it adds no line to the first control row (its height is the same off, on, playing and marked), and `;` does nothing while it is off

### `source.spec.ts`

- on a piece with no source: a bad link and stars of 9 are refused in words, then a pasted `musescore.com/…` link with 4.8 / 120 / 15k shows a new-tab `noreferrer` link and the rating, survives a reload, is in the remote's `piece.json` and its commit message, and the library card shows ⭐ 4.8
- the link and rating can be changed and removed
- with 🎯 For set to the PDF a link shows on its own file line while the piece still offers 🔗 Add a source link, then the piece gets its own, both survive a reload, ✏️ Edit on the file line opens that file's link, and 🗑️ Remove takes only the file's

### `apps/web/test/drive-store.test.ts`

- `GoogleDriveFileStore` + `CoreRepo` end to end against a Drive REST v3 fake (lazy folder creation, concurrent folder dedup, multipart uploads, drawings, sessions, subtree delete, 401 -> `AuthExpiredError`), `MemoryFileStore`, and `drive-auth` token/account caching

### `apps/web/test/static-backend.test.ts`

- `createStaticApi()` + `StaticStorageManager` full CRUD, resume state merge, and browser-direct Wikimedia Commons search and import without a Node server

### `static-mode.spec.ts`

- serves the real built static web bundle under `/per-chordas-ad-astra/` with zero API server, creates a piece with a PDF score, renders it from IndexedDB Blob URLs with zero 404s, and verifies hash-routed persistence across reloads, the top bar's privacy link, the language switch before and after a reload, and that `privacy.html` is served with its Limited Use statement
- 📦 a library made in the Pi app moves to the public app (17 Dec 2026, ADR 0031 decision 10): Tools' **📦 Download
  my library** saves a dated zip and says ✅ with its name; the public app's **📥 Import a library** refuses a file
  that is not a zip with ❌, imports the zip with ✅, the piece then opens there with its PDF score drawn, and a second
  import of the same zip imports 0 pieces, all already here

### `apps/drive-auth/test/worker.test.ts`

- the Drive sign-in helper (17 Dec 2026, ADR 0031 decision 11): `/start` sends the browser to Google for `drive.file`
  only, offline, with consent, back to `/callback`, and refuses a missing or odd `state`; `/callback` swaps the code
  for a pass and a key using the client secret and sends both back to the app's `#/drive-signed-in` route with the key
  sealed (not readable in the URL, unsealed again only by the helper), and sends an error back when Google refuses or
  the swap fails; `/refresh` gives a fresh pass for a sealed key only to the app's origin (403 elsewhere), says
  signed out for a key it did not seal or that Google no longer honours, and 502 (not signed out) when Google fails;
  `/revoke` revokes the key with Google; the preflight is answered and other paths are 404

### `e2e/drive-stay-signed-in.spec.ts`

- the public build with a sign-in helper set (its own static build, `dist-static-auth`), in a real browser with
  Playwright standing in for the helper and for Google Drive: Sign in with Google Drive goes through the helper and
  comes back connected on the page it left; a new tab (no pass in its session storage) opens on Drive and quietly
  gets a fresh pass from the helper with the sealed key, and Drive sees the new pass; Switch to browser storage asks
  the helper to revoke the key and removes it from the browser

### `apps/web/test/static-library-import.test.ts`

- staying signed in (red first: an import stopped halfway when the hourly pass ran out, 17 Dec 2026): with a sealed
  key kept the app opens on Drive with no pass and renews on first use; an import that outlasts its pass renews it
  quietly halfway and finishes every piece; when Google no longer honours the key the import stops, keeps what it
  copied, forgets the key and shows Reconnect; a sign-in return this tab started keeps the key, goes back to the
  route it left and connects; a return it did not start is ignored with an error; sign-out revokes and forgets the
  key; an import reports its progress piece by piece (0 of 4 to 4 of 4)

### `packages/shared/test/library-zip.test.ts`, `apps/server/test/library-zip-http.test.ts`

- the owner's copy keeps the shared files, the owner's best, per-hand best, cold try and hard-spot best and drops the
  other person's maps; it keeps only unstamped log lines and the owner's place, and leaves out `.git`, `.state` and
  `.gitignore`; a second person's copy turns their own `best`, `bestHandBy`, `coldBy` and bookmark `best` into plain
  `bestSpeed`, `bestHand`, `cold` and `bestBpm`, keeps only their log lines without `who`, and leaves out a month of the
  log that has none of theirs
- the zip reads back exactly what was zipped (text as text, files as bytes); a GitHub download with everything in one
  folder reads the same; hidden or climbing paths are skipped; a file that is not a zip, or a zip with no pieces, is
  `NotALibraryError`
- over HTTP with two people: `GET /api/library.zip` is `application/zip` with a dated file name per person, the PDF
  comes back byte for byte, and each person's zip holds only their own session and place

**Trouble-spot heat on the bar strip (4 Dec 2026, red first):**

- `apps/web/test/pass-record.test.ts`: `barBadness` (a missed or wrong note makes a bar bad; a wrong press belongs to the
  bar it was pressed in; Wait for me's wrong keys, a wait of 2 s or more and an optional reveal count, 1.999 s does not;
  each reason once; a written bar played twice in one pass is one verdict; judgements outside every bar are left out),
  `nextHeat` (0.3 over one play from nothing, `heat · 0.7 + 0.3` after, 0 to 1, plays capped at 9999), `heatLevel`
  (nothing before two plays, then 1, 2 and 3 at 0.25, 0.5 and 0.75) and `worstRun` (nothing while no bar is shown hot,
  the hottest bar alone, widened both ways over bars shown hot, at most 8 bars, the hotter neighbour first and the
  earlier bar on a tie, a repeated bar mapped to its first place in play order).
- `packages/shared/test/resume.test.ts` ('trouble spots'): newest stamp wins per file as a whole entry, a newer clear
  beats older heat, older state reads as empty, and heat outside 0 to 1, a bad play count or a bar key that is not a number
  is refused. `apps/web/test/resume.test.ts`: `rememberTrouble`/`savedTrouble` per file, a clear kept as a stamped empty
  entry. `apps/web/test/bar-strip-heat.test.ts`: the strip's `data-hot` text (bar number and level in play order, a repeated
  bar once).
- `e2e/wait-for-me.spec.ts` ('bars you get wrong turn hot …'): Wait for me over a fixture waltz, one wrong key in bar 2 on
  two passes (each pass closed by a seek) leaves `data-hot` empty after one play and `2:2` after two, the strip's
  tooltip names the level and plays, the server holds the heat, 🔥 Trouble spots hides and shows it, 🔥 Save the worst
  bars names `🔥 Bars 2–2` and adds a hard bit that becomes the loop, and 🧹 Clear trouble spots (confirmed) empties it
  and waits for the server to hold the cleared entry. Not covered: a screenshot of the strip, which has to be looked at
  after a build.

**Loop ribbons on the bar strip (8 Dec 2026; [ADR 0034](../adr/0034-loop-ribbons.md)):**

- `apps/web/test/loop-ribbons.test.ts`: the written key of a loop (both times through a repeat share one key, a mid-bar
  beat changes it, a whole-bar edge is no beat), `occurrencesOf` (every place a written range comes in play order, a
  mid-bar span at both, a range that is not on the score nowhere), `creditSpan` (a count per round, the repeat sharing it,
  the fastest speed kept, today's count restarting on a new day while the all-time count carries on, nothing for a loop
  not on the score, a ribbon moved when the new ends are within a beat and the count kept, a new ribbon when they are
  further or the old one is a hard bit, the closer of two near ribbons moved), `pruneSpans` (the oldest unpinned past 60,
  never a hard bit), `ribbonLevel` (1-4, 5-14, 15-39, 40+), `ribbonStateOf` (solid to 14 days, hollow to 45, gone after,
  a hard bit never), `ribbonX` (mid-bar x from the beat, never under 6 px), `layoutRibbons` (a ribbon at every place, the
  active one marked, retired and off-score spans counted, lanes given to the active loop, then hard bits, then the most
  recently looped, the rest counted as hidden, the same input always packing the same way) and the hit tests and the
  `data-ribbons` text. `loop-range.test.ts`: `loopFromSeconds` turns a span back into the loop that made it, or nothing.
  `practice-session.test.ts`: the practice note reads `looped bars 12–16 ×23`.
- `packages/shared/test/resume.test.ts` ('loop ribbons'): two devices' spans both survive and the larger count wins, the
  same day's count is the larger and never the sum, older state reads as empty, a malformed key, a zero count or a bad day
  is refused, and a merge past 120 spans keeps the most recently looped. `play-along-prefs.test.ts`: Ribbons default on.
  `apps/web/test/resume.test.ts`: `rememberLooped`/`savedLooped` per file.
- `e2e/loop-ribbons.spec.ts`: a loop from bar 1 beat 2 to bar 2 beat 2 set from the bar edge, played with the count-in off,
  gets a ribbon at 7.3 to 36.7 px that reads the number of whole rounds (the first pass, which starts before the loop,
  is not counted), its tooltip says how often today, the server holds the count, it is still there after a reload, a click
  on it loops it again from another loop, saving it as a hard bit shows the count on the chip, and the Ribbons tick hides
  and shows it, taking the strip from 54 to 30 px and back. The Show row's children stay on one line at 1440 px.
  Not covered: how it looks (to be seen after a build), the right-click menu (the context menu itself is covered by
  `e2e/bar-edge.spec.ts`), Wait for me and Grow the loop crediting (unit-level only through `creditSpan`; the wiring is
  one branch in `PlayAlong.tsx`).

- Any key counts in Rhythm (4 Dec 2026, tests committed before the code; [ADR 0024](../adr/0024-wait-for-me.md)):
  `apps/web/test/rhythm-session.test.ts` ("any key counts": a key outside the chord pressed in time is a hit; one tap
  judges every pitch of a chord with one grade and offset, each against its written note, with one pop per target pitch;
  a tap with no target in its window is wrong and leaves the targets; two quick taps never both hit one target; a tap goes
  to the closest open target; switching off goes back to matching the pitch; a pass is marked `anyKey` when a tap in it
  was judged on any key, or the mode was on when it closed, and a pass on the right keys is not; the timing bias takes
  eight any-key taps unchanged; one tap on a chord is one timed hit, not one per pitch). `apps/web/test/pass-record.test.ts` (`raisesBest` is false only for an any-key pass).
  `packages/shared/test/play-along-prefs.test.ts` (old prefs read as off, a non-boolean refused).
  `apps/web/test/rhythm-loop.test.ts` (the real hook and `PianoPlayer`: a tap on a key outside the chord sounds the
  target's written pitch and key up lets that pitch go; a stray tap is wrong and silent; with nothing playing a key
  sounds as itself). `e2e/wait-for-me.spec.ts`: the box is only there while Rhythm is on, a pitch not in the chord
  pressed at the chord's own play position raises perfect + good by the chord's three notes with `data-wrong` at 0, the
  card says "Timing only" and loses it when unticked; a hard bit looped at 50% keeps its best at 0% over two any-key
  passes and rises to 50% once the box is unticked (`playLoopTwice` takes an `anyPitch` to press that key instead of the
  chord). Not covered: that the box fits the Rhythm bar's row without wrapping at 1440 x 900 (not measured; the
  falling notes only have to stay in view), and the sound of a tap, which is asserted through `keyDown`/`keyUp`, not
  heard.

- From memory in Wait for me (4 Dec 2026, tests committed before the code; [ADR 0024](../adr/0024-wait-for-me.md)):
  `apps/web/test/wait-for-me.test.ts` ("playing from memory": the keys to press and the notes from the current target on
  are hidden, and nothing changes with the mode off; a wrong key shows the target; four seconds held shows it, on an
  injected clock, and time adds up across a pause; recalled is counted per target, a chord once; a loop wrap, a seek and
  Start again hide it again; a shown target is marked in the pass record and the pass is not clean; "which notes the
  memory mode hides": `concealedFrom` and `playerSides`). `apps/web/test/falling-zoom.test.ts` (concealed notes, their
  names, fingers and lit keys are not drawn and are counted; chord names are hidden from the concealed moment on; a
  concealed note cannot be picked). `packages/shared/test/play-along-prefs.test.ts` (old prefs read as off, a
  non-boolean refused). `e2e/wait-for-me.spec.ts`: memory on hides the notes (`data-concealed` above 0, `data-expected`
  empty while waiting) and covers the stave without changing its height, a wrong key shows the target and the next one
  is hidden again, Rhythm does not offer the box; holding at a note shows it after four seconds and the card says 0 of 1
  recalled; playing a recorded run to the end with one wrong key says one fewer recalled than targets; Both says the PDF
  still shows and Notes does not. Not covered: that the stave banner looks right (a screenshot has to be looked at after
  a build), the Wait line's width with the PDF line at 1440 x 900, and a PDF being hidden (it is not).
- Record a take (4 Dec 2026, [ADR 0033](../adr/0033-takes-are-not-saved.md)): `apps/web/test/take.test.ts` (the pure
  `TakeRecorder`: key down paired with key up in song seconds, notes listed by start, a key pressed twice, a key up with
  no key down, a stuck key closed where the take finishes, the count including held keys, only the last loop pass kept
  and a key held over the wrap reopened at the wrap), `apps/web/test/take-play.test.ts` (the real `PianoPlayer` on a fake
  audio clock: each take note scheduled at its own time counted from where the take began, stretched at 50% speed, at the
  pitch played whatever the transpose, silent after Pause and absent from a later normal Play),
  `apps/web/test/falling-zoom.test.ts` (ghosts: none without a take, counted only inside the window and on the keyboard,
  drawn over the key of the pitch played and not the score's transpose, outlined in teal, drawn for a hidden lane) and
  `apps/web/test/shortcuts.test.ts` (`Q` maps to `recordTake`, is free of the computer-piano keys and the tool keys).
  `e2e/take.spec.ts`: three fake-MIDI notes recorded in Rhythm mode at 50% speed, the status reads `recording` with 3
  notes and then `ready` with 3, `data-ghosts` is 3 after a rewind, and with both hands muted My take sounds exactly
  three voices; `Q` arms Record, and Wait for me disables it. Not covered: how the ghosts look (a screenshot has to be
  looked at after a build), the play bar not wrapping at 1440 x 900 with the two new buttons, a take recorded over a
  loop in the browser, and replay in Wait for me.
- Microphone as a key source (4 Dec 2026, [ADR 0024](../adr/0024-wait-for-me.md)): `apps/web/test/mic-key-input.test.ts`
  (`MicNoteTracker`: a note needs the same pitch on two frames and is not started by one; a steady note is started once;
  it ends on the third weak frame, muddy or quiet, and not on two or on a weak run broken by a good frame; a different
  note takes over after two frames, ending the old one first; a repeated note starts only after the level dipped and
  rose, not on a wobble or a plain fade, and the same note after silence starts again; unclear, quiet and out-of-range
  readings make nothing; a one-frame blip, alternating notes and a single octave slip make nothing; `reset` forgets the
  note. `pitchAs`: the wanted pitch with the same name in any octave, the nearest octave, the lower on a tie, the chord's
  matching note, and a name nobody wanted left as it was. `MicKeyInput` on a fake pitch stream: asking then listening
  with the live note, the heard A reported as the wanted A with source `mic` and a key up when it ends, a note nobody
  wanted reported as itself, what is wanted read when the note starts, a repeated note as up then down, a refusal said
  and retried, stop releasing the stream and a held note at once, a stop before it opened closing the stream and
  ignoring a late refusal, one open however many starts, and the `mic note` and `mic released` log lines).
  `apps/web/test/wait-for-me.test.ts` ("needing any one note of a chord": every key by default, one note of a chord
  completes it with `any` and counts all its notes, a note not in the chord is still wrong, back to `all`, and
  `wanted()` names the target's pitches). `apps/web/test/pitch-stream.test.ts` (what counts as a reading, the RMS level,
  the raw constraints, a microphone that opens after close is released and says nothing, a refusal reaches the
  handler, a browser with no microphone support is reported and does not throw); `apps/web/test/use-tuner.test.ts`
  still holds the tuner to one request per double click and a release if stopped before it opens, after the factoring.
  `e2e/wait-for-me.spec.ts` (fixture `aLineXml`, whose first note is an A; the config already feeds Chromium a 110 Hz
  A2 tone as the fake microphone for every spec, so each test turns the microphone on only after the music is
  holding at the A): the toggle starts off and no microphone is opened by itself; turning it on while held at the A
  moves the music on with one note right and none wrong, shows `✅ Listening · A2`, opens exactly one stream, sounds
  nothing new (the voice count does not change) and turning it off ends the stream's tracks; choosing Rhythm lets the
  stream go, disables the toggle with its tip, and returning to Wait for me does not turn it on again; turning Wait for
  me off lets it go and removes the toggle; going back to the library lets it go; the toggle is visible in the Both and
  Notes views with more or fewer controls. `e2e/static-mode.spec.ts` now expects the privacy page's new date and the
  microphone line. Not covered: detection of a real instrument (a test tone proves the plumbing, not the thresholds;
  check with a real guitar), the Score view (the play-along is not shown there), that the Wait line does not wrap at 1440
  x 900 with the new button (not measured; look at it), and the sound of the piano staying silent beyond the voice count.

**Self-check, a third judged mode (8 Dec 2026; [ADR 0035](../adr/0035-self-check.md)):**

- `apps/web/test/self-check.test.ts`: a pass nobody marked is one `perfect` judgement per bar and is clean; a mark blames
  the bar a reaction time (0.3 s of real time) earlier, so the same press lands one bar later at half speed; a mark is
  never moved before the start of the pass (so one just after a wrap blames the new pass's first bar); several marks in
  a bar are one wrong bar and any mark makes accuracy 0 whatever the threshold; a seek closes a pass only when something
  was marked; the end of the piece closes one pass once; notes are counted for the gate whatever is muted; reset forgets
  all; heat gives every played bar a play and only the marked one heat; the clean gate advances after a clean pass, holds
  or steps back after a marked one (with the "Not a clean pass" wording), and a late mark spoils a pass the gate had
  already called clean and starts the run again. `apps/web/test/shortcuts.test.ts`: `;` is `selfCheckWrong`, nowhere a
  text box or select keeps it or with Ctrl, and is not a piano letter, a drawing tool or a finger key.
  `packages/shared/test/play-along-prefs.test.ts`: `selfcheck` is a saved play mode.
- `e2e/self-check.spec.ts`: see its heading above. The two flows use no MIDI at all. The marks are made from inside the page the
  moment a pass ends (a `MutationObserver` on the panel's `data-passes`), because a poll from the test runner can lag by
  a second, which is a third of a pass at 52%.

**Rhythm variations (9 Dec 2026; [ADR 0037](../adr/0037-rhythm-variations.md)):**

- `apps/web/test/rhythm-variation.test.ts`: Off returns the very same performance; a pair of eighths becomes 3/4 and 1/4
  of the beat (long-short) or 1/4 and 3/4 (short-long); sixteenths pair two by two inside the beat; every beat of a bar
  pairs on its own; an odd note is left and the others pair; a dotted eighth with a sixteenth (unequal slots) and
  triplets (not a binary share) are left alone and counted as refused; a chord is one onset and its notes move together;
  a held bass and a note tied over the beat keep their ends; two notes in different beats never pair; a grace note is
  not an onset but moves with its neighbours; in a compound beat sixteenths pair and eighths do not; a pair that does
  not start on its own grid is refused and the next one is found; the warp is monotone, fixes both ends of each pair,
  maps the second onset to its moved place and `unwarp` inverts it; bars, clicks and length are the same objects; the
  result is built once per performance and variation; `Transport.setNotes` reports a change and plays the new notes;
  on a parsed two-bar eighth score all eight pairs move and every note stays inside its bar, and the waltz fixture
  (quarters, a triplet, a grace note) comes back untouched. `packages/shared/test/play-along-prefs.test.ts`: older
  saved settings read as Off, the other two are kept and another name is refused.
- `e2e/rhythm-variation.spec.ts`: see its heading above.

**Bugs found by reading the code, each with a test seen red first (4 Dec 2026):**

- Rhythm loop (`apps/web/test/rhythm-loop.test.ts`, and the last test in `e2e/wait-for-me.spec.ts`): the real hook and
  `PianoPlayer` are driven through a loop wrap (the schedule-time callback, positions still before the loop end, then the
  played wrap) with on-time presses in both passes; nothing may be missed or wrong in the second pass. Red before the fix
  because the gate rewound its cursor when the wrap was scheduled, so the next frame marked the whole loop missed.
  A second test there moves the fake audio clock past the wrap without running the pump tick and presses the next
  pass's first target: it must grade perfect, the first pass must close as a wrap, and the pump must not deliver the wrap
  again. Red before the fix because the press was judged by the session still on the old pass (graded wrong), which on
  a slow CI runner failed `e2e/wait-for-me.spec.ts` ("Rhythm mode in a loop grades the second pass like the first").
  Two more press the loop's downbeat 30 ms before the pass starts, one 30 ms before the played wrap (no count-in) and
  one 30 ms before a count-in ends: each must grade perfect or early and leave nothing missed or wrong afterwards. Red
  before the fix because the first was graded wrong and the pass's first note then missed, and the second was dropped
  because the player was not judging during the count-in.
- Static flush (`apps/web/test/static-backend.test.ts`): `api.flush('page-hidden', true)` and a plain flush leave the
  storage version and its subscribers alone, and the explicit `refresh()` still bumps it. Red before the fix because
  flush called `refresh()`, which remounts the whole app on every tab hide.
- Delete piece and the repo gate (`apps/server/test/delete-piece-gate.test.ts`): `CoreRepo` over an in-memory store and
  a real `RepoGate`; the piece removal is held, an exclusive section (the commit) is queued, the removal is released and
  both must settle within a second, with the piece gone and its setlist entry pruned. Red before the fix because
  `deletePiece` nested a second gate write inside its own, which waits for the queued exclusive section that waits for it.

- Drive with more than one writer (`apps/web/test/drive-store.test.ts`, the Drive fake now in
  `apps/web/test/fake-drive.ts` with a modified time and `orderBy`): a phone that read the practice log earlier appends
  after the laptop's line and a fresh store must read all three lines; two overlapping writes to a new path make one
  file; two overlapping appends to a new file keep both lines; two files of one name read as the newest. Red before the
  fix because appends wrote back the cached copy, nothing queued writes per path, and `pageSize=1` took whichever file
  Drive listed first.

- First Drive connect (`apps/web/test/static-drive-connect.test.ts`): `StaticStorageManager.connectDrive` against the
  Drive fake with the token and account calls mocked. A copy whose fourth upload fails and then reconnects must end
  with one `piece.json` per local piece; connecting to a Drive that already holds another device's piece must still
  copy this browser's three; the notice says how many pieces were copied; reconnecting after a finished copy must not
  bring back a piece deleted from Drive. Red before the fix because the copy ran only when Drive held no pieces.
- Drawing saves overlapping a tab hide (`apps/web/test/use-annotations-save.test.tsx`): `useAnnotations` with the API
  mocked so each request is settled by hand. Stroke a is saved, b is drawn, the tab is hidden (a keepalive request while
  the first is in flight), the first request fails and the second succeeds: a must still reach the server. Red before
  the fix because the keepalive save sent only b and the newer document then counted as confirmed.
- Hard bits saved one at a time (`apps/server/test/data-repo.test.ts` 'DataRepo hard bits', `http.test.ts`,
  `apps/web/test/static-backend.test.ts`): saving [a1], then [a1, x] from one device and [a1, y] from a stale one must
  leave a1, x and y (red before the fix: the stale list deleted x); `removeHardBit` removes one bit by id, keeps the
  rest, and removing a bit that is gone writes nothing; naming a bit again keeps its stored best speeds; `DELETE
…/hard-bits/<file>/<bit>` and the static `removeHardBit` do the same.
- Best speed per hand on a hard bit (`packages/shared/test/person.test.ts`, `apps/server/test/data-repo.test.ts` 'DataRepo
  hard bits', `http.test.ts` (two people), `apps/web/test/static-backend.test.ts`, `client.test.ts`,
  `hard-bit-best.test.ts`; red first): `withBest`/`bestFor`/`hardBitsFor`/`mergeHardBitsFrom` keep the owner's
  right and left bests in `bestHand` and another person's in `bestHandBy`, hand each person only their own as
  `bestHand`, and treat old data and a save with no hand as the hands-together best; `putHardBitBest` raises each
  hand only when faster and commits "Hard bit 'The run' right hand up to 85%"; the route and both clients send and
  default the hand (an unknown hand is a 400). e2e: `play-along.spec.ts` ("a hard bit keeps a best speed for the hand
  you play, …") sets 🙋 I play to Right, loops a saved bit for a pass and expects the chip to read `Right`, and
  `people.spec.ts` ("a second person has their own hand bests on a hard bit …") expects the other person's chip to carry none of
  the owner's hand parts.
- Static resume (`apps/web/test/static-resume.test.ts`): after a resume state with 'alpha' is saved, a merge whose read
  of `resume.json` fails with a network error must leave 'alpha' in place. Red before the fix because the failed read
  counted as an empty state and the merge wrote only the incoming 'beta'.
- Status pill errors per kind of save (`apps/web/test/saves-per-label.test.ts`, `sync.test.ts` 'saves tracker'): a failed
  'practice log' save must still be reported after a 'metronome' save succeeds (red before the fix: any success cleared
  the error); with two failures outstanding the newest is shown and each clears only on its own label's success.
- Build badge (`apps/web/test/build-info.test.ts`, `build-badge.test.tsx`) (`docs/features/sync.md`, ADR 0053): the
  palette covers exactly the sixteen hex characters, each with its own background and only ever a black or white
  character on it; a sha is accepted only as 7–40 hex characters and shortened to seven; with no sha injected the
  badge reads `🛠️ Local build`, and with one it renders seven chips in order, each in its palette colour, with the
  full sha in the tooltip.

- PDF hard spots (`packages/shared/test/hard-spots.test.ts`, `apps/server/test/data-repo.test.ts` 'DataRepo hard spots',
  `http.test.ts`, `apps/web/test/hard-spots.test.ts`, `practise-today.test.ts`, `static-backend.test.ts`,
  `e2e/hard-spots.spec.ts`): a bookmark's tempo fields are written only by the two raise-only routes, never by the
  whole-list `PATCH` (a patch from a device that knows only its own person's best re-attaches the stored tempos by
  bookmark id), and each person reads only their own best; old bookmarks parse unchanged. The ranking reuses the hard-bit
  function, so a spot rests for a day, comes back after a week and never sits beside its own piece.

- Timed Practise today session (`apps/web/test/timed-session.test.ts`, `timed-session-provider.test.tsx`,
  `chime.test.ts`, `packages/shared/test/resume.test.ts` 'timed session minutes', `e2e/timed-session.spec.ts`; ADR 0039):
  the pure machine with a fake clock (full time to run, time up chimes once and waits, a looping pass makes it
  `finishing` until the pass ends, a 90 s cap on a pass that never ends, `➕ 2 more minutes` counted from the press, Next
  gives the next item the original minutes, the summary counts items finished and minutes spent, a clock that went
  backwards never counts negative time); the provider with fake timers and a registered Play-along handle (it opens the
  first item and counts down, chimes and never moves by itself, pauses play-along only after the pass-end event, ignores
  a pass end while there is time, settles without pausing when play-along stops, forgets an unregistered player, keeps
  one session at a time); the chime is the metronome's three clicks, rising, through the engine's own audio context;
  the minutes setting merges newest-wins and refuses 0, 61 and a fraction. The e2e drives the Playwright clock (no real
  minutes): Start opens the first item, time up chimes three triangle voices and stays on the page for ten more minutes,
  `➕ 2 more minutes` runs again and chimes again, Next opens the second item with its loop set, the small fixed card
  shows on the library and the dock card on a piece, opening another piece keeps the session, End shows the summary and
  the minutes are remembered; a second test plays a looping bit, runs the clock past the time and sees Play-along paused
  once the pass ends, then a reload ends the session. **Not checked automatically:** that the chime is audible, and the
  look of the card (it needs a screenshot at 1440 x 900 and on a narrow window).

- Two rounds in the timed session (`apps/web/test/timed-session.test.ts` 'two rounds', `timed-session-provider.test.tsx`,
  `today-section.test.tsx`, `apps/web/test/resume.test.ts`, `packages/shared/test/resume.test.ts` 'timed session
  rounds', `e2e/timed-session.spec.ts`; ADR 0046, red first): the machine defaults to one round with the full minutes;
  two rounds repeat the list in order, halve the minutes rounding half up and never under one (1, 2, 3, 4, 5, 6, 7, 10,
  59, 60 give 1, 1, 2, 2, 3, 3, 4, 5, 30, 30, in integers), clamp the setting first, say the round of each step, end after
  the sixth Next of a three-item list with `6 of 6` and the minutes really spent, chime at the halved time in round two,
  keep `➕ 2 more minutes` at two and play a single item twice; the card says no round at all with one round, and
  `Round 1 of 2` then `Round 2 of 2` with two while the first item opens again; Practise today's tick box is off to begin
  with, passes 1 or 2 rounds to Start and is still ticked after a remount; the setting merges newest-wins, defaults to
  none, refuses a non-boolean and is sent by the changes-only push only when it changed. The e2e ticks 2 rounds with two
  minutes and sees time up after 65 s (it would not be, unhalved), walks Alpha, Beta, Alpha, Beta with the round line, ends
  on `4 of 4 items`, and resets the switch and waits for the server to hold it. **Not checked automatically:** the look of
  the round beside the card's title (it needs a screenshot).

- Next-time notes (`apps/web/test/next-time.test.ts`, `apps/web/test/timed-session.test.ts` 'which items were finished',
  `timed-session-provider.test.tsx` 'the next-time note', `today-section.test.tsx` 'a next-time note under its item',
  `packages/shared/test/resume.test.ts` 'next-time notes' and 'todayKeyIsPiece', `e2e/next-time.spec.ts`; ADR 0047, red
  first): the line is cleaned (folded white space, 200 cap, no trailing space); finishing with no new line clears a note
  from an earlier session, keeps one written in this session (so round two does not wipe round one's) and does nothing for
  an empty or already cleared note; the summary edit saves a change, ignores an unchanged line and clears an emptied one;
  a piece gets its own notes, whole piece first then by name, and never a piece whose id only starts alike or one named
  `piece`; the machine remembers its start and lists each finished item once across two rounds, counting End only when time
  was up; the card offers no field while running and one at Time's up, keeps the draft through 2 more minutes, saves under
  the item's key and name on Next or End and says so, saves nothing for an empty line, and gives every finished item a
  filled field on the summary; Practise today shows a live note inside its item and none for a cleared one; the resume state
  defaults to none, merges newest-wins in both orders so a clearing beats an older note and a later note beats the
  clearing, refuses over 200 characters or a missing label, sends only changed entries and is pruned with its piece by
  `todayKeyIsPiece`. **Not checked automatically:** the look of the field, the dock block and the note under an item (they
  need a screenshot).

**Batch review findings (9 Dec 2026; ADRs 0034, 0038, 0039, 0040), unit level, each written red first:**

- `packages/shared/test/resume.test.ts` ('a ribbon that was moved or dropped on one device') and
  `apps/web/test/resume.test.ts`: a retired ribbon's tombstone beats a stale copy in both merge orders, the write-back
  after a pull is stable, a later re-loop revives it with only its later count, the 120 cap holds and old state parses.
- `apps/web/test/wrap-plan.test.ts`: a wrap played just before a pause, a seek, a loop change or a speed change is
  delivered (one `loop` event, one `looped` credit), and a pause also delivers the whole pass.
- `apps/web/test/hard-spots.test.ts`: `holdsSpotData`, `spotsOnScore` and the remove-PDF confirm's hard-spot count.
- `apps/web/test/spot-controls.test.tsx`: a tempo not above the best says so, sends nothing and does not stamp the spot
  as tried; a faster one saves and stamps; a hard spot offers 📈 History for its own spot and a plain bookmark does not.
- `apps/web/test/client.test.ts` and `static-backend.test.ts` (tempo history): the client asks `GET /api/bests` by piece id
  and rejects a line that is not a best; the browser-only backend logs a line for each raise of a spot and a bit, none for
  a slower one, and lists them with no session.
- `apps/web/test/today-section.test.tsx`: Practise today left open past midnight drops an item once it is marked done.
- `apps/web/test/timed-session.test.ts`, `timed-session-provider.test.tsx`: a deleted page or bit is reported on the
  card for the current item only, and Next and End still work.
- `apps/web/test/strings.test.ts`, `cold-try.test.ts`, `practise-today.test.ts`: `bpm`, "Timed practice session", "Record
  myself" wording, and the cold tooltip's date written as the log writes it.
- **Not covered by a unit test (needs layout):** the jump bar's height in Page layout when a spot action runs, the
  hard-bit row not changing size when a cold try or count appears mid-play (three bits, Both view), and the visible
  `❌ Hard bits` after a failed write. The e2e changes for these are listed in the builder's report, to be added by the
  parent.

**Piano layers load while paused (11 Dec 2026; ADR 0014), each written red first:**

- `apps/web/test/layer-loading.test.ts`: the middle layer is the one taken first, which layers are still to load
  (none loaded counts a layer until every pitch of it is in), and the decision (nothing left, wait while playing or
  starting, start otherwise).
- `apps/web/test/sample-layers.test.ts`: through the real `PianoPlayer` on the fake audio clock (`fake-audio.ts` now
  serves a sample manifest and records the files fetched): playing loads only the middle layer and reports
  `waiting`; pausing starts the rest and reports the progress then the end; a key pressed while playing starts
  nothing; a key pressed while stopped starts them at once; the end of the piece starts them; calls to `prepare()`
  made while it is loading return the same promise and announce the samples once (11 Dec 2026, red first), and when
  the samples cannot be fetched they say so once and the next call tries again.

**Removing a file says what it takes (11 and 24 Dec 2026; ADR 0019, ADR 0050):**

- `apps/web/test/file-removal.test.ts`: the whole question for a music file, a PDF and an audio track that have
  everything, and for one of each that has nothing (counted on that file only); a failed read named as "could not be
  checked" while the rest is still named; either drawing layer failing leaves the drawings unknown; one and many; and
  no question promising a GitHub history where none is kept. Also `runRemoval` (11 Dec 2026, red first): it reports checking, removing, then quiet and hands back
  the server's answer; declining removes nothing; a refusal by the server or a failure to put the question reports the
  reason and does not throw (it used to be an unhandled rejection and silence), and the failure wording
  (`strings.piece.removeFileFailed`). `e2e/library.spec.ts`: with the delete refused by the server the row shows the
  reason, the file stays and ✕ works again, then removing succeeds and the message goes. A second
  test there (24 Dec 2026) reads the real question for a music file with hand moves and a hard bit, and for a track
  with a loop: each names those and nothing else, a no keeps the hand moves and a yes takes the loops. `apps/web/test/drive-stale-writes.test.ts`: on
  Google Drive the question names what another device saved after this one last read the piece. Not covered by a
  unit test: the ✕ button's wiring in `PiecePage.tsx` beyond those e2e tests.

**Background-tab timers (11 Dec 2026; ADR 0036, ADR 0039), written red first:**

- `apps/web/test/use-recorder.test.tsx`: `isOverRecordingLimit` at the limit and not before; with the timer never
  ticking (a throttled tab), a chunk past the limit stops the recording with the notice, a chunk under it does not, two
  chunks stop it once, and a chunk after the recording ended is ignored.
- `apps/web/test/mic-recording.test.ts`: the `MediaRecorder` wrapper asks for a chunk every second and tells the hook
  about every chunk, empty ones included (a fake `MediaRecorder` and a mocked `openMicrophone`).
- `apps/web/test/timed-session-provider.test.tsx`: time lost while the tab was hidden (the clock moved without a timer
  tick) chimes and shows the choices when the tab becomes visible, once; becoming hidden checks nothing; a looping pass
  is still let finish.

**Unsaved work and failed saves (11 Dec 2026), written red first:**

- `apps/web/test/use-recorder.test.tsx`, `timed-session-provider.test.tsx` (ADR 0036 decision 3, ADR 0039 decision 13):
  the recorder tells the session bridge whether a take would be lost (recording, finished and not kept, still reported
  after a failed keep, cleared by keep, discard and leaving the piece). With a real recorder under the provider, Next
  asks first when a take is unkept and stays on the item on no, opens the next one on yes, and never asks with no take,
  a kept take, on the last item (nothing opens) or for End. `e2e/timed-session.spec.ts` does it in a real browser with
  a real recording (24 Dec 2026): no keeps the take and the item, yes opens the next one.
- `apps/web/test/use-async.test.ts`, `e2e/piece-saves.spec.ts` (`docs/features/sync.md`): a reload that fails with data
  kept is a refresh failure (`error` set, `loadError` null), a first load that fails is a load failure and clears when
  a reload works; end to end, a failed `PATCH` plus a failed reload leaves the piece page, notes field and title in
  place with the pill red, and a later successful save clears the pill.
- `apps/web/test/use-draft.test.tsx`, `draft-fields.test.tsx` (`docs/features/sync.md`): a draft whose save rejects
  stays pending and shows failed, is retried after twice the pause, then four times, a later edit goes back to the
  ordinary pause, leaving the field still flushes with keepalive, and failed clears when a save works; the notes, tags
  and target tempo fields each show `❌ Not saved yet. Trying again.` and drop it once a retry works.
- `apps/web/test/target-tempo-field.test.tsx` (`docs/features/practice-log.md`, ADR 0038): the piece target tempo shows
  `⚠️ Enter a tempo between 20 and 400 bpm.` and saves nothing for 500, 15, 19, 401, 0 and -5, saves 87.6 as 88 and
  takes 20 and 400 as they are, clears the target when emptied, and removes the message on the next edit.
- `apps/web/test/practice.test.ts` ('heartbeat'), `practice-timer.test.tsx` (`docs/features/practice-log.md`): the pure
  `heartbeat` leaves a timer alone for gaps up to 150 s (a throttled hidden tab ticks once a minute), pauses it at the
  last beat for a longer gap and reports the gap, never counts time before the timer started, ignores a paused timer and
  a clock that went backwards, and counts only from a restart; the real timer with the system clock jumping 30 min stops
  at the last tick, shows `💤 …`, counts again only from Resume, and shows nothing for a one-minute gap or a paused timer.
- `apps/web/test/practice-session.test.ts`, `play-along-practice.test.tsx` (`docs/features/practice-log.md`): a session
  whose save failed is kept and handed out again once (ahead of newer minutes, never twice, with its own file's name even
  when a file switch cut it off, and without making the idle rule fire); on the piece page the first `POST` on page hide
  is failed, the next page hide sends the same session again, and a third and the unmount send nothing more.
- `apps/web/test/timed-session.test.ts`, `timed-session-provider.test.tsx` (ADR 0039 decision 12): Next and End after
  Time's up, or while a looping pass is let finish, count only the minutes the countdown ran; each extension adds only
  what it gave however late it was pressed; the summary on screen shows 6 min, not 16, for a five minute item left
  waiting and a one minute one.
- `packages/shared/test/speed-trainer.test.ts`, `apps/web/test/settings-store.test.ts`, `count-input.test.tsx`,
  `metronome-panel.test.tsx`, `metronome-provider-push.test.tsx` (`docs/features/metronome.md`, ADR 0013): the trainer
  limits are accepted by the schema at both ends and inside what a stored file may hold, `clampTrainer` pulls each
  field in and falls back to the default for junk, a stored bad trainer heals on load; `CountInput` clamps as typed by
  default and, with `clampOn="blur"`, lets a wide-range number be typed digit by digit and settles it on blur; the
  trainer boxes clamp (5000 to 40, 100 bars to 64, 9999 to 400 on blur) and ignore an emptied box; a push the schema
  refuses is a `Could not save metronome` pill state that a later metronome save clears.
- `apps/web/test/percent-input.test.tsx` (`docs/features/play-along.md`, the % boxes): a number in range applies once
  typing pauses for `PERCENT_INPUT_SETTLE_MS` with no Enter or blur; 5 then 50 without a pause applies only 50; a
  partial 0 below the range waits; Enter and leaving the box apply at once, pulled into the range; an emptied box and
  Escape keep the last value; the arrow keys step from the number on screen (red before 17 Dec 2026: only Enter or
  leaving applied, and an arrow stepped from the last applied value); after a typed number has applied, a change from
  elsewhere shows in the box while it still has the cursor, and leaving the box then applies nothing; a number still
  being typed survives a change from elsewhere and applies (red before 18 Dec 2026: the box kept the typed number);
  a settled typed number does not come back when the value moves away and back near it (red before 19 Dec 2026: it
  showed the typed 90 again at 90.1%).
- `apps/server/test/data-repo.test.ts` ('setlist membership one at a time'), `http.test.ts`, `apps/web/test/client.test.ts`,
  `static-backend.test.ts`, `setlist-membership.test.tsx`, `e2e/piece-saves.spec.ts` (`docs/features/library.md`, ADR
  0041): adding a piece to a setlist appends it and keeps what another device added, removing takes only that piece,
  adding a piece already there or removing one already gone writes nothing, an unknown piece is 422 and an unknown
  setlist 404 (a bad body 400); the client sends one membership to `/api/setlists/:setlist/pieces` (`POST`, `DELETE`)
  and the browser-only backend does the same through `CoreRepo`; the shared helper both screens use shows the tick at
  once with `⏳`, then `✅`, puts a refused add back (a refused removal at its old place) with `❌` and the reason, keeps
  a second tick made meanwhile, and clears an old failure on the next success; end to end, a piece page opened before
  another device ticked a setlist keeps that tick when it ticks the same setlist for its own piece (red before: the
  page sent the whole document it had loaded), and a refused change unticks the box and says why.
- `apps/server/test/data-repo.test.ts` (loops), `http.test.ts`, `apps/web/test/client.test.ts`, `static-backend.test.ts`,
  `e2e/practice.spec.ts` (`docs/features/looper.md`, ADR 0041): a saved loop is added or replaced by its id and removed
  by its id (`POST /api/pieces/:id/loops/:track`, `DELETE …/:loop`), a stale device keeps the loops another saved and does
  not bring back a removed one, a loop saved as it is or already gone writes nothing, the commit names the loop, a
  backwards loop or an unknown track is 422, a bad body 400, and the whole-track `PUT` is no longer a route; end to
  end, a loop saved or deleted in the looper leaves the one another device saved meanwhile (red before: the looper
  sent its whole list for the track).
- `e2e/annotate.spec.ts` ('drawings survive failed saves…', `docs/features/score-annotation.md`): the first page's
  bounding box is the same before any drawing, while the `Drawings not saved yet` strip shows and after the save works
  and the strip is gone (red before: the strip was a paragraph in the column and the page shrank while it showed).
- `apps/server/test/data-repo.test.ts`, `http.test.ts`, `apps/web/test/static-backend.test.ts`,
  `looper-failures.test.tsx` (`docs/features/looper.md`): a track whose bytes are not the audio its name says (text as
  `.mp3`, an MP3 as `.wav`, `.ogg`, `.flac` or `.m4a`, an empty file) is refused naming the type, 422 over HTTP, and
  nothing is kept, while each of the five types is taken with its own signature; in the looper a failed decode, a 404, an
  audio element error and a refused `play()` each show `❌` in `looper-track-error` and drop the loading hint, a later
  play that works clears the play message, and a track that loads and plays shows nothing.
- `e2e/record-myself.spec.ts` (first test; `docs/features/looper.md`, ADR 0036): with a loop marked on a take and the
  playhead about 60% in, keeping it opens the new track with the same loop shown, the playhead near where the take
  was, one saved loop on the track in the list and `loops.json` holding it as `Loop 1` at the take's speed (red before:
  the loop was cleared and the track opened at the start).
- `apps/web/test/resume.test.ts` ('asks the writers…'), `e2e/resume.spec.ts` (`docs/features/resume.md`, ADR 0010):
  `flushResume` runs each registered writer before it pushes (the push body holds what a writer wrote, with keepalive),
  a writer that throws does not stop the push, and an unregistered writer is not asked again; end to end, with the
  looper's speed just changed, the timer started and the track played past 0.8 s, loading `about:blank` leaves the
  server holding the looper's playhead (above 0.5 s) and the timer's time (a second or more). The e2e was red before
  the fix; the unit test was added with it.
- Page close with a large resume state (12 Dec 2026; ADR 0010), written red first. `e2e/resume.spec.ts` (the same
  page-close test) first seeds the server with 2,500 `opened` entries (about 100 KB, over Chrome's 64 KiB keepalive cap)
  and then checks the looper's place and the timer still arrive; it was green alone and red in the full suite, where
  every earlier test's pieces share one state, and red 2 of 2 with the seed before the fix. `apps/web/test/resume.test.ts`
  ('when the page closes with a state too big for a keepalive request'): after pulling 2,500 entries the keepalive body
  holds the writer's change and stays under 2,000 bytes, with keepalive (red at the body size: it was the whole state); a
  second close-time push measures from what the server last answered, not from the first pull (red at the repeated
  timer); a body still over the limit is sent without keepalive (red at the flag); a push that is not the page closing
  still sends the whole state (passes before and after, guards the fix). `packages/shared/test/resume.test.ts`
  ('resumeChangesSince'): nothing changed gives an empty state and an empty before gives the whole one (this also fails
  when a field is added to the schema and not handled), only differing entries and single values are carried, looped and
  retirement files go per file, nine scenarios (newer, older and same-stamp entries, dropped keys, cleared single values,
  a moved and retired ribbon, a retirement on an unchanged file, a new and an empty file) merge to what the whole newer
  state merges to, and 2,500 entries plus a timer and a looper give a body under 1,000 bytes without changing the inputs.
  Not covered: Chrome's real refusal of an oversize keepalive body (jsdom has none; the e2e is what shows it), and a
  push in flight when the page closes.
- `apps/server/test/resume-store.test.ts` (`docs/features/resume.md`, ADR 0010): a half-written resume file and one of
  the wrong shape are moved aside whole as `resume.json.bad-<time>` before a merge saves over them, a person's own file
  keeps its own name aside and the owner's is left alone, an unreadable file is read as empty once with an error log (not
  a warning) and a missing file is empty with nothing moved, and `forgetPiece` still prunes everyone else's place when one
  person's file is bad (red before: the file was overwritten and `forgetPiece` rejected).
- `apps/web/test/resume.test.ts`, `sync.test.ts` (`docs/features/sync.md`, ADR 0010): a resume push the server refuses
  (502) or cannot reach sets `placeError` without the red `lastError`, the next push that works clears it, and an expired
  sign-in (401) is left to `authExpired`; `describeSync` shows `📍 Place not synced` as the amber `pi` tone with the
  reason in the detail, below a red save error, an expired sign-in, an unreachable server and a save in flight, and not
  at all when nothing failed.

**Google Drive writes decide on what Drive holds now (11 Dec 2026; ADR 0031 decision 8), written red first:**

- `apps/web/test/drive-stale-writes.test.ts`: two `GoogleDriveFileStore`s with their own `CoreRepo` on one Drive fake
  (a laptop and a phone). A fresh read sees another device's text, and a file it removed as gone, while a plain read
  still serves the cache. A stale device then saves over what the other changed: its hard bit leaves the other's,
  its best speed leaves the other's raised one, a bookmark target leaves a bookmark the other added, a piece field
  patch leaves the other's pin, a page turn leaves the other's drawing, and a cold first try for a day another device
  already recorded is not recorded a second time (the stored one is returned). Red before the fix because every one of
  those reads came from the cache and was written back whole.

**Bookmarks one at a time (11 Dec 2026; ADR 0038 decision 8), written red first:**

- `apps/server/test/data-repo.test.ts` 'DataRepo bookmarks one at a time': a second bookmark added by a device that
  never saw the first leaves both; one removed by id stays removed when a device that still shows it adds another; removing
  one that is gone writes nothing; adding an id that exists updates it with no duplicate and keeps the target, the
  owner's best and the other person's best (a rename that sends old tempo fields cannot change them); a score the piece
  does not have is refused (422); the answer is the piece as the asker sees it; the whole list is no longer a piece
  patch. Red before the fix because `putBookmark`/`removeBookmark` did not exist and `updatePiece` took the list.
- `apps/server/test/http.test.ts`: `POST /api/pieces/:id/bookmarks` and `DELETE …/:bookmark` for two people (200 with
  the piece, an update by id, a repeat delete is 200 and changes nothing, 422 for a missing score, 400 for a malformed
  body), and `PATCH` with `bookmarks` is a 400.
- `packages/shared/test/hard-spots.test.ts`: `PiecePatch` refuses `bookmarks`; `BookmarkMark` strips tempo fields.
  `slug.test.ts` now uses another field to show `PiecePatch` parses a partial.
- `apps/web/test/client.test.ts`, `static-backend.test.ts`: the client sends the one bookmark to its own URL
  (`POST`, `DELETE` with an encoded id) and the browser-only backend does the same through `CoreRepo`.
- `apps/web/test/drive-stale-writes.test.ts`: on a Google Drive with two devices, a stale device adds its bookmark
  beside the other's and a bookmark removed meanwhile is not brought back.
- `e2e/annotate.spec.ts`: two browsers add one bookmark each and both are kept; the browser that still shows a bookmark
  deleted in the other deletes the second and the first does not come back. Seeds in `e2e/hard-spots.spec.ts` now
  `POST` each bookmark. Not covered by a unit test: the jump bar's `⏳`/`✅`/`❌` line (`bookmark-status.ts` has no test of
  its own) and that it does not change the jump bar's height.

**A deleted piece is forgotten in the resume state (11 Dec 2026; ADR 0010), written red first:**

- `packages/shared/test/resume.test.ts` 'pruneResumeForPiece': every map of `emptyResume()` is filled and pruned (the
  guard that fails if a map is added and not pruned), the id is matched exactly (`etude` leaves `etude-two` and
  `etudes/…`), the whole-piece today key `piece/<id>` is told from a bit key even for a piece called `piece`, the last
  path goes only when it was that piece, settings that belong to no piece stay, the input is not changed, and a merge
  with a stale copy brings the keys back (the reason the server has to be told).
- `apps/server/test/http.test.ts` 'resume state of a deleted piece': deleting a piece prunes it from the owner's and the
  other person's file and keeps another piece's; `DELETE /api/resume/pieces/:id` prunes a dead piece for everyone and is
  refused with 422 for one that exists; deleting a piece that does not exist is a 404 and prunes nothing (this one passes
  before the change and guards it).
- `apps/web/test/static-backend.test.ts`: the same two in the browser-only backend.
- `apps/web/test/resume.test.ts`: `forgetPiece` prunes this browser's copy, `forgetPieceOnceLeft` prunes after what the
  leaving page records, `forgetDeadPiece` asks the server and does not throw when it is offline, and
  `markResumedTo`/`takeResumedTo` tell a resume redirect from a typed address.
- `e2e/resume.spec.ts`: after a delete nothing of the piece comes back on the server, even after the browser's push
  delay; a tab that reopens a dead piece through a stale last path lands in the library and the server forgets it. Not
  covered: the looper's place being re-recorded as its page unmounts (only the timer-based unit test stands in).

**A deleted piece's place cannot be pushed back (24 Dec 2026; ADR 0010, ADR 0031 decision 8), written red first:**

- `packages/shared/test/resume.test.ts` 'a piece the server was told to forget': every kind of place from before the mark
  is dropped in either merge order and the settings stay; later ones are kept; old loop counts are not added to new
  ones; no other piece goes with it; the newest of two marks wins.
- `apps/server/test/http.test.ts`: both people push their old copy after the deletion and again into a new piece with the
  same name, and nothing comes back; what is done later is kept.
- `apps/web/test/resume.test.ts`: a browser drops its own old copy when the server's answer carries the mark, and does
  not keep the mark. `static-backend.test.ts`: the same as the server test in browser storage.
- `apps/web/test/static-drive-resume.test.ts`: two devices on one Drive fake keep each other's places, a stale one does not
  bring a deleted piece back, a save and a forget at the same moment lose neither, places that pile up are written once,
  a library zip that brings a piece back brings its place back (also when the import had stopped halfway and is tried
  again), and one that leaves a new piece of the same name alone does not put the old place in it.
- `e2e/resume.spec.ts`: a second browser that held the old piece's zoom opens a new piece of the same name at 100%.

**Not covered automatically:** the real GitHub push (covered by the bare-repo stand-in and checked by
hand after deploy), the Google gate (checked by response body after deploy), and audio quality.

Run locally: `PW_CHROMIUM_PATH=~/.cache/ms-playwright/chromium-1169/chrome-linux/chrome pnpm e2e`.

Rhythm session and falling-canvas tests cover transposed chords, timing at different speeds, repeated pitches, misses, replay, feedback expiry, hit/miss block rendering and hit-pop pills. MIDI and player unit tests drive fake ports and audio voices through pedal, device and mute changes. `e2e/wait-for-me.spec.ts` also verifies always-on MIDI key highlights, CC64 sustain, device filtering, browser piano mute, and continuous Rhythm mode grading and results end to end (the Rhythm test presses its chord from inside the page at the chord's own play position: a press sent from the test after a round trip arrived after the 180 ms window, on CI and locally).
