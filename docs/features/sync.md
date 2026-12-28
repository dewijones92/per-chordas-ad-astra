---
title: GitHub sync, Google Drive storage and the status pill
status: shipped
updated: 2026-12-28
---

# Sync

See [ADR 0001](../adr/0001-data-in-a-private-github-repo.md), [ADR 0002](../adr/0002-batched-autosave-commits.md), [ADR 0006](../adr/0006-google-gate-is-the-auth.md) and [ADR 0031](../adr/0031-static-hosting-and-google-drive-storage.md).

In static GitHub Pages builds (`VITE_STORAGE_MODE=static`), the same header pill manages browser IndexedDB storage and optional Google Drive sign-in (`Saved in browser`, `Sign in with Google Drive`, `Google Drive`, `Reconnect Google Drive`). Drive sign-in asks only for the `drive.file` scope, keeps the token in the tab's session storage and sends it only to Google; the public [privacy policy](../../apps/web/public/privacy.html) (served at `/privacy.html`, linked from the top bar) says so, and ADR 0031 records that the consent screen is published "In production".

**You stay signed in until you sign out** (17 Dec 2026, ADR 0031 decision 11). Signing in goes through the app's
sign-in helper (`apps/drive-auth`, a Cloudflare Worker that stores nothing), which hands back the usual one-hour
pass plus a sealed long-lasting key kept in the browser. When the pass runs out, the next Drive call quietly gets a
new one from the helper, so closing the tab, a long import or a day away no longer signs you out. Reconnect only
appears when Google itself stops honouring the key (signed out from Google's side, password changed, six months
unused). Switch to browser storage signs out and revokes the key. A build without `VITE_DRIVE_AUTH_URL` keeps the
old hourly popup sign-in.

In static builds every save is written straight to IndexedDB or Drive and awaited, so there is nothing to flush:
`api.flush` (called when a tab is hidden) only returns a clean status and never touches the storage version. Only the
**Refresh from Drive** button, connecting and disconnecting bump that version, which remounts the app on purpose
(4 Dec 2026: a tab hide used to do it, which stopped play, dropped undo history and downloaded Drive files again).

Google Drive is a file store several devices can write to at once (ADR 0031, decision 8): writes to one path run one at
a time, appends (the practice log) re-read the file from Drive just before writing so another device's lines are kept, a
first write checks once more for a file made elsewhere, and when two files share a name the newest is used. Every save
that reads a file before changing it (a piece edit, a hard bit, its best speed or cold first try, a bookmark's tempo, a
drawing, a page turn, loops, fingering, metronome settings, where you left off) asks Drive for the file's current copy
first, so a device that read it earlier cannot write it back over another device's change (11 Dec 2026: it used to,
because those reads came from the cache). Everything else a device read stays cached until **Refresh from Drive**.

The first time an account connects, the pieces in this browser that Drive lacks are copied across (a piece is done once
its `piece.json` is there), and the Drive menu says how many were copied and how many were already there. If the copy
fails halfway the pill shows how many of how many were copied; signing in again carries on, and nothing already copied
is sent twice. After a finished copy the same account is not copied again, so a piece deleted from Drive stays deleted
when the sign-in is renewed (ADR 0031, decision 9).

