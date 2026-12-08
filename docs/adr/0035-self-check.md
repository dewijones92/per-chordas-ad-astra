---
title: Self-check, a third judged mode for playing without a keyboard
status: accepted
date: 2026-12-08
updated: 2026-12-08
---

# 0035 · Self-check, a third judged mode for playing without a keyboard

## Context

The clean-pass gate, clean-only Grow the loop, a hard bit's best speed and Trouble spots (ADR 0032) all hang on a
`PassRecord`, and only Rhythm and Wait for me produce one, so all of them need a MIDI keyboard. Dewi plays an acoustic
instrument, and the app cannot hear whether a note was right. His idea, approved 8 Dec 2026: **tap when it went wrong;
silence means clean.**

## Decision

- **A third `PlayMode`, `selfcheck`**, stored per person per file like the other two (`prefs.playMode`), exclusive with
  them. The music keeps moving, the app plays every part (no lane is "yours"), nothing is waited for, and the computer
  keys are not a piano. The transport is never paused, so loop ribbons and a hard bit's best speed count its whole
  passes as they do with no mode on.
- **A pass is a `PassRecord` like Rhythm's** (`self-check.ts`, `SelfCheckSession`), built when the pass closes (a loop
  wrap, the end of the piece, or a seek that leaves marks behind): **one judgement per bar the pass covered**, `perfect`
  for an unmarked bar and `wrong` for a marked one, at the bar's start (or the pass's start for the first, partial
  bar). One judgement per bar, not per note, is what lets every existing consumer work unchanged: `barBadness` and
  `nextHeat` give every played bar a play and only the marked ones heat, and `worstRun` and Save the worst bars follow.
  The record carries `selfCheck: true`.
- **Clean is strict.** With `selfCheck` set, `passAccuracy` is 0 when any bar is marked and 1 otherwise, so one mark in
  a twenty-bar loop is still not clean at the gate's default 90%. The gate's percent therefore does not apply; its tip
  says so. `isClean` needs at least one judgement, which a pass of at least one bar always has. A loop with no notes
  returns `empty` from `targetsBetween` and the gate stays out of it, as in Rhythm.
- **Which bar a mark blames.** A press happens about 0.3 s after the slip (`REACTION_SECONDS`, real time, so
  `0.3 × speed` of music), so the mark is moved back that far, never before the start of the pass. A mark is never
  moved into the previous pass: by the time the player reacts to a slip near the end of a loop, the wrap has already
  planned the next speed and settled the pass (the gate decides up to 0.15 s before the wrap), so crediting it back would
  mean un-advancing a speed and a hard bit's best that had already moved. A mark in the first moments after a wrap
  therefore counts against the first bar of the **new** pass. This is a known imprecision, chosen over rewriting a
  settled pass, and is logged with the pass, the bar and the offset it used.
- **Trouble spots: the bar at the mark** (recommended over "the whole pass is bad", which would heat every bar of a
  long loop for one slip, and over "bar at the press", which blames the bar after the slip). Several marks in one bar are
  one bad bar; the bar has one play for the pass either way.
- **Two ways to mark, and a visible verdict.** The key is **`;`**, the one genuinely free key: all 26 letters are
  taken (shortcuts, drawing tools and the computer piano between them), Backspace, Delete, Enter and Escape belong to
  fingering, `0`-`5` are fingers, and X moves the piano octave while a take is armed. `;` is in the one shortcut table
  (ADR 0020, `selfCheckWrong`), is ignored in text boxes, with Ctrl/Cmd/Alt and while Self-check is off, and a unit
  test keeps it off the piano letters, the drawing tools and the finger keys. The button is **❌ It went wrong** in the
  Self-check panel. The panel also shows the marks in the pass playing now and the verdict of the last pass (`✅` or
  `❌ n marked`), where Rhythm and Wait for me show theirs; it replaces the mode's panel in the row that already
  exists, so nothing appears above the score that Rhythm would not.
- **The toggle is a button, `✋ Self-check`, beside Rhythm in the first control row**, which already holds room for the
  take status (a longer string than this label) at 1440 px; an e2e test pins the row's height with the mode off, on and
  playing, as the take test does.
- **The gate speaks about marks, not scores:** `⏸️ Not a clean pass: staying at 60%` and `⏪ Not a clean pass: back to
55%`.

## Consequences

- `PlayMode` gains a value; saved files with `playMode: null` read as before. The hook `useWaitForMe` owns the
  third session, and its probe (`passProbe`, was `rhythmProbe`) picks the session by mode.
- Unit tests cover the pass record (bar slicing, reaction offset at two speeds, clamping, several marks, a seek, the end
  of the piece), heat, and the clean gate with a self-check probe (advance, hold, step back, a late mark spoiling a pass
  the gate called clean). An e2e flow plays a loop, marks one pass with the key and one with the button, and checks the
  speed, best speed, heat and verdict; another checks exclusivity, persistence, the row height and that `;` does nothing
  with the mode off.
- Not done, on purpose: crediting a late mark back to the pass it describes (see above), per-note marks, and hearing the
  instrument.
