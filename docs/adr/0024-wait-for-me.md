---
title: Wait for me: the falling notes stop at your notes until you play them, from MIDI, the screen, the computer keyboard or the microphone
status: accepted
date: 2026-11-04
updated: 2026-12-04
---

# 0024 · Wait for me: the falling notes stop at your notes until you play them

## Context

Dewi (piano learner), 4 Nov 2026: in Play-along, a **🎹 Wait for me** mode where the falling notes stop at each
note or chord until he plays the right key or keys, then carry on, with a short result at the end (notes right
first time, wrong notes, time spent waiting). He does not want to plug a keyboard in to test it, so the mode has to
be driveable from a virtual piano.

## Decision

- **One seam for playing, three sources** (a fourth, the microphone, was added on 4 Dec 2026: see the last bullet
  below). `key-input.ts` defines `KeyEvent` (`down` or `up`, a sounding pitch, a
  velocity, where it came from) and `KeyInput` (`start(handler)`, `stop()`). The sources are Web MIDI
  (`midi-input.ts`), the on-screen keys (`ScreenKeyInput`, fed by the falling-notes canvas) and the computer keyboard
  (`computer-key-input.ts`). `use-wait-for-me.ts` starts all three while the mode is on and handles their events in
  one place; nothing downstream knows which source a key came from. A key held by two sources counts once.
- **Web MIDI listens to every connected input**, follows hot-plug through `statechange`, and names the devices in
  the bar. It is asked for only when Wait for me is switched on. No MIDI in the browser, or permission refused, is
  said plainly in the bar and the other two sources keep working. A keyboard unplugged with keys down lets them go,
  so none stays stuck. Tests replace `navigator.requestMIDIAccess` with a fake whose ports only deliver while a
  listener is set, as a real port does, and which can refuse or be missing.
- **The decision is a pure module** (`wait-for-me.ts`, no audio, no DOM). `waitTargets` groups the notes you play
  by onset (the same grouping the hand split uses) into targets of sounding pitches (written pitch plus the
  transpose). `WaitSession` holds the cursor, the keys pressed, the stats and the wait time. A chord is done when
  every pitch has been pressed within 300 ms of the others or is still held down, in any order. A wrong key is
  counted and changes nothing else. A key pressed up to 0.3 s before the music arrives still counts, so a good
  player never stops. Keys when nothing is near are ignored, not counted wrong. A note is "right first time" if no
  wrong key was pressed while its target was being asked for.
- **Which notes are yours** (`playerLanes`; my reading of the existing controls, not a new setting): the lanes you
  can see, except that if any visible lane is muted (🔊, shown but silent, the way you practise one hand) only the
  muted ones are yours. Hidden lanes (👁, still heard) and notes ✂️ thinned out of a split are never waited for.
  The app plays only what is not yours, so with nothing muted it plays only a hidden hand. Your own notes are never
  scheduled by the app; the keys you press sound through the same sampled piano.
- **The transport holds exactly at the note.** `Transport` gained `limit` (a function returning the next song
  time to stop at: `pump` schedules nothing from it on, without losing a note on resume), `onWrap` (so a loop wrap
  re-aims the limit before the next pass is scheduled), `running` and `pause(ctx, song)`. `PianoPlayer.setGate`
  takes a `PlayGate` (`limit`, `wrapped`, `held`, `ended`): when the audio clock reaches the limit it pauses at
  the limit itself, not where the 25 ms timer happened to land, lets notes already sounding ring, and calls
  `held`; `release()` resumes from exactly there. The UI keeps showing "playing" while held, so Space or the Play
  button pause it like any other moment, and seeking, a loop change or switching the mode off release the hold.
  The count-in plays before the first hold; speed and loops work as ever.
- **Seeing it.** The keys to press are outlined in coral with a pale coral fill; keys you are pressing are sun
  yellow with a dark dot, whatever their source; the lane colour for the notes the app plays is unchanged. The
  canvas, the 🎯 line and the result carry `data-*` attributes for tests.
- **Result.** A running line (`2/2 first time · 1 wrong · 1 s waited`) is always in the bar. When the music
  ends, or you pause, a card over the falling notes shows 🏁 Finished or ⏸️ So far with the three numbers and
  🔄 Start again. A run that has finished starts afresh on the next Play.
