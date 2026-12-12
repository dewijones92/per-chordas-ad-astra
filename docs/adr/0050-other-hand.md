---
title: Other hand: a picked note, or its chord, moved to the other hand and kept per piece
status: accepted
date: 2026-12-12
updated: 2026-12-12
---

# 0050 · Other hand

## Context

Dewi, 12 Dec 2026, on the piano side of the app: "It would be good if I could change which hand is supposed to play."
ADR 0018 ends with that as a known gap: the split is a heuristic and "nothing yet lets you move one note to the other
hand". He chose the shape: pick a note (the click on a falling note or on the stave that already picks it for
fingering), then **🔁 Other hand** moves that note to the other hand, and a second button moves its **chord**, every
note struck at the same moment that is in the same hand as the picked one. Saved per piece.

The decisions below were made by Claude, not asked of Dewi, under his standing instruction to use sensible decisions;
change any of them if they are wrong.

## Decision

1. **Shared, per piece and music file, written in the data repo.** `hands.json` in the piece's folder holds
   `{ files: { <file>: { <note key>: 'right' | 'left' } } }`, keyed by the written note exactly as fingering is
   (`s<staff>m<measure>t<tick>p<pitch>`, `noteKey`). Which hand a note belongs to is a fact about the arrangement, not
   about who plays it, so both people see the same split and it is not resume state (ADR 0010, 0013). One key covers
   every pass of a repeated bar. A note with no entry has no override: the app's own answer stands.
2. **One per-note overlay, two uses.** Fingering (ADR 0021) already was this: a document of `files -> note key ->
   value`, one `CoreRepo` write that reads fresh under the piece lock and changes only the notes named, a route per
   file, a prune when the music file is removed, and a client tracker that keeps the last confirmed state. Hands were
   not given a second copy; the pieces were generalised:
   - `noteOverlay(valueSchema)` and `fileNoteOverlay(valueSchema)` in `packages/shared/src/schemas.ts` build both
     documents (`Fingering` is `noteOverlay(FingerText)`, `HandMoves` is `noteOverlay(NoteHand)`), so a fingering file
     saved before this change parses unchanged.
   - `applyNoteEdits` (`packages/shared/src/note-overlay.ts`) applies a list of edits (`null` clears) to one file's
     notes and says how many really changed. The server and the optimistic update on the screen both use it.
   - `CoreRepo.changeNoteOverlay`, `readNoteOverlay` and `dropNoteOverlay` do the locked read-modify-write, the read
     and the prune for both files; `putFinger` and `putHands` are thin callers. Removing a music file drops its
     fingering and its hand moves through the same call.
   - `NoteOverlaySaves` (`apps/web/src/music/finger-saves.ts`, which still holds it) is the confirmed-state tracker
     for both. Its file keeps the old name because the rename would be a file move.
   The wire shapes were kept: `PUT /pieces/:id/fingering/:file` still takes `{ note, finger, label }`;
   `PUT /pieces/:id/hands/:file` takes `{ notes: [{ note, hand | null }], label }` (1 to 40 notes). `GET
   /pieces/:id/hands` and `getHands`/`putHands` on the client and the static back end mirror fingering's.
   One behaviour changed for fingering too: a save that changes nothing (the same finger again, clearing a note that
   has none) now writes and commits nothing; it used to write the same bytes and mark the repo dirty.
3. **A chord is one request and one commit.** The chord move sends every note of the chord in one `PUT`, never the whole
   document; the commit names it: `Left hand for the chord with B4 in bar 5 of 'Nocturne' (a.mscz)`, or for one note
   `Left hand for B4 in bar 5 of 'Nocturne' (a.mscz)`; clearing says `Auto hand for ...`. A chord is the written notes
   with the same bar and tick that are, at that moment, in the same hand as the picked note (so notes already moved
   leave the chord). Notes that are not played (a ✂️ thinned octave) are never part of it.
4. **Going back.** **↩️ Auto hand** appears on a note that has an override and clears it; **↩️ Auto chord** appears on a
   chord where some note has one and clears only those, so the notes that follow the app are not written. Setting a note
   to the hand the app would have chosen anyway still stores an override; Auto hand is how to give it back.
5. **The override is the one insertion point.** The picked note's hand reaches everything that reads a hand through the
   two places that make `Lanes` (`apps/web/src/music/hands.ts`):
   - **Split for piano:** `assignHands(notes, keyUp, pins)` takes the pins as fixed. For each moment it tries the same
     cuts as before (the lowest k notes to the left hand), but a pinned note is forced to its hand in every cut, and
     identical results are dropped, so its neighbours are split again around it and the later moments see the new held
     notes. A pin may cross the hands; the overlap cost then applies to every candidate alike. With no pins the cuts, their
     order and so the result are exactly the old ones. Pins on notes that are not among the notes split (a thinned octave)
     are ignored, and such a note stays in no hand. The grand staff, the colours, hide and mute, "I play", Wait for me
     and Rhythm's "mine", the fingering guess, chord names and the hand layers all read the resulting map, so they follow.
   - **As written:** `partLanes(perf, pins)` puts a pinned note in the lane whose role is its hand, where the score
     has one (a piano score's own RH and LH staves); `sideOfNote` answers the pin first, so on parts that are not hands
     (guitar staves) the colour and mute stay with the staff and the side the fingering guess and chord names use changes.
   `pinsFor` turns the saved keys into pins for every playing of a written note, so a repeat is split the same way
   each time.
6. **On screen.** The buttons sit in a bar under the "✋ B4 in bar 1: press 1 to 5…" hint over the falling notes, shown
   whenever a note is picked on either view and that note is played. The bar is laid over the notes (absolute, like the
   hint), so nothing above them moves. It names the note's hand now (🫱 Right hand, 🫲 Left hand, the existing names),
   and a move shows at once, then `⏳ Saving the hand…`, then `✅ Hand saved` or `❌ Could not save the hand: <why>`; the
   save also feeds the sync pill (`hand moves`). `NoteOverlaySaves` keeps the last confirmed hands, so a failed save puts
   the screen back to them and reloads, and replies are applied in request order. The buttons are disabled, with a
   hover text saying why, until the saved hands have loaded. There is no new keyboard shortcut (ADR 0020).

## Consequences

- A guitar piece opened for piano can be corrected a note or a chord at a time where the heuristic chose a hand a pianist
  would not; the rest of the split adjusts around each correction rather than being flipped afterwards.
- Fingering saves were not changed in shape; they now share the code that decides what a save writes.
- Removing a music file drops its hand moves with its fingering. The removal confirmation does not name them yet
  (`docs/todos/_index.md`).
- If the music file is replaced by another edition, keys that match no note are simply unused, as for fingering.
- A hands load that fails leaves the buttons disabled with the tooltip, and the split is the app's own; it is logged as
  for fingering, not shown on screen.
