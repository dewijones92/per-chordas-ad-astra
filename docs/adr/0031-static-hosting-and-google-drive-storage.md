---
status: accepted
date: 2026-12-02
updated: 2026-12-24
---

# 0031 — Static hosting on GitHub Pages with browser and Google Drive storage

## Context

The app runs on a personal Raspberry Pi where `apps/server` stores pieces, scores, audio, drawings,
loops, fingering, hard bits and practice logs in a private GitHub repository (`ADR 0001`). We also
want anyone on the web to use the same app without running a server: hosted as a static site on
GitHub Pages, storing each visitor's own library in their browser (IndexedDB) immediately and
optionally in their own Google Drive folder for cross-device persistence. Maintaining a separate
branch or duplicate client-side data layer would cause drift.

## Decision

1. **One shared storage brain (`packages/shared/src/store/`).** Extract all domain repository logic
   from `apps/server/src/store/data-repo.ts` into `CoreRepo` over a minimal async `FileStore`
   interface (`readText`, `writeText`, `appendLine`, `readBytes`, `writeUpload`, `remove`,
   `removeTree`, `list`). `apps/server` wraps `CoreRepo` with `NodeFileStore` (preserving atomic
   `.state/tmp` writes, streaming uploads, `RepoGate`, `SyncEngine`, and multi-person support).
2. **Swappable browser `FileStore` backends (`apps/web/src/storage/`).**
   - `IndexedDbFileStore` (with `MemoryFileStore` fallback) is active immediately in static mode so
     visitors can try the app with zero sign-in.
   - `GoogleDriveFileStore` mirrors the exact same directory tree inside a visible
     `Per Chordas Ad Astra/` folder in the signed-in user's Google Drive via Drive REST v3 and
     Google Identity Services OAuth2 (`https://www.googleapis.com/auth/drive.file`, no backend, no
     client secret, no restricted-scope review). On the first sign-in for an account, every piece in
     IndexedDB that Drive does not already have is copied across, and the result is shown (decision 9).
3. **One `ApiClient` seam.** `apps/web/src/api/client.ts` switches between the HTTP client (default
   Pi build) and `createStaticApi()` (`VITE_STORAGE_MODE=static`). Binary files resolve via
   `api.readFile` / `useFileUrl` (instant HTTP URL on Pi, cached Blob ObjectURL in static mode).
   Resume state reads and merges `resume.json` through the active `FileStore` in static mode.
   Wikimedia Commons search runs directly from the browser (`origin=*`) using the shared parser in
   `packages/shared/src/find-commons.ts`.
4. **GitHub Pages subpath and routing.** Static builds set `VITE_BASE_PATH=/per-chordas-ad-astra/`,
   resolve public assets (`pdfjs/`, `piano/`, `favicon.svg`) via `import.meta.env.BASE_URL`, and use
   `wouter`'s hash router (`useHashLocation`) so deep links never 404 on GitHub Pages.
5. **Dual deploy in one CI pipeline.** `.github/workflows/ci.yml` keeps the Pi multi-arch GHCR image
   and SSH deploy untouched, and adds a `pages` job deploying the static build to GitHub Pages
   (`https://dewijones92.github.io/per-chordas-ad-astra/`) using the repository variable
   `GOOGLE_CLIENT_ID`.
6. **A public privacy policy ships with the static build.** `apps/web/public/privacy.html` is a
   self-contained, light-theme page that Vite copies into every build, so the Pages site serves it at
   `https://dewijones92.github.io/per-chordas-ad-astra/privacy.html` (the Pi image carries the same file,
   unused). It states what the static app stores and where, the `drive.file` scope, that no server of ours
   receives data, how to revoke and delete, the Google API Services User Data Policy Limited Use
   statement, and a contact via the GitHub issues page (no email address). The static build links to it
   from the top bar (`strings.nav.privacy`). It is the privacy policy URL on the Google OAuth consent
   screen, which is published "In production" (not "Testing") with the app home page
   `https://dewijones92.github.io/per-chordas-ad-astra/` and that privacy URL set. Anything that changes
   what the static app stores, sends or asks Google for must update the page and its "Last updated" date
   in the same commit.
7. **Only a change of storage remounts the app.** `StaticStorageManager.version` keys `MetronomeProvider`
   and `<main>` in `App.tsx`, so bumping it throws away play state, undo history and cached blob URLs.
   `connectDrive`, `disconnectDrive` and the explicit "Refresh from Drive" button bump it; the static
   `api.flush` does not, because writes are awaited at their call sites and there is no write-behind
   buffer (the Drive caches are read caches). `use-annotations` calls `flush('page-hidden')` on every tab
   hide, so a refresh there remounted the whole app each time (found 4 Dec 2026).