- **Computer keyboard as a piano** (my layout): `A W S E D F T G Y H U J` are C to B, white keys on the home row
  and black keys above, one octave from middle C. `Z` and `X` move it an octave down or up (shown in the bar). `K`
  is left out on purpose, so **Space and K stay play and pause**, and **M stays the metronome**. The keys are read
  by `code`, so the layout is the same on any keyboard language. While Wait for me is on, these keys are claimed
  before any other handler (`preventDefault` and `stopPropagation` on `document`), which means the drawing-tool
  letters (A, S, E, T) do not fire on the PDF in the Both view; the toolbar still works. **Except while ✏️ Draw mode
  is on** (on the stave or the falling notes): then the piano yields every key (`ComputerKeyInput`'s `yields`, fed
  by `drawingClaimed()`), so V P H E T L A R O S pick tools as the ⌨️ Keys help says, and plays again when Draw is
  done (red first, 4 Nov 2026: H, E, T, A and S played notes in Draw mode). They are not claimed in a
  text or number box.
- **In the Both view the keys follow the last click** (Dewi, 4 Nov 2026; this replaces "the drawing-tool letters do
  not fire on the PDF" above). The PDF has no Draw mode and should not need one, since it always draws. A pointer
  down anywhere in the score area claims the keys for the score (`claimDrawing('score')`), so the piano yields and
  V P H E T L A R O S pick the PDF's tools. A pointer down in the play-along (`releaseScore`, or a re-claim of the
  stave or falling notes in Draw mode), the start of playback, and the play-along opening or closing give them back.
  The wait bar names the owner in place of the computer-keys line (`data-keys`: `piano`, `score`, `notation` or
  `falling`), because a letter that silently stops playing looks broken. A new ✏️ Draw button on the PDF was the
  alternative; it was turned down as one more button for a surface that is always drawable. Red first: H played
  A4 after a click on the PDF. A key held while the octave changes is released at the pitch it started.
- **Preference.** `waitForMe` is part of the per-file Play-along preferences (default off), so it is remembered.

## Consequences

- ADR 0020's single shortcut table stays the home of every command key; the piano letters live in
  `computer-keys.ts` with a unit test that none of them is in that table. The ⌨️ Keys list has a line for them.
- Practice time counts waiting as playing time (the play-along is "playing" while held).
- Web Audio will not start from a MIDI message alone in a browser that has had no click; the first on-screen click,
  key press or Play starts it.
- The accompaniment notes sounding when a hold begins are not cut; they ring out.

- **Always-on MIDI & continuous Rhythm mode** (22 Nov 2026): Web MIDI (`MidiKeyInput`) and on-screen keys now stay active
  whenever Play-along is open (computer keyboard piano keys are still claimed only while Wait for me or Rhythm is on,
  respecting drawing/score focus). An explicit `playMode` (`off` | `wait` | `rhythm`) takes precedence over the saved
  `waitForMe` flag while preserving backward compatibility. `MidiKeyInput` reads CC64 sustain and supports selecting a
  single input device (`midiDevice`), while `PianoPlayer` supports damper sustain (`setSustain`) and muting live browser
  piano audio (`setLiveSound`, persisted as `midiSound`) independently of accompaniment playback. Rhythm mode shares the
  same filtered, transposed chord targets (`rhythmTargets`), measures timing in real seconds, counts each distinct chord
  pitch once, keeps session totals across loop passes, and feeds per-note grades and floating hit-pops into `drawFalling`.
- **Two loop hooks on the gate** (4 Dec 2026): `PlayGate.wrapped()` fires when the transport _schedules_ a wrap, about
  150 ms before playback reaches the loop end, and Wait for me needs it there because its limit caps what the transport
  schedules next. `PlayGate.looped(loop)` fires when the played position really returns to the loop start (the same
  moment as the `loop` event). Rhythm re-arms on `looped` and marks unplayed targets before the loop end as missed
  first; re-arming at schedule time made it walk the cursor across the whole loop and grade every later pass wrong.
- **Pass records** (4 Dec 2026, [ADR 0032](0032-pass-records-and-wrap-plan.md)): both sessions keep each judgement of the
  open pass and announce a `PassRecord` when it closes (at a wrap, a finish or a jump). A Wait for me target now carries
  its notes too (`WaitTarget` is `RhythmTarget`), and the hook is not given the loop at all (corrected 4 Dec 2026: it
  was briefly given the loop's start and end; the sessions are now told which loop ended and which follows at each wrap,
  ADR 0032). The loop wrap is now
  reported by the transport itself with the loop that ended (a wrap plan may change the loop), and Rhythm reads the speed
  playing now from `PianoPlayer.speedNow()`.
