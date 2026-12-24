---
title: PDF hard spots, a bookmark with a target tempo that feeds Practise today
status: accepted
date: 2026-12-09
updated: 2026-12-24
---

# 0038 · PDF hard spots: a bookmark with a target tempo, in Practise today

## Context

Practise today (ADR 0025) only knew Play-along hard bits, and those need a MuseScore, MusicXML or MIDI file. A
hard spot on a plain PDF score had no way in. A PDF has no bars the app can play, so the unit of progress is a
tempo, the way the practice log already counts it (BPM), not a percentage of a performance. Score bookmarks
already mark a place on a PDF page, so they are the anchor. Dewi approved the idea on 9 Dec 2026 and the default
that **only a bookmark that has been given a tempo feeds Practise today**; plain bookmarks stay navigation marks.

## Decision

1. **A hard spot is a bookmark with a `targetBpm`.** `Bookmark` (`packages/shared/src/schemas.ts`) gains three
   optional fields, all whole BPM from 20 to 400 like `Piece.targetBpm`: `targetBpm` (the tempo being aimed for,
   shared by everyone), `bestBpm` (the owner's, or the sole user's, best) and `best` (everyone else's, keyed by
   `PersonKey`). This is the per-person shape of a hard bit's best speed (ADR 0019). Old `piece.json` files parse
   unchanged and a bookmark with none of the fields is exactly what it was. `BookmarkMark` is the plain shape
   (`id`, `name`, `score`, `page`, `y`) that `POST /api/pieces/:id/bookmarks` accepts (it first said
   `PiecePatch.bookmarks`; see decision 8), so a device can never write a tempo through it.
