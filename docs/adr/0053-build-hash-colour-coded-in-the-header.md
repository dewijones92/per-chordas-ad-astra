---
title: The header names the build, its short hash colour-coded per character so a photo identifies it
status: accepted
date: 2026-12-20
updated: 2026-12-20
---

# 0053 · The build hash in the header, colour-coded so a photo names the build

## Context

Dewi often shows Muse the app by photographing the screen, and the first question is which build he is
looking at: a fix merged an hour ago and a stale tab from last week look identical. The header's sync pill
says where the data lives, not which code is running. The server's `/healthz` already reports its version,
but a photo cannot read an endpoint, and the hash text alone would be seven tiny grey characters that a
phone photo of a screen blurs into mush.

On 20 Dec 2026 Dewi's idea: colour-code each character of the version string, so the build can be worked
out from the colours in the photo even when the letters themselves are unreadable.

## Decision

1. **The header shows the deployed build's short hash (7 characters) beside the sync pill**, as a row of
   chips, one per character (`apps/web/src/sync/BuildBadge.tsx`). The characters stay visible as bold
   monospace text: colour is the backup channel, not a replacement. The badge's tooltip and accessible
   label carry the full commit sha and, when known, the build date (`tips.build.version`).
2. **Each hex character has one fixed colour** (`HASH_COLOURS` in `apps/web/src/sync/build-info.ts`, the
   single place the mapping lives): a saturated chip background spread around the hue wheel, the character
   itself in black or white, whichever reads better on that colour, and an ink outline on every chip. The
   black/white split is a second, redundant channel: a colour misread in a photo still has to agree with
   the glyph and with which half of the palette it falls in.

   | Char | Colour  | Chip    | Text    |
   | ---- | ------- | ------- | ------- |
   | 0    | Black   | #000000 | #ffffff |
   | 1    | White   | #ffffff | #000000 |
   | 2    | Red     | #e6194b | #ffffff |
   | 3    | Orange  | #f58231 | #000000 |
   | 4    | Yellow  | #ffe119 | #000000 |
   | 5    | Lime    | #bfef45 | #000000 |
   | 6    | Green   | #3cb44b | #000000 |
   | 7    | Teal    | #008080 | #ffffff |
   | 8    | Cyan    | #42d4f4 | #000000 |
   | 9    | Blue    | #4363d8 | #ffffff |
   | a    | Purple  | #911eb4 | #ffffff |
   | b    | Magenta | #f032e6 | #000000 |
   | c    | Brown   | #9a6324 | #ffffff |
   | d    | Maroon  | #800000 | #ffffff |
   | e    | Grey    | #808080 | #000000 |
   | f    | Pink    | #fabed4 | #000000 |

3. **The hash is injected at build time, never fetched.** `apps/web/vite.config.ts` fills
   `VITE_COMMIT_SHA` (and `VITE_BUILD_DATE`, the commit's date) from the git checkout it is building —
   every CI build and local build runs in one — unless the environment already sets them. The Docker
   image has no `.git` (`.dockerignore` leaves it out), so its build stage takes the sha from the
   `APP_VERSION` build arg CI already passes (`0.1.<run>+<full sha>`), or from an explicit
   `COMMIT_SHA` arg when one is given. A build with neither (a container built by hand with no arg)
   shows `🛠️ Local build` instead of chips. A value that is not a 7–40 character hex string is
   ignored, so a misconfigured build falls back to the local-build label rather than printing
   nonsense. No workflow file changes were needed: the GitHub App used by Muse has no Workflows
   permission, so the injection deliberately lives in the Vite config and the Dockerfile, which it
   can change.
4. **No legend in the UI.** The mapping lives in `HASH_COLOURS` and in this ADR; a legend beside the
   badge would clutter the header for a reader who is almost always Muse, reading the photo against
   this table.

## Consequences

- Any photo of the header now names the exact build: read the seven chip colours (and letters, when
  they are sharp) against the table, and the short hash gives the commit.
- The palette is a fixed vocabulary, like the emoji in ADR 0017: changing a colour later would make
  older photos unreadable, so a colour changes only by superseding this ADR.
- The badge adds a fixed-width row of chips to the header on every page, next to the sync pill; the
  docked pill inside a piece does not carry it, because the header above it already does.
