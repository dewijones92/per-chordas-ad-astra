---
title: One item at a time: a change to one setlist entry or one loop is sent as that change
status: accepted
date: 2026-12-11
updated: 2026-12-24
---

# 0041 · One item at a time

## Context

ADR 0019 (hard bits), ADR 0030 (drawings) and ADR 0038 decision 8 (bookmarks) each replaced a whole-document save with a
change to one thing, because a device that saves a list it loaded earlier drops what another device added since and
brings back what was deleted. `docs/spec.md` lists "saved per item" among the behaviours that must never break. A
review on 11 Dec 2026 found two more whole-document saves: ticking a setlist on a piece page sent the whole
`setlists.json` built from the state loaded when the page opened, with no failure handling, and the looper sent a
track's whole loop list.

## Decision

1. **A setlist entry is added and removed on its own.** `POST /api/setlists/:setlist/pieces` (body `{ pieceId }`,
   `SetlistPieceAdd`) appends a piece to the end of that setlist; `DELETE /api/setlists/:setlist/pieces/:id` removes it.
   Both answer with the whole `Setlists` document as the server now holds it. Each is one `CoreRepo` call under the
   `setlists` lock, on a fresh read (ADR 0031 decision 8), so the Pi and the browser-only and Google Drive back ends
   behave alike. Adding a piece already there, or removing one that is not, is an answer and writes nothing. A piece
   that does not exist is refused with 422 (the whole-document save checked the same), a setlist that is not there with
   404 on an add and a quiet answer on a remove. The commit says what happened: `Add 'Etude' to setlist 'Warm-ups'`.
2. **Creating, renaming, deleting and reordering setlists stay whole-document saves** (`PUT /api/setlists`). They are
   about the setlists themselves, not one membership, and the library is the only screen that does them. Reordering is
   the one that could drop another device's change; it is left as it was, and is the next thing to give a per-item route
   if it ever bites. **Since 24 Dec 2026** (ADR [0057](0057-a-stale-save-is-refused.md)) such a save names the version it
   started from, is refused when the stored setlists are newer, and is then redone on the newest ones, so it no longer
   drops another device's change.
3. **One helper for every screen that changes a membership.** `useSetlistMembership` (`apps/web/src/setlists`) is used
   by the piece page's tick and the library card's remove. It shows the change at once, shows `⏳ Adding to “Warm-ups”…`,
   then `✅`, or on a refusal puts back only that one change (a removal goes back where it was) and shows `❌` with the
   reason, so a second tick made while the first was out is never undone. It does not replace the list with the
   server's answer, for the same reason.

4. **A saved loop is added, replaced and removed by its id.** `POST /api/pieces/:id/loops/:track` (body one `Loop`)
   adds it, or replaces the loop with the same id in place; `DELETE /api/pieces/:id/loops/:track/:loop` removes it.
   Both answer with the whole `Loops` document, run under the piece lock on a fresh read, and bump `updatedAt` as
   before. A loop already saved as it is, or one already gone, writes nothing. A loop that ends at or before its
   start, or sits on a track the piece does not have, is refused with 422, as it was. The commit names the loop:
   `Save loop 'Solo' for 'Etude' (backing.wav)`. The whole-track `PUT /api/pieces/:id/loops/:track` is **removed**: only
   the looper used it, and every save it made was exactly the stale-device flaw above. The looper shows the change at
   once, keeps what it has on success (a second save made meanwhile is not undone by the answer) and, on a refusal,
   shows `❌` and reloads the saved loops.

## Consequences

- A piece page left open for days can tick a setlist without wiping what other devices ticked meanwhile.
- A refused tick is visible and reversed; before, the box stayed ticked and nothing said it had not been saved.
- `PUT /api/setlists` still takes the whole document, for the library's own setlist edits.
- Two devices saving the same loop id last-write-win on that one loop only; ids are made on the device that saves.
