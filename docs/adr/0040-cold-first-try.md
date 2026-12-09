---
title: Cold first try: the first whole pass of each day on a hard bit, kept beside the best
status: accepted
date: 2026-12-09
updated: 2026-12-09
---

# 0040 · Cold first try

## Context

A hard bit's chip shows the best speed ever reached (ADR 0032, 0018). A best is a peak: it is reached warm, after
the loop has been played over and over, and it says nothing about what the bit is like first thing, before warming
up. Dewi approved the idea on 9 Dec 2026: record the first whole pass of each day on each hard bit, per person, as
that day's cold first try, and show it beside the best. The two numbers together say how much of the peak is still
there on a cold start.

## Decision

1. **What counts.** The first **whole pass** of the bit on a local day (the pass listener only fires for a pass that
   ran from the loop's start to its end with no jump, speed change or loop change inside it, the same pass that can
   raise the best speed). A part-pass, a pause and a restart never count. The day is the player's **local** day
   (`dayOf` in `loop-ribbons.ts`, the same day the ribbons use), written as `YYYY-MM-DD`, so a pass at 23:59 and one at
   00:01 are on different days whatever the server's clock says.
2. **What is kept.** One `ColdTry` per bit per person: `{ day, at, speed, hand, clean? }`. `speed` is the pass's speed
   (a fraction, 0.65 for 65%), `hand` is the hand the pass counted for (ADR 0018, so a right-hand cold try is not
   compared with a both-hands one by eye), `clean` is `true` or `false` only when a judged mode saw the pass, and absent
   when none did. Only the **latest** is kept: the first whole pass of a later day replaces it. There is no history, and
   the day it was taken is in the tooltip.
3. **Clean means what the mode already means.** Rhythm: the pass reached the clean-pass accuracy setting (`isClean`).
   Self-check: no ❌ mark was pressed (`isClean` with the strict self-check accuracy of 1 or 0). Wait for me: no wrong
   key and no revealed note in any judgement of the pass (every Wait for me record is graded `perfect`, so its accuracy
   cannot say). With no judged mode, or a pass with nothing judged, `clean` is left out and the chip shows no tick.
4. **Varied-rhythm and any-key passes are skipped, not flagged.** The rule for the best speed already refuses both
   (ADR 0024, 0037): a pass in a varied rhythm is not the written rhythm, and a pass tapped on any key was not played.
   A cold try built from either would not mean "how the written piece was on a cold start". The simple choice was
   made over a flag: the skip is logged with its reason, and **the day stays open**, so the next whole pass that day
   in the written rhythm is the cold try. The imperfection: a player who only ever practises a bit in a varied rhythm
   has no cold try for it, which is the same gap the best speed has.
5. **The first recorded pass wins the day, whatever its speed.** It may be slower or faster than the best. A second
   pass on the same day never replaces it, and a pass on an earlier day than the one on record (the clock moved back)
   never does either. The rule is one pure function, `coldDue(stored, day)` in `packages/shared/src/cold.ts`, used by the
   client to decide whether to write and by the server to decide whether to keep, so a second device, or a pass that
   reaches the server late, cannot turn the first try of the day into the second.
6. **Stored beside the best, per person (ADR 0019).** The owner's cold try is the bit's `cold`; another person's is
   `coldBy.<person>`, exactly as `bestHand` and `bestHandBy`. `hardBitsFor` hands each person only their own as `cold`
   and never the map. Old `hard-bits.json` files have neither field and parse unchanged: nothing is migrated, a bit
   simply has no cold try until its next whole pass.
7. **Written by its own call, never by a list save.** `PUT /api/pieces/:id/hard-bits/:file/:bit/cold` with the
   `ColdTry` body; the commit reads "Hard bit 'The run' cold try 65%" (`… for <person>` for a second person). A
   whole-list or upsert save (`PUT …/hard-bits/:file`) **ignores** any `cold` or `coldBy` it is sent and keeps the stored
   ones, so a device that loaded the list earlier cannot overwrite the day's try, in the same way it cannot overwrite a
   best speed (`mergeHardBitsFrom`). A bit that is not there is a 404 and a malformed body a 400.
8. **Shown inside the existing hard-bit chip.** A second span, `🧊 cold 65%` (with ` ✅` or ` ❌` when `clean` is known,
   and `Right`/`Left` before the number for a one-hand pass), sits in the chip beside `🏆 best …`. It is a **sibling**
   of the best span, not part of its text, because the best span's text is asserted exactly by existing tests. Its
   tooltip says which day it was taken (as `Wed, 9 Dec`, the way the practice log writes a date, not as an ISO date),
   how long ago, the speed and whether it was clean, and that the next day's first whole pass replaces it. The text is
   short, never truncated (CLAUDE.md). The first version claimed that no Play-along control row gains a line; that held
   only when the cold try was already stored, because the span and the ribbon's `🎗️ ×N` span were rendered only once a
   pass had produced them, so on a bit's first whole pass of the day they appeared mid-play and, with several bits or
   in the Both view, could wrap the row and push the falling-notes canvas down. Both spans now sit in one
   `.hard-bit-extras` wrapper that is always there and reserves `30ch` (the widest cold text, with a hand and a tick,
   plus a count), so nothing in the row changes size when they appear. The cost is that each bit's chip is wider at
   rest; a count past five digits or a cold text wider than the reserve could still grow it, which the limits on
   both make unrealistic. The e2e `cold-try` layout test measures the rows and the canvas before and after a cold
   try lands, now also for a bit that had none and for three bits in the Both view.
9. **Practise today is unchanged.** `getTodayFacts` copies explicit fields of each bit, so the cold try never reaches
   `rankToday` and no ranking rule reads it. A unit test pins that. Ranking on a cold try would be a different idea
   and is Dewi's call.
10. **PDF hard spots (ADR 0038) have no cold try.** A spot is a bookmark with a target tempo and a best BPM typed in by
    the player; it has no passes, so there is no first whole pass to record. The feature is for Play-along hard bits
    only, and the docs say so.
11. **A failed write to a hard bit is visible where it happened.** For an add, a forget, a best or a cold try that
    fails, the row's `📌 Hard bits` label turns into a red `❌ Hard bits` (same width, so the row does not move) with the
    reason in its tooltip, the list is reloaded from the server, and the next write that works clears it. The sync pill
    still says `Could not save hard bits`, as it did before; what was missing was a mark on the screen the player is
    looking at, since the reload quietly put the list back.
12. **Logged.** Both outcomes log a `dewidebug` line from the client (the bit, the hand, the speed, whether it was
    clean and which day it replaces, or why nothing was recorded), and the server logs whether a cold try was kept or
    not kept because one was already on record for that day.

## Consequences

- A bit's cold number is only as honest as the "first whole pass": a player who warms up on a different bit first,
  or plays the loop with the music off before the first counted pass, has a warm cold try. Nothing can tell.
- The client writes optimistically (the chip shows at once) and reads the server's answer back, so if the server held a
  try for that day already (another device) the chip shows that one instead.
- The cold try costs one small write per bit per day.

## Alternatives considered

- **Flag varied and any-key passes instead of skipping them.** Rejected for now: it needs a second kind of cold try in
  the chip and a rule for which wins. Revisit if Dewi practises varied rhythms first thing and wants to see them.
- **Keep a history of cold tries.** Rejected: the question is "how cold is it now", the data repo is not a time series,
  and the ribbons already carry a per-bit history of rounds.
- **Append the cold text to the best span.** Rejected: it changes text that existing e2e tests assert exactly.
