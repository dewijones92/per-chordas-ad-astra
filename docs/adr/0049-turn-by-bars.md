---
title: Hands-free page turn by bars, the metronome's own bar count turning the PDF page
status: accepted
date: 2026-12-12
updated: 2026-12-12
---

# 0049 · Hands-free page turn by bars

## Context

Playing from a PDF with the metronome running, the hands are on the guitar, so a page turn is a key or a click at the
wrong moment. The metronome already counts bars (`Tick.bar`, zero-based, from the scheduler), and a page of a score
holds a known number of bars. Dewi asked for the page to turn by itself at the end of its bars, with a small countdown.
This was decided by Claude under Dewi's standing instruction (12 Dec 2026) to use sensible defaults; each choice below
is Claude's, not Dewi's.

## Decision

1. **The bars on a page are a fact about the score, kept on the piece and saved one page at a time** (ADR 0041).
   `Piece.pageBars` (optional, absent when empty) is `{ <file>: { <page>: bars } }`, bars a whole number from 1 to 64.
   `PUT /api/pieces/:id/page-bars/:file/:page` with `{ bars }` (null clears) is the only way it is written
   (`CoreRepo.putPageBars`, under the piece lock on a fresh read, answering the piece). The same bars as before, or
   clearing a page that has none, writes and commits nothing; a score the piece does not have is refused (422); a bad
   count or page is a 400. Removing a score takes its page bars with it. It is shared by both people, as bookmarks are,
   and it leaves the piece's changed time alone, as a hard spot's tempo does: it is a setting, not an edit. The commit
   reads `Page 2 of etude.pdf turns after 8 bars in 'Etude'`.
2. **Whether to turn by bars is a preference, per piece and per person, in the resume state** (ADR 0013).
   `turnByBars: { <piece>: { on, at } }`, default off (empty), newest stamp wins per piece, only changed pieces are sent,
   and the entry goes with its piece (`pruneResumeForPiece`). It is not on the piece, so the owner turning it on does
   not turn it on for his wife.
3. **The count is the metronome's own ticks.** A pure module (`score/turn-by-bars.ts`) holds the maths: a page's turn is
   due on the last beat of its last bar (beat index `first + bars × beatsPerBar − 1`), pages chain one after another from
   the page on screen, and a page with no bars set ends the chain, since nothing says when to turn after it. `TurnByBarsRun`
   is a small observable (no React) that is fed `(tick, running, enabled)` and calls back `turn()` when a turn is due;
   `useTurnByBars` feeds it from `useMetronome()` and the score's handle, and `PiecePage` shares the one run between the
   score and the dock.
4. **A turn is due when the beat has been reached, not only when it is seen.** The provider publishes the latest tick on
   each animation frame, so a tick can be skipped. The run counts the turns due by the beat index it sees, so a skipped
   last beat still turns on the next tick seen, and each page turns once.
5. **Counting starts at a bar line, on the page on screen.** When the metronome starts (or Turn by bars is switched on
   while it runs), the page on screen is read once (`ScoreViewerHandle.position`) and the bar being played is bar 1 of
   it: the start of the run's first bar for a start (so a first tick seen a beat late does not shift the turn), or the
   start of the current bar for a switch-on. A page the person turns by hand during a run does not restart the count;
   stopping the metronome, switching Turn by bars off or leaving the piece does.
6. **The turn is the existing one.** `ScoreViewerHandle.turn(1)`, which uses `turnTarget` in `score/turn.ts`, is called,
   so a turn scrolls exactly as the `→` key does and shares its in-flight handling. It is user-driven for the resume
   position (the person chose it), so the new place is remembered. In **Page** layout that is the next page; in **Width**
   it scrolls by a screenful as the key does, and in **Two** it moves to the next row, so the counted page and the page
   on screen can drift apart there. Turn by bars is meant for Page layout.
7. **Where it lives.** The per-page number field is a small box in the top-left corner of each page (beside the existing
   `🔄 Turn` in the top-right; there is no other page-turning control), absolutely placed so nothing resizes; it
   appears only while Turn by bars is on. It saves when the field is left or on Enter, ⏳ then ✅ or ❌ beside it, an
   empty field clears the page, and 0, 65, 2.5 and the like say `⚠️ 1 to 64` and save nothing. The `📖 Turn by bars` button
   and the countdown (`📖 Turn in 2 bars`, `📖 Set the bars on page 2 to turn it` for a page with none, nothing on the
   last page) are in the dock's Metronome section, not above the score, so the score area never changes size. No key was
   added (ADR 0020).

## Consequences

- The first bar of a run counts as bar 1 of the page; a page that begins on a pickup or a repeat is entered as the
  number of bars the metronome will play on it, so the number is the player's to set, not read from the score.
- The metronome's own gap click, trainer and ladder change nothing here: the count is bars of the tick stream. A change
  of beats per bar while it runs is read on the next tick.
- Turning by bars is per score file: another PDF on the same piece has its own page bars.
- The countdown and the turn depend on the piece page being open with the score showing; Notes-only view has no score and
  no control.
