---
title: Performance files (how the app plays a version without a recording)
status: shipped
updated: 2026-12-29
---

# Performance files

A performance file is like the paper roll of a self-playing piano. It does not hold sound. It holds a list: which key goes down, when, how
hard, and when it is let go. The app reads the list and plays it on its own piano. Why it works this way is in
[ADR 0062](../adr/0062-the-app-plays-every-version-live.md).

## What is in one

It is a JSON file in the piece's `music` folder, named by `performance` on the version's line in `piece.json`. Its shape is
`PerformanceFile` in `packages/shared/src/performance-file.ts`.

| Field     | What it says                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------- |
| `format`  | Always `pcaa-performance`                                                                                     |
| `version` | Always `1`                                                                                                    |
| `title`   | The name of the music                                                                                         |
| `origin`  | `original`: taken from how somebody played it. `from-score`: worked out from the written notes                |
| `piano`   | Always `salamander-v3`, the piano the app has                                                                 |
| `seconds` | How long it lasts, with the last notes fading                                                                 |
| `room`    | How much of the room you hear, 0 to 1                                                                         |
| `level`   | One number everything is multiplied by, so all versions are about as loud                                     |
| `limiter` | Points `[second, how loud]` that turn the loudest moments down a little. A straight line runs between points  |
| `columns` | Always `start`, `end`, `pitch`, `velocity`: what the four numbers of a note mean                              |
| `notes`   | One line for each key press: starts at, ends at (in seconds), which key (60 is middle C), how hard (0 to 127) |

The pedal is already worked in: a note held by the pedal has a later end. Starts are rounded to the 44,100 steps in a second that the
sound is made in.

The piano samples are mono and play at full strength on both sides, and `level` counts on that. A program that turns mono into stereo
may make each side quieter by the square root of two; its level is then that much too high.

The limiter's points fit the key the music was written in. In another key the notes can add up to more: of 10 versions
measured in a moved key, 7 went over, up to 1.33. So in another key the app follows the same points at 0.8 of their level, a little softer
all the way through. The last thing the sound passes is a ceiling: nothing changes up to 0.95, and above that it bends and never passes 1 (`ceiling.ts`). Music played straight from the score passes the same ceiling.

## Where you hear it

- **🎧 Listen** plays the list as it is, in the key the version is set to, and its card says which kind it is: 🎯 every note exactly as
  recorded, 🎼 a performance made from the written notes, or 🎹 played straight from the score when there is no list.
- **Play-along** with 🧑‍🎹 Like a person takes the loudness, the ringing and the small time differences from it, and keeps the
  score's own time ([Play-along](play-along.md)).
- If the sound stuttered while a version played, its card says how often, in browsers that count it (`stutter.ts`).
- A file that cannot be read is no error for the reader. The score is played instead, and a `dewidebug` line says why.

Files: `packages/shared/src/performance-file.ts`, `apps/web/src/music/performance-file.ts` (reads and renders), `piano-graph.ts` and
`sound-desk.ts` (the sound), `gain-line.ts` (levels that glide), `ceiling.ts`, `match-performance.ts` (the score's notes and the list's), `listen.ts`,
`apps/web/public/piano/levels.json` and `room.wav`.

Tests: `apps/web/test/performance-file.test.ts`, `piano-graph.test.ts`, `gain-line.test.ts`, `ceiling.test.ts`, `stutter.test.tsx`,
`listen.test.ts`, `like-a-person.test.ts`,
`e2e/exact-sound.spec.ts` and `e2e/versions.spec.ts`. The two files in `packages/fixtures/audio` are invented music and its recording.
