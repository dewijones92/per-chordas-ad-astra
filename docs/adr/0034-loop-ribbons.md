---
title: Loop ribbons on the bar strip
status: accepted
date: 2026-12-08
updated: 2026-12-09
---

# 0034 · Loop ribbons on the bar strip

## Context

Dewi loops a lot, with A and B markers anywhere, often part way through a bar, and wanted to see which stretches he
has looped and how often. The bar strip already shows trouble spots by bar (ADR 0032), but a stretch is not a bar: a
loop from bar 5 beat 2 to bar 7 beat 1 is one thing to practise, and nudging an end by a beat is the same thing.

## Decision

- **A ribbon is one looped stretch, from its exact start to its exact end**, drawn in a lane row under the bar cells
  (24 px: a 2 px pad and two 11 px lanes, so the canvas goes from 30 to 54 px while the feature is on) at
  `(bar + beat ÷ beats in the bar) × 22 px`, never under 6 px, with `×N` inside only when it fits.
- **Identity is the written bar, not the play-order bar.** A span is keyed by its first and last written measure, the
  beats at either end (0 when a whole-bar edge) and how many bars it covers: `4.1-6.0x3`. Both times through a repeat
  share one count, the ribbon is drawn at every place the span comes in play order, and clicking loops the place that
  was clicked. A span that only makes sense in one pass of a repeat is still keyed by its written ends, so it is drawn
  wherever those ends and that length line up.
- **What counts is one whole round, start to end**, the rule best speed already uses. Plain and Rhythm credit a pass
  the transport reports (`player.setPassListener`); Wait for me credits a settled pass that ended at the wrap and began
  and ended at the loop's own start and end; with Grow the loop only passes of the whole A–B goal count; with Shuffle each
  pass counts for the bit it played. The span is recovered from the pass's seconds with `loopFromSeconds`, which
  returns nothing unless it round-trips exactly to a beat-aligned loop, so a pass that is not on the beat grid counts for
  nothing and says so in the log. The first pass of a loop that is started from before its start is not whole and is not
  counted.
- **A new span with both ends within one beat of an existing ribbon that is not a hard bit moves that ribbon** to the new
  ends and keeps its count (the closest one if several are near). A hard bit never moves; a span near a hard bit is
  its own ribbon. The old key is written to `loopedGone` (below) so another copy of the state cannot bring it back;
  before 9 Dec 2026 this paragraph claimed a move never leaves a trail, and it did, because the merge was a union
  that resurrected the old key with its old count.
- **The count is all-time and never drops.** A ribbon is solid while it was looped in the last 14 days, hollow (dashed)
  from 14 to 45 days, and off the strip after 45 days; it stays stored and comes back with its count when looped again.
  A hard bit never fades. Colour is four blues by count (1–4, 5–14, 15–39, 40+), a hard bit has an ink outline and the
  loop that is on has a sun border, which keeps it apart from the coral trouble band.
- **Two lanes, packed greedily by priority:** the active loop, then hard bits, then the most recently looped, ties by
  key. A ribbon takes a lane only if every place it comes fits there with a 1 px gap. One that fits neither is not drawn;
  the count of those is `data-ribbons-hidden` on the canvas and a `dewidebug ribbons laid out` log line.
- **Stored per person in the resume state, per music file** (`looped`, ADRs 0013 and 0019): spans of
  `{ range, passes, top, last, day, dayPasses }`. The app writes at most 60 spans a file, pruning the oldest unpinned
  first, and `mergeResume` keeps at most 120. Nothing changes in `hard-bits.json`. Static hosting reads and writes the same
  resume state, so `privacy.html` names it.
- **It has its own merge, not the newest stamp.** Counts only ever go up, so two devices that looped the same stretch
  must not lose each other's rounds the way a newest-wins entry would: per span, the larger `passes` and `top`, the later
  `last`, the later `day` with its `dayPasses` (the larger when the day is the same, never a sum).
- **A retired key leaves a tombstone** (`loopedGone`, per file: key to the time it was retired, at most 120 a file, the
  newest kept, absent in older files and read as empty). A key is retired when a span moves to new ends or is pruned
  off the 60-span cap. The merge drops a span from either side when its tombstone is the same or later than the span's
  `last`, before it takes the union, so a stale copy's higher count cannot resurrect it; a pass looped after the
  retirement has a later `last` and brings the ribbon back with only its own count. `mergeResume` merges the
  tombstones by the later time, so the server's answer, which the client writes back, stays stable.
- **One toggle, default on:** **🎗️ Ribbons** in the Show row (`prefs.ribbons`). Counting continues while it is off, so
  nothing is lost; only the drawing and the hard-bit chip count are hidden.
- **Where else it shows:** the hard-bit chip gains its count, and the practice log's note reads
  `looped bars 12–16 ×23` (this session's rounds). A ribbon is clicked to loop it, or the hard bit if it is one, and
  right-clicked for **📌 Save as hard bit** in the shared loop menu. Not in v1: the notation strip, the falling notes'
  bar edge, the library card and the audio looper.

## Consequences

- A span retired on one device stays retired on the others (the tombstone above). A tombstone older than the newest
  120 for a file is forgotten, so a very old retired key can come back from a copy that never synced; the 120 ceiling
  still bounds the file. Trouble spots, which never delete, are unchanged.
- A ribbon is keyed by written bars, so a file replaced under the same name keeps its ribbons until they age out, as
  trouble spots do; a span whose written ends no longer exist is counted as not on this score and not drawn.
- The strip is 24 px taller while the feature is on, so anything that measured it has to read the canvas rather than
  assume 30 px (the specs that click it do so within the first 30 px, which has not moved).
- A span that is part of a repeat can be drawn twice, and the active loop is marked only at the place that is looping.

## Alternatives considered

- **Keying by play-order bar:** rejected; the second time through a repeat would not share the first's count.
- **Counting every pass, whole or not:** rejected; a pass that started part way in is not the stretch practised, and
  best speed already insists on whole rounds.
- **Whole-bar ribbons only:** rejected; Dewi loops beat to beat, and a bar-sized ribbon would over-claim.
- **Putting the count in `hard-bits.json`:** rejected; most loops are never saved as hard bits, and the file is shared
  between people.
- **A newest-wins entry like the trouble spots:** rejected; two devices would overwrite each other's counts.