8. **Several devices can write to one Drive folder, so writes are serialised and appends re-read** (found 4 Dec
   2026). `GoogleDriveFileStore` keeps a read cache until `clearCache`, so an `appendLine` that read its cached copy
   and wrote the whole file back dropped every line another device had added since (a practice log kept open on two
   devices lost lines). Now every write, append and remove of one path goes through a per-path queue, so two
   overlapping first writes create one file; an append asks Drive for the current file immediately before writing; a
   first write looks once more for a file made elsewhere before it creates one. Two files of the same name (two
   devices created it at once) are resolved by taking the newest modified one, in both a single lookup and a folder
   listing, and `dewidebug drive found the same name twice` is logged. A resume read
   that fails is surfaced, never taken for an empty state: `getResume` returns empty only for a file that is not
   valid, so a Drive read that fails on the network cannot make the next merge overwrite the saved state.

   **Corrected 11 Dec 2026: a read-modify-write decides on what Drive holds now.** The limit this decision first
   recorded (a `CoreRepo` read-modify-write across `readText` and `writeText` of one JSON document trusting the read
   cache until Refresh from Drive) was a real bug, not a limit to live with: a stale device's cold first try check,
   hard-bit best, bookmark write or any `piece.json` update decided on old data and wrote it back over another
   device's change (Pi mode never had this, `NodeFileStore` reads the disk every time). `FileStore.readText` now takes
   `{ fresh: true }` (`FRESH` in `packages/shared`); only `GoogleDriveFileStore` acts on it, by asking Drive for the
   file's current copy (through the same per-path queue as a write, refreshing the cache), and `CoreRepo` passes it on
   the first read of each file inside every locked read-modify-write (`updatePiece`, `deletePiece`, `removeFile`,
   uploads, drawings, page turns, PDF-mark import, loops, fingering, hard bits and their best and cold tries, bookmark
   targets and bests, metronome settings, the setlist prune). Later reads of the same file in that lock use the
   refreshed cache. A write now costs one lookup and one download per file it reads, which is fine because writes are
   rare. Still not covered: the practice log's whole-file listing reads its cache; its appends re-read already.

   **The question before a file is removed reads fresh too (24 Dec 2026).** ✕ on a file names what goes with it, and
   Drive keeps no history, so a name missing from the question is a loss nobody was told about. `freshRemovalReads`
   reads the piece and every file beside it from Drive, not from the cache.

   **The resume state too (24 Dec 2026).** `mergeResumeState` merged into the copy this device had read earlier, so a
   stale device dropped the places another one had saved since and brought a deleted piece's place back. Every change to
   `resume.json` (a merge, a forgotten piece, an imported library) now goes through one queue in `StaticStorageManager`
   that reads the file fresh, changes it and writes it, for the store that was active when it was asked for. The looper
   saves its place every two seconds while it plays, and a save on Drive is now three requests instead of one, so
   merges that arrive while one is still waiting join it and are written once. Two devices that write within the same
   second can still overwrite each other, because Drive has no "only if unchanged" write in the API we use; what a
   device still holds goes up again with its next save, but a mark for a deleted piece (ADR 0010) could be lost that way.

9. **The first connect copies what Drive lacks, and can be resumed** (found 4 Dec 2026). It used to copy the
   browser's pieces only when Drive held no pieces at all, so a copy that failed halfway, or a Drive that already
   held another device's pieces, left the rest in the browser for ever with no message. `copyMissingToDrive`
   (`copy-to-drive.ts`) now goes piece by piece: a piece counts as in Drive when its `piece.json` is there, a piece
   is copied with `piece.json` last so a half-copied one is not mistaken for done, and files outside `pieces/`
   (settings, setlists, the log, resume) are copied only when Drive lacks that path. The pill's Drive menu says
   "✅ N pieces from this browser copied to Google Drive" (with how many were already there); a failure says how many
   of how many were copied and that signing in again carries on. Once a copy finishes, a marker for that account is
   kept in localStorage (`pcaa.drive.copied.v1:<email>`), so the reconnect after a token expiry does not copy again
   and bring back a piece that was deleted from Drive since; switching to browser storage clears the marker, so the
   next connect copies what was added meanwhile. A local piece whose id matches a different piece already in Drive
   is counted as already there and left alone (nothing is merged).

