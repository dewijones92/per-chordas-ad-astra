---
title: Keep "where you left off" on the Pi, git-ignored, merged newest-wins across devices
status: accepted
date: 2026-10-07
updated: 2026-12-24
---

# 0010 · Resume state lives on the server, outside git

## Context

Dewi said yes to cross-device resume ([0009](0009-resume-state-per-browser.md) kept it per browser).
Writing positions into the data repo would mean a commit for every scroll.

## Decision

- Every device already talks to the one server on the Pi, so the server keeps the state in
  `DATA_DIR/.state/resume.json`. `SyncEngine.init` makes sure the data repo's `.gitignore` lists `.state/`,
  so it is **never committed**.
- `GET`/`PUT /api/resume`. Every entry (last path, score spot per score, chosen score per piece, looper
  per piece, timer per piece) carries an `at` timestamp, and `mergeResume` in `packages/shared` keeps the
  newest entry per key. The same function is used by the server and the browser.
- The browser keeps a local copy for speed, pushes it 1 s after the last change (and with keepalive
  when the page hides), and on start pulls the server copy (waiting at most 1.5 s) before deciding where
  to open.
- **What a component holds at the moment the page closes is written before the push (11 Dec 2026).** The looper's
  playhead and the practice timer's time so far are computed at that moment. `App` registered `flushResume` on
  `pagehide` before the looper and the timer registered theirs, and listeners run in the order they were registered,
  so the keepalive push carried the local copy from before they wrote, and what they wrote then only scheduled a
  debounced push that a closing page never runs. Now `flushResume` first runs every writer registered with
  `onResumeFlush` (the looper and the timer register one in place of their own `pagehide` listeners), then pushes, so
  the order of registration cannot matter and a new component that holds state of this kind registers a writer. It is
  synchronous on purpose: a microtask queued from one `pagehide` listener runs before the next listener, and nothing
  asynchronous survives the page. A writer that throws is logged and the push goes ahead without it. `visibilitychange`
  to hidden is not used: it fires earlier than `pagehide` but is not needed for correctness and would send the push twice.
- **A resume file the server cannot read is moved aside, never written over (11 Dec 2026).** `ResumeStore.get` used to
  catch every read error, log a warning and return an empty state, and the next `merge` then wrote the merged result over
  the unreadable file, so a half-written file, a file of the wrong shape or a momentary I/O error cost the person every
  stored place. Now only a missing file (`ENOENT`) is "nothing saved yet". Any other failure renames the file to
  `<name>.bad-<time>` beside it in `.state` (untouched, byte for byte; `.state` is not in git and the name does not match
  the resume-file pattern, so nothing reads it back), logs an **error** and starts that person fresh. If the rename
  itself fails the error is rethrown and nothing is written, so the original is never lost: the route answers 500 and
  the browser keeps its own copy and tries again. `forgetPiece` reads each person's file the same way, so one bad file
  no longer stops the pruning of everyone after it. The moved-aside files are not cleaned up; a person can restore one by
  renaming it back.
- **A failed push is shown, quietly (11 Dec 2026).** The push goes through `fetch` directly, not `saves.track`, so a
  failure was a console line only and another device would silently not see the place. A failed push (a refusal, or the
  server not reachable) now sets `placeError` in the saves tracker, and the next push that works clears it. The sync pill
  shows the amber `📍 Place not synced` below every real problem, with the reason in the tooltip. It is deliberately not
  the red `Not saved`: nothing the person made is unsaved, the browser still holds the place. It is not run through
  `saves.track` because that would add a `Saving…` flash to every page turn and a red label for a background write. An
  expired sign-in keeps its own handling (`checkAuthResponse` marks it; the push does not also mark the place).