**📦 Your library** on the Tools page (17 Dec 2026, ADR 0031 decision 10) moves a library from the Pi to the public
app. On the Pi, **📦 Download my library** (`GET /api/library.zip`) gives the signed-in person one zip of every piece,
score, recording, drawing, loop and hard bit, with only their own practice log lines, best speeds, cold tries and
hard-spot bests (a second person's become plain "mine", as the single-person public app keeps them) and their own
"where I left off" as `resume.json`; `.git`, `.state` and the other person's resume state stay out. In the public app,
**📥 Import a library** reads such a zip (or a GitHub download of the data repo, inside one folder) and copies it into
the active storage, Drive when signed in, through the same piece-by-piece copy as the first sign-in: a piece already
there is left as it is, so importing twice adds nothing, and a failure says how many pieces were copied. The place is
merged into the resume state, newest wins. Both end with ✅ or ❌ under the button. Files have to go through the app
because the `drive.file` scope only lets it see files it made itself: a zip unpacked into Drive by hand would be
invisible to it.

The pill in the header:

| Pill                           | Meaning                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in expired                | the Google gate's cookie expired (`401`, redirect or HTML sign-in page on `/api/*`); click to reload                                        |
| Saving…                        | a request is in flight from this browser                                                                                                    |
| Saved on Pi                    | on disk, commit or push pending; click to push now                                                                                          |
| In GitHub                      | everything is pushed                                                                                                                        |
| GitHub unreachable             | committed on the Pi, retry time in the tooltip                                                                                              |
| Not committed                  | on the Pi's disk but git could not commit (a stale lock, or conflicting edits left by a rebase); retried with backoff, error in the tooltip |
| Not saved / Server unreachable | the browser could not reach the server; the change is not safe                                                                              |
| Place not synced               | your place is kept in this browser but could not be sent to the server (reason in the tooltip); sent again with the next change             |
| Changed elsewhere              | something typed here was also changed in another tab or on another device and is not saved yet; click to choose                             |

**Beside the pill, the header names the build** (20 Dec 2026, [ADR 0053](../adr/0053-build-hash-colour-coded-in-the-header.md)).
The deployed build's short commit hash (7 characters) sits next to the pill as one chip per character, each
character on its own fixed colour from the `HASH_COLOURS` palette in `apps/web/src/sync/build-info.ts`, the
character itself in black or white on top. Dewi shows the app by photographing the screen, and the colours name
the build even when the tiny letters blur: read the seven colours against ADR 0053's table and the short hash
gives the commit. The full sha and build date are in the badge's tooltip. The sha is injected at build time:
the Vite config takes it from the git checkout it is building (every CI and local build), and the Pi's Docker
image, which has no `.git`, takes it from the `APP_VERSION` build arg CI already passes. A build with neither
shows `🛠️ Local build` instead.

**A resume push that fails is no longer silent** (11 Dec 2026). The place the app remembers (where you were, zoom, the
looper and the timer, ADR 0010) is pushed to the server in the background, and a failure there was only a console line.
It now sets `placeError` in the saves tracker and the pill shows the quiet amber `📍 Place not synced`, with the reason
in the tooltip, until the next push works. It ranks below every real problem (a red save error, an expired sign-in,
the server unreachable, a save in flight) and is not red because nothing the person made is unsaved. An expired sign-in
is left to its own `Sign-in expired` handling. Nothing retries it by itself: the next change, or leaving the page, sends
the place again. In the browser-only build the pill is the storage pill, which does not show this state yet.

A failed save keeps the pill red until that same kind of save (drawing, practice log, metronome, hard bits and so on)
succeeds; a different kind succeeding no longer hides it (4 Dec 2026: any success used to clear every error, so a
practice-log entry that never saved vanished from the pill when the next drawing saved). With several failures
outstanding the newest is shown, and each clears on its own success.

**A failed save never replaces the piece page** (11 Dec 2026). A failed piece save (`PATCH`) reloads the piece to show
what the server holds; when that reload fails too, the page used to be swapped for the error screen, which unmounted
the score, Play-along and the looper and threw away any unkept take or half-played session. `useAsync` now tells a
load failure (`loadError`: nothing to show) from a refresh failure (`error` with the data kept), and the piece page shows
its error screen only for the first. A refresh that fails is logged (`dewidebug piece refresh failed`); the failed save
itself is the pill's red `Not saved`, as for every other save.

**Notes, tags and the target tempo retry a failed save** (11 Dec 2026). Their save (`useDraft`) used to forget the edit as
soon as it was sent, so a failed `PATCH` was never sent again unless the page was left before the next edit. The save
now returns its promise: on failure the edit stays pending, the field shows `❌ Not saved yet. Trying again.`, and it is
sent again after the ordinary 0.9 s pause, doubled for each failure in a row (capped at 30 s). A new edit goes back to
the ordinary pause, leaving the page (or hiding it) still sends the pending edit with keepalive, and the message goes
when a save works. The piece page's `patchPiece` rejects after it has logged and reloaded; the callers that do not
need the result (rename, pin, transpose) go through `stablePatch`, which swallows it because the pill already shows it.

**A save from an out-of-date tab is refused, not taken** (24 Dec 2026, [ADR 0057](../adr/0057-a-stale-save-is-refused.md)).
Notes, tags, the target tempo and the setlists are saved with the version they started from (`basedOn`, a fingerprint of
the content). When the store holds something else, it writes nothing and answers `409` with what it holds. The field keeps
what was typed, stops saving, and shows the other version under it with ✅ Keep mine, 📥 Use the other one and, for notes,
➕ Keep both. The pill reads `⚠️ Changed elsewhere` until that is settled, also in distraction-free mode. The unsaved text
stays in the tab's session storage, so it is still there after a reload. The same check runs on the server, in the browser
store (where tabs also take turns through a lock) and on Google Drive, where a gap of under a second remains between
the read and the write. A tab opened before this change sends no version and is taken as before.

The unsaved text is dropped only by a choice. When a refusal arrives after the piece was left and opened again, the text goes
into the new box; anything typed there meanwhile stays, and 🔄 Put this in the box swaps the two. When the piece cannot be
opened (Google Drive is not connected yet, or it was deleted elsewhere), the page shows the text to copy, with 🗑️ Throw this
away. Unsaved work is kept with the store that refused it. While Drive is signed out, work that Drive refused waits: the pill
offers Reconnect Drive before it leads to the choice, and the buttons that save a choice are off and say why. Work that the
browser's own store refused can be settled without Drive. If its piece cannot be opened because Drive is open now, the page
offers 🚪 Switch to browser storage.

Files: `apps/web/src/sync/changed-elsewhere.ts` (the unsaved text), `kept-list.ts` (a list kept in the tab's session storage, also
used for held setlist changes), `own-versions.ts`, `use-drive-first.ts`, `use-where-to-settle.ts`, `apps/web/src/piece/draft-guard.ts`, `ChangedElsewhere.tsx` and `KeptDrafts.tsx`.

**Commits made on GitHub arrive by themselves** (28 Dec 2026, [ADR 0061](../adr/0061-folders-and-version-notes.md)). The server
used to fetch only at start or when a push was refused. Now it also asks every 5 minutes (`PULL_EVERY_MS`) and when the
library is opened, at most once a minute (`PULL_GAP_MS`), and only when no save is waiting to be committed or pushed. The
library does not wait for the answer: what is new shows the next time it is opened or refreshed. When GitHub cannot be
reached the files stay as they were and the pill says nothing, because nothing made here is at risk. Every pull, and
every one left out, says why in the log (`dewidebug sync pull …`).

If a save lands while a push is being rebased over a newer GitHub copy of the same file, git cannot always put the save
back; the pill shows `Not committed` with the conflicting files in its tooltip, nothing more is committed (so conflict
markers never reach the data repo), and the edit waits in `git stash` on the Pi until someone resolves the files, runs
`git add` on them, then `git stash drop` (not `git stash pop`, which fails because the conflict is already in the working
tree). A stash made by hand does not block commits, only a stash git made as an autostash. If the server restarts with
the conflict still there, the status keeps the conflict message and the rebase onto GitHub waits until it is resolved
(4 Dec 2026).

Git commands are cut off after 120 s, but a push has 15 minutes so a big backlog of tracks can finish uploading on a
slow connection (4 Dec 2026).

A failed commit is retried with the same backoff as a failed push, and a push that succeeds in the same flush no longer
cancels that retry: the pill stays `Not committed` with a retry time, and the edits are committed on the retry instead
of waiting for the next save (8 Dec 2026; the push cleared the timer before).

`/healthz` (open, no data) returns the version and the same sync status, for the deploy check.
Server logs (`dewidebug sync …`) record every commit, push, retry and recovery.

Files: `apps/server/src/store/sync-engine.ts`, `apps/web/src/sync/*`; for stale saves `packages/shared/src/versions.ts`,
`apps/web/src/piece/draft-guard.ts`, `ChangedElsewhere.tsx` beside it and `apps/web/src/storage/browser-gate.ts`.
Tests: `apps/server/test/sync-engine.test.ts` (real bare remote: batching, outage then retry, rebase over
remote edits, crash recovery, local mode, an autostash conflict and its recovery, a hand-made stash, the startup conflict
message, a failed commit still retried when the push in the same flush succeeds), every e2e that reads the remote.

The data repo's `.gitignore` lists `.state/` (added by the server on start): server-side state such as
"where you left off" lives there and is never committed.

Temporary files (JSON writes, uploads in progress) live in `.state/tmp`, so a commit can never pick up a
half-written file. A rebase over an edit made on GitHub holds the repo gate, so no save can land mid-rebase.

In distraction-free mode ([ADR 0055](../adr/0055-distraction-free-mode.md)) the pill hides with the other controls, but a copy shows in the
top right corner whenever something is wrong (`isTrouble`: a failed save or push, no connection, a lost sign-in, a place that
could not be sent) and goes when it is right again.
