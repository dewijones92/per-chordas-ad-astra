# per-chordas-ad-astra 🎹

_"Through the strings to the stars."_ Dewi's music practice web app: PDF scores you can draw on, a metronome, a practice
timer and log, a tuner and a slow-down looper. Everything you make is stored as plain files in a **private GitHub repo**. The
app runs as a Docker container on Dewi's Raspberry Pi, behind the Google sign-in gate, at
`https://per-chordas-ad-astra.333133333.xyz`.

**First read [how we work](https://github.com/dewijones92/semel-scriptum-ubique-valet/blob/main/working-rules.md)**, the rules
all of Dewi's repositories share: building, testing, pull requests, reviews and batches. To print it:
`gh api -H 'Accept: application/vnd.github.raw' repos/dewijones92/semel-scriptum-ubique-valet/contents/working-rules.md`.
This file holds only what is different or easy to get wrong here. [`AGENTS.md`](AGENTS.md) maps the docs, [`docs/architecture.md`](docs/architecture.md)
says how the pieces fit, and every decision is in [`docs/adr/`](docs/adr/_index.md). Look there before changing how something
works.

## Rules of this repo

- **One home for each fact.** Data shapes only in `packages/shared` (zod, used by both server and web), the Node version only
  in `.nvmrc`, test fixtures only in `packages/fixtures`.
- **A data file from an older version must still parse.** The app reads files it saved months ago.
- **The siblings to check** after a change: the Score, Both and Notes views, the library card and the piece page, the metronome
  page and the dock, a laptop, a tablet and a phone, Dewi's session and his wife's.
- **Every UI string is in both `apps/web/src/strings/en.ts` and `zh-hant-tw.ts`, read through `strings.ts`, and visible text starts
  with an emoji** (ADR 0017, ADR 0058). Read it when it is shown: a constant made from `strings` when a module loads, or text
  kept in state, stays in the old language after a switch (use `Said`). Visible text goes in
  `strings`, tooltips, placeholders and screen-reader labels in `tips` (plain), words between numbers in `units` (plain), the
  app's name and credits in `names`. A test catches text typed in a component, but not text built in a plain `.ts` file.
  e2e tests read labels from the same file.
- **What is stored is in English** (log lines, commit messages, sync errors; import from `strings/en.ts`) and translated when shown. A new
  error message needs a line in `strings/zh-hant-tw-messages.ts`.
- **Say it on the screen; wordy is fine.** What the app knows and Dewi would want to know (the key a piece is in and where it
  was moved from, what makes the sound) is written out where the piece is, in words, not only in a tooltip.
- **Text wraps; nothing truncates.** No `text-overflow: ellipsis`; a row grows to fit its title.
- **The look:** bold and playful, light theme only, sticker-style buttons. One app for laptop, tablet and phone: mouse, trackpad,
  keyboard, finger and pen.
- **No widths in a stylesheet or a component.** `ui/layout.ts` decides phone, tablet or desktop; use `html[data-layout='…']` or
  `useLayout()` (ADR 0059). Hover looks go inside `@media (hover: hover)`.
- **A small screen never saves its own defaults** (fewer controls, Notes instead of Both, page width) over the laptop's.
- **`apps/web/src/pwa/sw.ts` and the page share no module**, and a status of 200 proves nothing: signed out, the Pi's gate answers every
  address with its sign-in page (ADR 0060, which also says how to switch the worker off).
- **`apps/drive-auth` holds the Google client secret.** It never logs a secret or a token, never returns the client secret
  or an unsealed refresh token, stores nothing, and answers only the app's own origin. The app gets a short-lived access token
  and the sealed key.
- **Logs** are pino JSON on the server and `console.info('dewidebug …')` in the browser.
- **Before a push** run `pnpm quick`, and the changed flow's own e2e file. Push only when the exit code is 0.
- **The soak** at the end of a batch is three separate `pnpm e2e` runs. Not `--repeat-each`: it shares one data repo, so a third
  of the suite fails on duplicate pieces. Add the real-file corpus (`MUSIC_CORPUS`, see `docs/tests/_index.md`) when
  Play-along changed.

## Build, test, run

```bash
pnpm install                 # pnpm 11; esbuild is the only package allowed to run install scripts
sh tools/install-hooks.sh    # once per clone: preflight on every push
pnpm quick                   # before a push (~50 s): preflight, format, lint, types, unit+coverage, build
pnpm gate                    # everything CI runs: quick + e2e (~12 min more); CI's job, run locally only when needed
pnpm test                    # vitest: shared, server (real git), web (jsdom)
pnpm build && pnpm e2e       # Playwright against the built server, bare repo standing in for GitHub
pnpm dev                     # vite on :5173 proxying /api to the server on :8787 (start the server yourself)
```

Run the server locally: `DATA_DIR=/tmp/pcaa-data STATIC_DIR=apps/web/dist PORT=8787 node apps/server/dist/server.mjs`.
With no `DATA_REMOTE` it keeps a local-only git repo (dev mode).

## Deployment

- **A merge to `main` deploys to the Pi** (ADR 0005). Merge with a rebase, then watch CI until the Pi reports the new commit as
  healthy. A failed health check rolls back and fails CI.
- **Dependabot's pull requests merge only on Dewi's word** (ADR 0051).
- The Pi side lives in the dot-files repo: `~/code/dot-files/per-chordas-ad-astra/` (compose file, `deploy.sh`, README). Secrets
  and data live in `/var/lib/per-chordas-ad-astra/` on the Pi, never in git. Read the dot-files root `CLAUDE.md` before
  touching anything on the Pi.
- **Never "re-run failed jobs" for a failed Pages deploy.** The re-run uploads a second `github-pages` artifact into
  the same run, and `deploy-pages` then fails on "Multiple artifacts named github-pages" every time. Push a new
  commit or dispatch a fresh run instead (8 Dec 2026: the first attempt had failed with "No artifacts named
  github-pages", a GitHub hiccup).

## Gotchas already paid for

- **TypeScript is pinned to 6.0.x.** npm's `latest` is TS 7 (the native rewrite); typescript-eslint
  supports `<6.1`, and TS 7 ships no `tsserver.js`.
- **pdf.js 6's modern build needs Chrome 140+** (`Uint8Array.prototype.toHex`). Older browsers could
  not open any score, so we use the legacy build (ADR 0008).
- **Locally, run Playwright with Chromium 136**: `PW_CHROMIUM_PATH=~/.cache/ms-playwright/chromium-1169/chrome-linux/chrome pnpm e2e`.
  Chromium 147+ cannot navigate on Dewi's WSL. CI uses Playwright's bundled browser. If port 8799 is taken (another
  project's server), set `E2E_PORT=8811`; never kill a process you did not start.
- **All CSS is global.** A generic class name in one stylesheet (`.empty`) silently restyled another
  feature. Use feature-prefixed or specific class names.
- **New React-hooks rules forbid resetting state at the top of an effect.** Derive "loading" from a
  keyed result instead (see `useAsync`, `useAnnotations`, `ScoreViewer`).
- **The tuner's first frames read a buffer half full of silence** and came out ~6 cents off; it now
  waits for two full analyser windows.
- **`pkill -f` matches its own shell** when the same command line contains the pattern. Stop local
  servers by PID file.
- **An autosave debounce can make a draw → undo → erase sequence save nothing at all**, correctly.
  Tests that expect a file must first wait for the earlier state to reach the remote.
- **Temporary files must live under `.state/tmp`, never beside their target.** The data dir is a git working tree, and
  `git add -A` would commit a half-written upload. (Independent review, 7 Oct 2026.)
- **A test that changes a per-person setting must wait for the server to hold its reset.** Resume state is pushed
  after a debounce and merged newest-wins, so a test that ticked 🎵 Start in C and unticked it at the end left the
  next tests opening in C major on CI's slower runner (8 failures, 4 Nov 2026) while passing locally. Use
  `learnKeySaved` (e2e helpers) or the same poll for any new setting.
- **A commit holds the repo gate from gathering its messages to `git commit`.** Without it a save landing in that
  window was staged into the commit under another change's message, and its own message was lost (4 Nov 2026).
- **Never send a whole document to change one part of it.** Loops were saved as the full `loops.json` from client
  state, so a save before the load (or after a track was removed) wiped other tracks' loops; it is per track now.
- **A cached read is not the current file on Google Drive.** `GoogleDriveFileStore` keeps reads until Refresh, so an
  append written back from its cache dropped the lines another device had added. Appends re-read first and writes to
  one path are queued (ADR 0031, decision 8); do the same for any new whole-file read-modify-write there.
- **After a failed save, keep the last _confirmed_ version, not null.** One 502 used to stop every later drawing
  save, silently.
- **Only user intent records a resume position.** A restore scroll re-stamped stale positions as newest.
- **Nothing may appear or vanish above the score while it is open.** In Page layout pages are fitted to the score
  area's height, so a status strip that shows during a background check resizes every page and moves the reader's
  place; it failed CI (bookmark and cross-device resume) while passing locally, because the check was faster here.
  Reproduce timing bugs with `page.route` delaying the request, and never make the score read-only for a background
  task (strokes drawn meanwhile were dropped). (PDF-mark import, 9 Oct 2026.)
- **A loop wrap is scheduled about 150 ms before it is played.** `Transport.onWrap` (the gate's `wrapped()`) fires when
  the pump schedules the wrap; the played position only returns to the loop start later, announced by the player's
  `loop` event (the gate's `looped(loop)`). Wait for me needs the early hook, because its limit caps what the transport
  schedules next. Anything that judges the played position, like Rhythm's cursor, must re-arm on the played wrap, or it
  walks the cursor over the whole loop and grades every later pass wrong. (Rhythm loop, 4 Dec 2026.)
- **The played wrap is noticed only by the 25 ms pump tick, but a press is judged at once.** A key that lands between
  the two reached a session still on the old pass and was graded wrong. Call `player.deliverDueBeforeJudging()` before
  judging any press against loop state. (Rhythm second pass, CI, 4 Dec 2026.)
- **A scripted press on the first note of a pass needs the count-in.** The page stalls for 150 to 300 ms just after
  Play, longer than the 180 ms Rhythm window at half speed, so an e2e that presses the target at position 0 straight
  after Play loses it on a slow runner (CI, 4 Dec 2026). Start such tests with `startAfterCountIn`; and wait for
  anything that appears above the bar strip (an error line) before dragging on it.
- **A `min-width` on a flex button lets it shrink below its own words**, because it replaces the automatic minimum. The 40 px for fingers did
  that to every full row on a phone. `.btn` no longer shrinks on a touch screen; one whose text may wrap says `flex-shrink: 1`. (29 Dec 2026.)
- **A layout test that asks "is it inside the window?" misses squeezed controls.** `crampedControls` in `e2e/support/touch.ts` finds words that spill
  and controls that overlap. Run it over a whole sheet, not the top of it. (29 Dec 2026.)
- **Setting an `AudioParam` in the middle of sound clicks.** Glide to the new value over a few milliseconds (`gain-line.ts`), and remember that
  `cancelScheduledValues` in the middle of a ramp also jumps. (29 Dec 2026.)
- **A phone cannot do a laptop's sound work.** Nodes for each note add up with 64 notes ringing, and the smallest buffer leaves no slack. Put what
  notes share on one bus. (29 Dec 2026.)
- **Never nest repo gate writes.** `CoreRepo.locked()` takes `gate.write`, which waits while an exclusive section (a
  commit or rebase) is waiting, and an exclusive section waits for every writer. A `locked()` inside another `locked()`
  therefore hangs the server for ever if a commit asks for the gate between the two. Do one lock, release it, then take
  the next (`deletePiece` removes the piece, then prunes the setlists). (Delete piece, 4 Dec 2026.)