- **The push at page close sends only what changed (12 Dec 2026).** The close-time push is `fetch` with `keepalive`, and
  Chrome refuses a keepalive request whose body is over 64 KiB (a failed fetch, so nothing is sent and nothing is
  logged by the page that is closing). It sent the whole state, so once a person's state had grown past that (opened,
  scores, loopers, tried bits, loop ribbons for every piece ever), nothing written at page close reached the server, and
  the looper's place and the timer above were lost again. The client now keeps `lastConfirmed`, the state the server last
  answered with (the PUT's merged reply, or a pull), and a keepalive push sends `resumeChangesSince(lastConfirmed, local)`
  from `packages/shared`: only the entries whose value differs, a single value (last path, view mode, library sort…) only
  if it differs, and a whole looped or retired-ribbon file only if that file differs. This is safe because the server
  merges: `PUT /api/resume` is `mergeResume(stored, incoming)`, which keeps every stored entry the body lacks, and a unit
  test shows that merging the changes into the state they were taken from gives what merging the whole newer state gives
  (for the looped files and their retirement notes too, so a moved ribbon stays moved). Nothing is lost if the server's
  copy has moved on since `lastConfirmed`: the body carries everything local that differs from the older copy, and the
  merge sorts it out by stamp. If the body is still over `KEEPALIVE_BODY_LIMIT_BYTES` (60,000, under the 64 KiB cap), it
  is sent without keepalive, which is best effort (a closing page may drop it) but never refused outright. With nothing
  confirmed yet (the start-up pull failed or timed out and no push has been answered) the whole state is sent, with the
  same fallback. A debounced push, which a live page can finish, still sends the whole state. Every keepalive push logs
  which it chose and the full and sent sizes. Rejected: raising the cap (it is the browser's), `navigator.sendBeacon`
  (the same 64 KiB quota, and it cannot carry the `x-resume-person` header), and a diff held on the server (the server
  already merges, so the client only has to send less).
- A cleared timer is a stamped tombstone, so clearing on one device clears it everywhere. Nothing is
  written until something actually changes, so merely opening a piece never overwrites a newer spot from
  another device.
- One entry is written on opening: `opened` per piece, used by the library's Recently opened sort and
  Continue row ([0012](0012-library-sort-facts.md)). It has its own key, so it never overwrites a spot.
- Zoom per score, the page layout and the library sort live here too ([0013](0013-where-preferences-live.md)).
- **A deleted piece is forgotten (11 Dec 2026).** Nothing here ever removed a key, so a deleted piece's place stayed in
  every person's file (its score spots, looper, timer, tried bits, today ticks, play-along settings, loop ribbons and
  the last path) and the deleting browser pushed its own copy straight back. The decision:
  1. `pruneResumeForPiece` in `packages/shared` is the one function that drops a piece from the state. A key belongs to a
     piece by its first `/` segment (a piece id has no `/`), so `etude` never takes `etude-two`; the only exception is a
     today tick for a whole piece, `piece/<id>`. The last path goes only if it was `/piece/<id>`. A unit test fills every
     map of `emptyResume()` and fails if a map is not pruned, so a map added later cannot be forgotten.
  2. Deleting a piece prunes **every** person's resume file in `.state` (`resume.json`, `resume-<person>.json`) on the Pi,
     and `resume.json` in the browser-only build, then the deleting browser prunes its own copy once its page has gone
     (the looper records its place as it unmounts, so pruning before that would be undone).
  3. **A device that never saw the deletion** still holds the keys, and a merge only ever adds. Such a device now heals
     itself: when it opens a piece and the answer is 404 it prunes its own copy and calls
     `DELETE /api/resume/pieces/:id`, which prunes every person's file on the server, but only if the piece really does
     not exist (422 otherwise), so a stale list can never wipe the place of a piece that is there. The alternative, a
     server merge that drops keys of pieces it cannot find, was rejected: it would have to list the pieces on every push,
     and on Google Drive the cached listing can miss a piece another device just made, which would silently drop real
     places.
  4. If the app resumes to a piece that is gone (the last path survived on a device that did not delete it) it opens the
     library, not the error page; an address typed or followed by hand still shows the error page with its link back.
- **A deleted piece leaves a mark, so its old place cannot be pushed back (24 Dec 2026).** Until now a key a stale device
  pushed after the deletion simply stayed, on the reasoning that no screen shows it. That was wrong when a new piece takes
  the same name: it gets the same id, and opened with the old piece's zoom, ribbons, trouble bars, notes to self and
  position. The decision:
  1. The state has one more map, `forgotten: { <piece>: at }`. `forgetPieceInResume` prunes the piece and writes the mark;
     `mergeResume` keeps the newest mark per piece and first drops, from **both** sides, every entry of that piece
     stamped at or before it. Filtering before the merge matters for loop ribbons, which take the larger count of two
     copies and would otherwise lend the old piece's count to the new one. What is done after the deletion is stamped
     later, so a new piece with the same id is remembered as usual.
  2. **The store owns the marks, a browser only obeys them.** The Pi writes one into every person's file, by its own
     clock; the browser-only build writes it into `resume.json`. A browser that pulls or pushes gets the mark in the answer
     and drops its own old copy, but never keeps the mark. It would otherwise carry a mark made in browser storage into
     Google Drive, where a piece of the same id may be alive.
  3. Marks are never cleaned up: one is a slug and a number, and a device can be away for a year.
  4. Importing a library zip lifts the mark of a piece the zip brought back, so its place comes back too, and ignores
     the marks inside the zip. "Brought back" means the piece now stored has the `createdAt` of the one in the zip. A new
     piece with the same name was left alone by the import, so its mark stays and the zip's old place stays out of it.
     Comparing the pieces, rather than listing what this import copied, also covers an import that stopped halfway and
     was tried again.
  5. The file stays readable by the version before this one, which ignores `forgotten` and drops it at its next save. A
     revert therefore loses only the marks.
  6. **What remains.** A device that still has the deleted piece open and goes on using it stamps entries later than the
     mark, and so does a device whose clock runs ahead of the deletion (backlog: stamps from a fast clock). Those entries
     stay until someone opens the dead piece (point 3 above). The other way round, a browser whose clock runs behind the
     server's cannot keep a place in a new piece of the same name until its clock has passed the mark. A person whose
     place never reached the server has no file to mark.

## Consequences

- No git noise; resume works on any device that reaches the Pi.
- If the Pi's disk is lost, only "where you were" is lost; the practice data is in GitHub.
- Two devices editing positions at the same moment: the newest stamp wins, per entry.
