---
title: A guitar fretboard under the falling notes, with the file's own positions kept apart from the app's
status: accepted
date: 2026-12-24
updated: 2026-12-24
---

# 0056 · Guitar fretboard

## Context

This is a guitar app, and Play-along showed the notes only on a piano keyboard. The backlog asked for a view that shows where
the sounding notes are on the neck. Dewi approved the idea in December 2026 and left the design open. The choices below are
Claude's.

Some files say where a note is played: MusicXML has `<string>` and `<fret>`, and MuseScore stores both on each note. Most do
not, and one pitch can be played in up to five places.

## Decision

1. **The neck belongs to 🙋 I play on: 🎸 Guitar.** Its toggle, 🎸 Fretboard, is in the 👀 row and is offered only there, on to
   start with and remembered per file. This is the mirror of 🖐️ Show hands, which is only for piano. The neck and the capo hint
   therefore always appear together, and a pianist never meets either. The one new setting is `fretboard` in the
   Play-along preferences, and a file saved without it reads as on.
2. **It shows the notes the keyboard shows.** `drawFalling` returns the notes whose keys it lit, and the neck draws those. Hidden
   parts, muted parts, ringing tails, From memory and the colours follow without a second rule or a second clock.
3. **The file's position wins when it is right.** It is used only if its string and fret give the note that sounds. A red ring means
   the file says so, and a grey dashed ring means the app chose, as with finger numbers (ADR 0021). A line above the neck counts both.
4. **Otherwise the app chooses**, in `fretboard.ts`, which is pure. Each chord gets one note per string within one hand's reach:
   at most four frets from the lowest to the highest pressed one, and at most four fingers, where a barre counts as one. A
   search over the whole piece picks the places that move the hand least, stay low on the neck and let ringing notes ring.
5. **Nothing is left out silently.** A note that is too low, too high (above fret 24) or out of reach is named beside the neck while it
   sounds, and the line above counts them. When a chord is too big an inner note goes first. A ringing note whose
   string or finger is needed again is named as cut short from that moment. Striking the same place again does not cut a
   longer note there: the place stays lit until the last of them ends, with a red ring while any of them has it from the file.
6. **The pitch is the one you hear.** For +1 to +9 the capo is drawn at the fret the capo hint names, and the written shapes stay
   behind it, the file's positions included. Any other transposition has no capo, so every place is worked out again and shown as
   the app's choice.
7. **The tuning is the file's, or standard.** The first part on show that names one decides. Standard comes from the tuner's
   `STANDARD_TUNING`, so there is no second list.
8. **Nothing moves while it plays.** The neck sits under the keyboard at a fixed height. The number of frets (12 or more) and the
   space for unplayable notes are decided once for the piece and the key. Turning the neck on takes room from
   the falling notes, never from the score. If they are already at their smallest because the stave was dragged tall, the
   stave is drawn shorter while the neck is on, but only in 🔼 Fewer controls and 🧘 Distraction-free, where the neck can fit.
   Its saved height stays as it was and comes back with the neck off. The neck goes away in Draw mode, and stays in distraction-free mode because it is music, not a control (ADR 0055).

## Consequences

- A piece played on guitar now opens with the neck on, so its falling notes are shorter than before. One tick gives the
  room back.
- All parts on show share one neck and one tuning. A duet for two guitars asks for notes no single hand can play, and says
  so; hide one part to see the other.
- A capo written in the file is not read. Its positions then do not match the pitch, so the app's own are shown.
- When a MuseScore file has a stave and a linked tab, the tab is skipped as before, and the positions come from the
  stave's notes. MuseScore 1 positions are not read.
- With every settings row open the neck is below the edge of a laptop window, 1440 × 900 included: the falling notes are already at
  their smallest there. 🔼 Fewer controls or 🧘 Distraction-free makes the room, and the toggle's hover text and the ❓ help say so.
- Left-handed necks are not offered.
