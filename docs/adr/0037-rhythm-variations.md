---
title: Rhythm variations, a time-warp over the played notes inside each beat
status: accepted
date: 2026-12-09
updated: 2026-12-09
---

# 0037 · Rhythm variations, a time-warp over the played notes inside each beat

## Context

A standard guitar-practice technique for a fast run is to play it in other rhythms: pairs of equal notes become long
then short, or short then long, so the fingers cannot run on habit and the hard transitions are each faced slowly.
Dewi approved building it into Play-along. Play-along already has one performance (`Performance`, notes in seconds)
that the falling notes, the player, the notation highlight and the three judged modes all read, and a set of things
that are written, not played: the bar strip, loops, hard bits, ribbons and the bar verdicts.

## Decision

1. **The variation is a pure time-warp over the performance's notes, in `music/rhythm-variation.ts`.** `varyRhythm(perf,
variation)` returns a new `Performance` whose `notes` are re-timed and whose `bars`, `clicks` and `duration` are the
   same objects, cached per performance and variation. `Off` returns the performance itself, so nothing changes by
   default and object identity is kept. The warp is piecewise linear and fixes every beat start and end, so bar
   lines, beat lines, loops and the bar strip cannot move and a pass still covers the same written bars.
2. **Which notes pair.** In each beat the distinct onsets are taken in order (a chord is one onset; grace notes are
   not onsets). Walking from the first, two neighbouring onsets `a`, `b` with `c` the next onset or the beat end form a
   pair when the slots are equal (`b - a` and `c - b` within 3%), the span `c - a` is a binary share of the beat (the
   beat, a half, a quarter or an eighth; in a compound beat a third, a sixth or a twelfth) and `a` sits on a multiple of
   that span from the beat start. A refused onset is skipped and the walk continues at the next, so an odd note out
   costs only itself. Long-short moves `b` to `a + 0.75 (c - a)`, short-long to `a + 0.25 (c - a)`. Every note's start
   and end goes through the warp, so a held bass note or a note tied over the beat line keeps its end, and a note
   shortened below 30 ms is held at 30 ms.
3. **Unpaired notes are left exactly as written**, never nudged: an odd note out, unequal neighbours (a dotted eighth
   and a sixteenth), triplets and any other tuplet (the span is two thirds of the beat), eighths in a compound beat,
   and anything that would straddle a beat. Each build logs how many pairs and why the rest were refused
   (`unequal slots`, `not a binary share of the beat`, `off the beat grid`).
4. **One swap point.** `PlayAlong` keeps the written performance for the player, the notation, the bar strip and the
   exports, and uses the varied one for everything that depends on the notes (falling notes, hands, lanes, chord names,
   fingering, and the Wait for me, Rhythm and Self-check sessions). `PianoPlayer.setNotes` hands the varied notes to
   the running transport (a seek to the current position when playing) so the player is not rebuilt, since disposing
   a player stops playback without telling React. The notation highlight asks for `unwarp(position)`, which is the
   written position, so it lands on the note that is sounding.
5. **A pass played with a variation on never raises a hard bit's best speed** (Dewi's decision, 9 Dec 2026, the
   default offered with the idea). Best speeds are comparable only for the music as written. The flag is the same
   shape as the any-key exclusion (`raisesBest`): set when a variation is turned on, cleared only when it is off and the
   music is paused, read at the pass listener, which logs why the best was not raised. Loop ribbons still count the
   pass, and the clean gate and the speed-up ramp may advance on it, because a clean varied pass is still practice. The
   hard-bit chip has a tooltip and `data-varied`, and a short note beside the control says the same.
6. **Per person and per file.** `rhythmVariation` (`off`, `longShort`, `shortLong`; older saved settings read as Off)
   is a play-along preference beside the other toggles, in `packages/shared/src/prefs.ts`.
7. **A select in the hard-bits row, no key.** The row is short (a label, a few chips and three buttons), so a compact
   `<select>` there adds no line at 1440x900; the loop row is nearly full and would wrap, which moves the falling
   notes the e2e tests point at. Under Fewer controls it is hidden with the row. Every letter in the shortcut table is
   taken (ADR 0020), so there is no key.

## Consequences

- The sound, the falling notes and the judged modes agree because they read one performance. The hand split and
  lanes are computed on the varied notes, so a hand assignment that depends on timing could in principle differ from
  the written one, as it does for the written one when the file changes.
- A MIDI take recorded in one rhythm and shown against another sits against the other timeline; takes are in memory
  only (ADR 0033) and the practice log is unaffected.
- A beat that the rules refuse is silently unchanged, so a passage of triplets or dotted rhythms shows no variation. The
  log and `data-pairs` on the control say how many pairs were found.
- Not done: three-note groups (triplets) and other shapes such as a dotted rhythm in every pair; the rules are fixed
  shares of 3/4 and 1/4.