10. **A library moves from the Pi to Drive as one zip, through the app** (Dewi, 17 Dec 2026: "I'd rather it save to
    Google Drive", for him and his wife). The `drive.file` scope lets the app see only files it created, so files put
    into Drive any other way would be invisible to it: the copy has to be made by the app. One shared module,
    `packages/shared/src/store/library-zip.ts`, does both ends so they cannot drift: `ownLibrary` turns the Pi's
    multi-person tree into one person's single-person tree (`hardBitsFor`, `pieceFor`, own log lines without `who`,
    their resume state as `resume.json`, nothing hidden such as `.git` or `.state`), `zipLibrary` writes it (fflate),
    and `unzipLibrary` reads it back, also from a GitHub download with everything in one folder, skips hidden or
    climbing paths and refuses a zip with no `pieces/<id>/piece.json`. The Pi serves `GET /api/library.zip` for the
    signed-in person under the repo's write gate. The public app's `importLibrary` hands the entries to the same
    `copyMissingToDrive` as decision 9, into whichever store is active, and merges `resume.json` into the resume state
    (newest wins) rather than skipping it, because the public app always has one; it then bumps the storage version,
    like Refresh from Drive (decision 7). Both are the **📦 Your library** card on the Tools page. The Pi library is
    left as it is, so a move can be undone by going back to the Pi app. What the public app stores, sends or asks
    Google for is unchanged, so the privacy page is too.

11. **Signed in until you sign out, through a sign-in helper that keeps nothing** (Dewi, 17 Dec 2026: "Once I'm
    signed in, I don't want to ever be signed out unless I explicitly click on Log out"; the library import had
    just stopped halfway when the hourly pass ran out). This **amends decision 2's "no backend, no client
    secret"**. Google gives a browser-only app nothing but a one-hour pass, and renewing it needs a click, so a
    long-lasting key needs something that can hold the client secret. That is `apps/drive-auth`, a Cloudflare
    Worker (`pcaa-drive-auth.pcaa-drive-auth.workers.dev`, free plan) with no storage of any kind:
    - **Sign-in** is a whole-tab redirect, not a popup (Google's sign-in pages can cut a popup off from the page
      that opened it): the app saves a random `state` and where it was, goes to the helper's `/start`, which
      sends it to Google (`drive.file`, `access_type=offline`, `prompt=select_account consent`, so a key comes
      back every time), then to `/callback`, which swaps the code for a pass and a key, seals the key with
      AES-GCM under `SEAL_KEY` (a Worker secret), and sends both back in the URL fragment
      (`#/drive-signed-in?…`, which never reaches GitHub). The app checks `state`, keeps the sealed key in
      localStorage (`pcaa.drive.sealed.v1`) and the pass in session storage as before, and puts the old route
      back with `history.replaceState`.
    - **Renewal** is silent: the Drive store's `getToken` asks `/refresh` with the sealed key whenever the
      cached pass has under a minute left (one request at a time), and a 401 from Drive drops the pass and
      retries the request once. Only `invalid_grant` from Google (signed out elsewhere, password changed, six
      months unused) clears the key and shows Reconnect; a Google outage does not.
    - **Sign-out** sends the sealed key to `/revoke` and forgets it.
    - `/refresh` and `/revoke` answer only the app's origin; the helper logs no token, code or key.
    - Without `VITE_DRIVE_AUTH_URL` (the `DRIVE_AUTH_URL` repo variable) the app keeps the old Google
      Identity Services popup and hourly pass, which local runs and the e2e tests use.
    - The Google client has a client secret again (one, made in the console and handed straight to
      `wrangler secret put`, never written down) and the helper's `/callback` as its one redirect URI. The
      helper is deployed by hand with `npx wrangler@4 deploy` from `apps/drive-auth`; deploying it from CI
      is in the backlog.

## Consequences

- Zero duplicated domain code between the Pi server and the public static app.
- Visitors can practise immediately in browser storage or sign in with their own Google Drive with
  zero server cost and zero user data ever touching a third-party server. Since decision 11 the sign-in passes
  through our own stateless helper on Cloudflare's free plan: passes and sealed keys go through it, files never do.
- Mutopia search remains Pi-only (no CORS headers); Wikimedia Commons search works in both modes.
- Google Drive OAuth requires a Google Cloud Web OAuth Client ID (`GOOGLE_CLIENT_ID` repo variable)
  allowing origin `https://dewijones92.github.io`.
