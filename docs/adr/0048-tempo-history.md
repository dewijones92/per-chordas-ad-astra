---
title: Tempo history, a line in the practice log for each new best and a chart opened from the chip
status: accepted
date: 2026-12-12
updated: 2026-12-12
---

# 0048 · Tempo history for a hard spot and a hard bit

## Context

A hard spot (ADR 0038) and a hard bit (ADR 0018, 0040) each keep one number, the best, raised only when it is beaten. A
plateau cannot be told from steady progress: the chip says `60 of 100 bpm` today and the same next week, with no picture
of how it got there or how long it has stood still. Dewi asked for a small chart of the best per day over past weeks,
opened from the chip. This was decided by Claude under Dewi's standing instruction (12 Dec 2026) to use sensible
defaults; each choice below is Claude's, not Dewi's.

## Decision

1. **One practice-log line for each new best, in the file the log already has.** There is no new file (ADR 0002's
   batching and ADR 0019's per-person rules apply as they stand). The line is its own shape, `BestMark`
   (`packages/shared/src/schemas.ts`): `kind: 'best'`, an `id`, `pieceId`, `startedAt`, a `key`, a tempo (`bpm`, a hard
   spot) or a speed and hand (`speed`, `hand`, a hard bit), never both, and `who` for anyone but the owner, as sessions
   carry it. `key` is `bitKey(pieceId, file, id)` from `today.ts`, the same key the tried and done-today stamps use,
   so a spot and a bit is named one way everywhere.
2. **A best line is never practised time.** It is not a `PracticeSession` (that needs a duration of at least a second
   and a note; the two schemas parse neither's line), so the totals, the streak, "last practised", the four-week chart,
   the BPM chart and Practise today, which all read `listSessions`, never see it. `listSessions` recognises a best line
   and leaves it out quietly (a debug count), where a line that is neither still logs the `invalid line skipped` error,
   so a corrupt line is still found. `listSessions` and the new `listBests` share one reader of the month files
   (`CoreRepo.readLog`).
3. **Written once, where a best is actually raised, inside the piece's lock.** Both raise-only routes, `putHardBitBest`
   and `putBookmarkBest`, write the line in the branch that raises the number, after the piece file is written
   (`CoreRepo.logBest`), so a best that is not faster, is refused or names nothing writes nothing, and the two routes
   cannot drift. It is appended directly with `appendLine` while the piece lock is held and without taking the log
   lock, so no `locked()` is nested (CLAUDE.md, never nest repo gate writes). `appendLine` is one atomic append on each
   store. A line that fails to append fails the save, so it is never swallowed.
4. **A hard bit's line always records its hand**, `both` included, so the chart can tell the whole-piece series from a
   one-hand series. The hard bit's one-hand bests are logged with their hand but are not charted (below).
5. **It shows as 📈 History, a button on each chip, opening a popover.** The hard spot's controls in the jump bar and
   each hard bit's chip row in Play-along carry it (`TempoHistory.tsx`, one component for both, so the two ways in
   cannot differ). The popover is portalled to the body and fixed beside the button (placed under it, above when there
   is no room, clamped to the window with `clampMenuPosition`), because the jump bar is a single clipped scrolling line
   and nothing may appear or vanish above the score (CLAUDE.md); it takes no room in the row it opens from. The button
   is always there, so the chip row does not change size when a history appears. It closes with the button, Escape,
   `👍 Close`, a press outside it, or the window being resized; scrolling leaves it where it is.
6. **The chart is the BPM chart, extended.** `BpmChart` takes a `unit` (`bpm` or `percent`, with its own screen-reader
   wording) and the text to show when empty; `stats.ts` derives the points (`bestPerDay` is the one place that keeps the
   highest of each local day, shared with `bestBpmByDay`; `spotHistory` and `bitHistory` choose a key and a value).
   Each opening asks the server again (`GET /api/bests?pieceId=`, or the browser build's `listBests`), shows ⏳, then the
   chart, or `❌` with why and a Retry, or a line saying nothing has been beaten yet.
7. **Per person.** `listBests` filters on the person exactly as `listSessions` does: your own lines and, for the owner,
   the lines from before there were people. Dewi and his wife never see each other's history.

## Consequences

- The chart is the best **per day**, so a spot raised twice on one day is one point (the higher), and the popover's line
  counts the raises: `📈 2 new bests on 1 day`. A day with no new best has no point; the line joins the days that have
  one rather than drawing a flat stretch.
- A hard bit is charted in percent of speed, both hands together, not in bpm: its best is a speed (ADR 0018). A bit's
  one-hand bests are in the log but not drawn; a chart per hand is a possible later addition.
- Bests from before this change are not in the history (nothing was logged); the history starts with the next raise.
- The log can now hold lines that are not sessions. Anything new that reads the log must go through `listSessions` or
  `listBests`, never parse the files itself.
- The "ignores other people" rule is tested where the filter lives, on the server (`best-history.test.ts`,
  `best-history-http.test.ts`), not in the web derivation, which only ever sees its own person's lines.
