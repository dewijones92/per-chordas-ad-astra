---
title: A take is kept in memory only
status: accepted
date: 2026-12-04
updated: 2026-12-04
---

# 0033 · A take is kept in memory only

## Context

Play-along can record what you play over the piece (`⏺️ Record`) and play it back with the other parts (`🎧 My take`),
showing your notes beside the written ones as teal outlines on the falling notes. The open question was whether a take
should be saved: as a file in the data repo (new schema, API in both back ends, sync, the privacy page) or not at all.

## Decision

- **A take lives in the page only.** One take per piece file, held in `PlayAlong` state. A new recording replaces it;
  reloading, leaving the piece or opening another file loses it. Nothing is written to the data repo, the resume state
  or the browser's storage, and there is no API.
- **The take is dropped, with a `dewidebug take dropped` log line, when the file, the transposition or the applied loop
  changes.** The recording itself may span loop changes (a growing loop changes the loop every pass): the check is made
  on the render after the change, and a take is stamped with the file, transposition and loop at the moment it finished.
- **Notes are stored in song seconds**, `{ pitch, velocity, start, end }`, from `player.position()` at key down and key
  up, so a take is independent of the speed it was played at and replays at the current speed. The pitch is the pitch
  that sounded (a screen, computer or MIDI key, or the written note a tap on any key stood for), so replay and ghosts
  add no transposition of their own. The sustain pedal is ignored; a note ends at its key up, and a key still down when
  recording stops ends there.
- **With a loop only the most recent pass is kept.** The transport reports each wrap; the recorder forgets the earlier
  pass and carries any key still held into the new one, from the loop start.
- **Wait for me does not record** (it stops the music for you, so there is no time to record against). The Record
  button is disabled there with a tip, and `Q`, the one new shortcut, does nothing.
- **Replay is a listening mode.** `PianoPlayer.replayTake` plays the written parts as they are set, plus the take
  through a third `Transport` (the class is generic over `Timed`) that follows the main one's speed and loop. While it
  runs the player ignores its gate, so Rhythm grading, Wait holds, pass records, the clean-pass gate, the best speed of a
  hard bit and the loop's speed-up all stay out of it, and a loop repeats at a fixed speed. Keys pressed are heard but not
  judged and not recorded.

## Consequences

- No data migration, privacy-page change or back-end work. Reloading loses a take; the status line says nothing about
  saving. A saved take is a follow-up in `docs/todos/_index.md`.
- The take's ghosts are drawn only for the span the falling notes show, and `data-ghosts` on the canvas counts the ones
  drawn, not the notes in the take.
- Recording needs the music to be playing (`player.judging`): a key pressed while paused, held by Wait, or during a
  count-in is heard but not recorded.

## Alternatives considered

- **Saving takes to the data repo** (the size M to L the idea's spec priced): rejected for now; the value of one take is
  hearing and seeing what you just played, and a history of takes is a separate feature.
- **Recording in Wait for me:** rejected; there is no common clock to record against.