- **Clean-pass gate** (4 Dec 2026, [ADR 0032](0032-pass-records-and-wrap-plan.md)): in Rhythm with Speed up each loop,
  the loop speeds up, and a hard bit's best speed rises, only after a pass at or above a chosen accuracy; off by
  default, remembered per file and person. Wait for me is not gated (it has no timing to judge).
- **Any key counts in Rhythm** (4 Dec 2026): a checkbox in the Rhythm bar (`PlayAlongPrefs.anyKey`, off to start with,
  per file and person) turns Rhythm into a rhythm-only drill. Dewi approved these defaults on 4 Dec 2026: a tap sounds the target's written pitches and a stray tap is silent; an any-key pass satisfies the
  clean-pass gate and grow the loop (it is judged on timing, which is what they check) but **never raises a hard bit's
  best speed**, overall or per hand, or bests would stop meaning "I played the notes". No keyboard shortcut.
  - `RhythmSession.setAnyPitch(true)` changes `press` (now `judge`, which also returns the target): the closest target
    in the window that still has an unjudged pitch takes the tap, whatever key it was, and every unjudged pitch of that
    target is recorded with the one grade and offset, each against its written note (so heat sees the right hand and
    bar). The timing bias counts the tap once, on the target's first pitch, so a chord is not weighted by its size
    and the eight-hit minimum means eight taps (4 Dec 2026). No such target: `wrong`, with no target. Because a hit judges every pitch, the second of two
    quick taps cannot hit the same target.
  - The hook (`use-wait-for-me.ts`) sounds the target's pitches instead of the key pressed (`tapped` maps a key to the
    pitches it started, so key up releases those), only while the player is judging; a key pressed while nothing plays
    sounds as itself. `deliverDueBeforeJudging()` still runs before every judged press.
  - A `PassRecord` carries `anyKey` (true when any tap in the pass was judged on any key, or the mode was on when it
    closed), and `raisesBest(pass)` is false for it. `PlayAlong` keeps the verdict of the last wrap in a ref set by
    `onPass` (before the pass listener runs, as for the clean gate) and the listener skips the best-speed write.
  - The checkbox reads "👆 Any key counts". It sits at the end of the Rhythm status line, which at 1440 px still has
    about half its width free with it (screenshot, 4 Dec 2026), so it adds no row above the falling notes.
- **From memory in Wait for me** (4 Dec 2026): a checkbox on the Wait line (`PlayAlongPrefs.fromMemory`, off to
  start with, per file and person) hides the notes you have yet to play so you recall them. Dewi approved these
  decisions on 4 Dec 2026: only the stave strip is covered (the PDF is not, and the Wait line says so in Both and
  Score); a target is shown after 4 seconds held at it (fixed, not a setting) or a wrong key, and either means "not
  recalled", counted per target with a chord once; no keyboard shortcut; Rhythm does not offer it (the notes there fall
  on their own, so there is nothing to recall). The pass is not made clean by a shown target, and its bar turns hot.
  - `WaitSession.setMemory(on)` and the pure state it adds: the reveal is latched per target (`revealedTarget`, cleared
    by `jumpTo`, `reset`, a new target and a loop wrap), time held counts the waiting already done at the target plus
    the current stretch, so it adds up across a pause, and `view()` returns `expected` empty until the target is
    revealed, plus `concealFrom` (the current target's time, or the next target's once shown) and `revealed`. The hook
    ticks the session every 500 ms while waiting so the reveal is not left to a key press. `complete()` adds the target
    to `memoryTargets` and, when it was played clean and never shown, to `recalled`; the judgement carries `revealed`,
    which `barBadness` and `check()` already treated as not clean.
  - What is hidden is one predicate, `concealedFrom(from, mine)` (a note of yours that starts at or after `from`),
    given to `drawFalling` as `FallingView.concealed` plus `concealFrom` for the chord names. `drawFalling` skips those
    notes (blocks, tails, names, fingering, joins, lit keys, picking via `noteAt`) and counts them in
    `FallingDrawn.concealed`. The hand layers of the sides you play (`playerSides`) are dropped while it applies.
  - `Notation` takes `covered` and draws an absolutely positioned banner (`notation-memory-cover`) over its frame, so the
    strip keeps the height it had and the bars and zoom control do not move; not while drawing.
  - Layout: the checkbox is on the existing Wait line, and the PDF line only appears while the box is ticked, so the
    falling canvas does not move for anyone who has not turned it on (the bar-edge and falling-draw e2e specs depend on
    where it sits at 1440 x 900).
  - Logged: `dewidebug from memory` (on or off), `dewidebug from memory reveal` (target time, why, held ms) and
    `dewidebug play-along from memory chosen`.