2. **Tempo is written by two raise-only routes, not by the whole list.** `PUT /api/pieces/:id/bookmarks/:bookmark/target`
   (`{ targetBpm }`, `null` makes it a plain bookmark again and keeps the bests) and `.../best` (`{ bpm }`, kept only
   when faster than the asker's own best, refused with 422 when the bookmark has no target). Both run under the piece
   lock, say what changed in the commit message (`Hard spot 'Bars 17-32' up to 60 bpm for wife in 'Etude'`), do not
   touch `updatedAt` (as for a hard bit), and return the piece as that person sees it. (This decision first said
   `updatePiece` re-attached the stored tempo fields when a device saved the whole bookmark list, with
   `keepBookmarkTempos`; the whole list is gone, decision 8, and so is that function.)
3. **Each person sees their own best.** Every route that returns a piece goes through `pieceFor(person, piece)`,
   which gives each bookmark the asker's best as `bestBpm` and drops the `best` map, the same filtering as
   `hardBitsFor`. The static build (ADR 0031) runs the same `CoreRepo` as the sole user and has both methods.
4. **Practise today carries the spots.** `TodayPiece.spots` (default `[]`, so an older server's answer still parses)
   holds `{ file, id, name, page, targetBpm, bestBpm }` for the asker. A piece with a spot is listed even when it is
   neither pinned nor has a hard bit. `rankToday` treats a spot **exactly as a hard bit**: `spotSpeed` is
   `bestBpm / targetBpm` and replaces the best speed in the one `rate` function, so the 90% line, the 7-day
   comeback, the one-day rest, the score, the two-per-piece cap, the five in all and "a pinned piece is not listed
   beside its own item" all apply unchanged and are not forked. The "tried" and "done today" stamps use the same key
   `<piece>/<file>/<bookmark>` (the file is the PDF, so a spot and a bit can never collide).
5. **A line reads like a hard bit's** (`strings.library.today.bit`): `📌 ‘Bars 17-32’ in Etude: best 60 of 100 bpm,
last tried 3 days ago`, or `no best tempo yet, aiming for 100 bpm`. It links to
   `/piece/<id>?spot=<bookmark>&file=<pdf>`. `PiecePage` reads the two parameters once, shows the **Score** view on
   that PDF, opens the score at the bookmark (`initialPosition`) and then replaces the URL with the plain piece address,
   saving the score and the view, as for a linked bit. It does not touch the metronome.
6. **The controls sit in the jump bar, below the score, and only react to a click.** A plain bookmark gets
   `🎯 Make a hard spot` (a prompt for the target, prefilled with the piece's target tempo or the metronome's);
   a hard spot shows `🔥 name: best of target bpm` (a jump button), `🎯 Target tempo` (change it, or leave it empty
   to make it plain again) and `📈 I managed…` (a prompt prefilled with the metronome's bpm). Each save shows
   `⏳ Saving`, then `✅ Saved` or `❌ Could not save … : reason` beside the buttons; a tempo that is not 20 to 400
   says so and saves nothing (11 Dec 2026: the piece's own 🎯 Target tempo box shares that check, `parseSpotTempo`, and
   its message, `strings.piece.tempoInvalid`, which used to ignore such a tempo without a word), and so does one that is
   not faster than the best
   (`⚠️ Not faster than your best of 90 bpm, so “…” is unchanged`): nothing is sent and the spot is not stamped as
   tried. **The jump bar's height never changes.** It was a wrapping row, so the status, or the two buttons a bookmark
   gains when it becomes a hard spot, could add a line, shrink the score frame and make Page layout refit every page
   (this ADR first said "nothing appears above the score, so Page layout is not refitted", which was true of the
   position but not of the height). It is now one line that scrolls sideways (`overflow-x` with the scrollbar
   hidden, a mouse wheel with Shift, a trackpad or touch scrolls it), and the status and the buttons widen the line
   instead of adding one.
   **Deleting a hard spot asks first** (`🗑️ Delete the hard spot “…”?`, only for a bookmark with a target or a best:
   it removes the target and every person's best), and **removing a PDF says how many hard spots go with it.**
7. **Recording a tempo does not touch the practice log.** `📈 I managed…` stamps the spot as tried (so it rests for a
   day) and raises its best, nothing more. The app does not know how long the spot was practised for, so a session would
   put invented minutes into the log's totals; only real, timed practice is logged. The spot's own "last tried" stamp is
   what Practise today uses, so "last practised" and the streak are unchanged by it (Dewi's decision, 9 Dec 2026).

8. **Bookmarks are added and removed one at a time (11 Dec 2026).** A bookmark used to be saved as the whole list
   (`PATCH /api/pieces/:id` with `bookmarks`), the same flaw ADR 0019 records for hard bits: a stale device dropped a
   bookmark another device had added, or brought back one that had been deleted. The whole list is no longer a piece
   patch (`PiecePatch` has no `bookmarks`; sending one is a 400) and nothing in the app needs it. A browser tab still
   open from before that change does send the list. It is refused whole and nothing stored is touched; that tab shows
   the red "not saved" pill and reloads the piece as it is stored, and a reload of the page brings the new app (checked
   24 Dec 2026). Merging the old list was the other choice, but a list cannot say whether a missing bookmark was
   deleted or never seen. The routes, in both
   back ends through the one `CoreRepo`: `POST /api/pieces/:id/bookmarks` (body `BookmarkMark`) adds one, and a body
   whose id exists **updates that bookmark's name, score, page and position** and keeps its tempo fields, so adding an
   id twice never duplicates it; `DELETE /api/pieces/:id/bookmarks/:bookmark` removes one by id, and removing one that
   is already gone is an answer, not an error, and writes nothing. Both run under the piece lock on a fresh read of
   `piece.json` (ADR 0031 decision 8), return the piece as the asker sees it, and bump `updatedAt` as the list did. A
   bookmark on a score the piece does not have is refused with 422 (the list never checked). The ✕ asks first only for
   a hard spot, as before, and the jump bar shows `⏳`, then `✅` or `❌` for an add or a remove, as it does for a tempo.
   The target and best routes (decision 2) were already per bookmark. There is no route to rename or move a bookmark:
   no screen does either, and the add of an existing id is the way if one ever does.

## Consequences

- A plain bookmark is unchanged: it never appears in Practise today, and deleting a bookmark or its PDF drops the spot
  (both now ask first, as above).
- A spot's best is a tempo, so it is not comparable to a hard bit's percentage; each is ranked against its own target.
- A recorded tempo is not in the practice log, so the BPM chart does not show a spot's progress; the chip shows it.
- Another person's tries are not seen: stamps are per person with the resume state (ADR 0010), as are the bests.
- Where a bookmark is on the PDF is not a bar: a spot can be on a page, not a loopable range. Play-along hard bits
  remain the tool for a MuseScore file.

## Update, 12 Dec 2026: a tempo ladder

A hard spot gained a **🪜 Ladder** that climbs the metronome from under the best to the target and offers to record the
tempo reached through decision 2's raise-only route. See [ADR 0044](0044-tempo-ladder-for-hard-spots.md).