- **Microphone as a fourth source** (4 Dec 2026): a `🎤 Microphone` button in the Wait for me bar listens through the
  computer's microphone, so single-note lines can be played on a real guitar or piano. Dewi approved these defaults on
  4 Dec 2026: it is for **Wait for me only** (in Rhythm the button is disabled with a tip, because pitch detection
  is 60 to 120 ms late and cannot be graded in time), the **octave does not matter**, and **any one note of a chord
  completes it**. It is a source like the others, not a mode, and it is never on by itself: turning it on is a click
  (the browser then asks for permission), nothing is saved, and a reload starts with it off.
  - **One pipeline, two users.** `tuner/pitch-stream.ts` (`openPitchStream(label, { onFrame(hz, clarity, level),
onState })`, returning a close function) owns the `getUserMedia` constraints (echo cancelling, noise suppression
    and gain control off), the analyser, the pitchy detector, the two-full-window warm-up and the guard that releases
    a microphone that opens after it was closed. `useTuner` keeps its own smoothing and start guard on top of it;
    `MicKeyInput` keeps note tracking. `onFrame` is called every animation frame with the raw reading, so a consumer
    can count weak frames; `isUsablePitch` is the tuner's test (clarity 0.9, 40 to 1400 Hz).
  - **Notes from frames** (`MicNoteTracker`, pure, `music/mic-key-input.ts`). A note starts when the same rounded MIDI
    note is read on two frames running with clarity of at least 0.9, a level (RMS) above 0.01 and a pitch in range,
    and it is either not the note already sounding or the level dipped under 70% of its peak and rose again by 40%
    (a repeated note). A different note takes over once it has been seen twice, ending the old one first. A note ends
    after three weak frames running (unclear, quiet or out of range). The thresholds are named constants (`MIC_*`)
    chosen by reasoning, not by trying a real guitar; a repeated note that never dips under 70% of its peak is not
    heard as a new one.
  - **Same seam.** `MicKeyInput` implements `KeyInput` with a new `KeySource` `'mic'`, and `use-wait-for-me.ts` starts
    it while the button is on and Wait for me is on, and handles its events in the one `onKey`. **A mic event never
    sounds the piano** (`player.keyDown` is not called: you hear your own instrument, and the samples would feed back
    into the microphone); the hook tracks which pitches it did sound, so a key released last by the microphone cannot
    leave another source's note stuck. The key it reports does light on the on-screen keys.
  - **Octave and chords.** At note start the heard note is reported as the wanted pitch with the same note name
    (`pitchAs`, nearest octave, the lower on a tie) among the current target's pitches (`WaitSession.wanted()`); a note
    whose name is not wanted is reported as itself and counts as a wrong note. While the microphone is on the hook sets
    `WaitSession.setNeed('any')`, so one pitch completes a chord (the card still counts all of the chord's notes);
    off, or when it is released, the need goes back to `'all'` for every source.
  - **Judged as always.** Only while the transport is held at a target or inside the early window; a note heard
    while paused or counting in is logged and not judged.
  - **Released at once** by the button, by leaving Wait for me (a choice of Rhythm or switching the mode off) and by
    leaving the page. Choosing Rhythm also clears the request, so going back to Wait for me does not turn the
    microphone on again.
  - **Where the button is.** Beside the MIDI status in the Wait for me and Rhythm bars, so in Both and Notes and with
    Fewer controls; with neither mode on there is no bar and so no button. A status next to it reads
    `⏳ Asking for the microphone…`, `✅ Listening · A2` (the note heard) or `❌ Microphone unavailable: …` (the
    tuner's string); its tip recommends headphones, because speakers playing the piano sound would be heard by the
    microphone. No shortcut.
  - Logged: `dewidebug mic source` (`asking`, `listening`, `unavailable`), `dewidebug mic note` (MIDI note, Hz, clarity,
    level and the pitch it counted as, once per note and not per frame) and `dewidebug mic released` (why). The
    stream's own lines are `dewidebug mic source listening` and the like, and the tuner's keep their `tuner` names.
  - Privacy: `public/privacy.html` says the sound is processed on the device and never recorded, saved or sent.
  - Limits: single notes only (pitch detection is monophonic, so a strummed chord is not heard as its notes), and a
    test tone proves the plumbing rather than the detection: **check with a real guitar** before relying on it.
