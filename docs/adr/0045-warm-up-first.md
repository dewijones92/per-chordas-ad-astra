---
title: Warm-up first, pieces tagged warm-up lead Practise today and the timed session
status: accepted
date: 2026-12-12
updated: 2026-12-25
---

# 0045 · Warm-up first

## Context

Practise today (ADR 0025, 0038) ranks hard bits, hard spots and neglected pinned pieces by what is worst, and the timed
session (ADR 0039) walks that list in order. A warm-up (scales, arpeggios, an easy étude) is not worse than anything: it
is what you play first, before the hard material, so the ranking can never put it where it belongs. Dewi's idea of 12
Dec 2026 was that a piece tagged `warm-up` should always come first in both.

**Decided by Claude under Dewi's standing instruction to use sensible defaults** ("crack on, use sensible decisions"),
12 Dec 2026. Every default below is one of those choices; Dewi can overrule any of them.

## Decision

1. **The tag is the switch; there is no new data.** A piece is a warm-up when one of its tags, trimmed and lower-cased,
   is `warm-up`, `warmup` or, since 25 Dec 2026 (ADR 0058), `暖身`. `warm-ups`, `warm up` and `pre-warm-up` are not. The rule is one function, `isWarmUp(tags)`
   in `packages/shared/src/today.ts`, used by the facts (decision 2) and by the ranking (decision 3), so the two cannot
   disagree. Nothing is stored beside the tag: no schema change to the piece, the data repo or the resume state.
2. **The facts carry the tags, and list a warm-up piece whatever else it is.** `TodayPiece.tags` (the piece's own tag
   shape, `Piece.shape.tags`, default `[]` so an older server's answer still parses) and `getTodayFacts` now includes a
   piece that is tagged warm-up even when it is neither pinned nor has a hard bit or spot. This is the same `CoreRepo`
   in both back ends, so the static build gets it too.
3. **`rankToday` puts them first, in one place.** Both consumers read its answer: the library list renders it and the
   timed session's snapshot (`sessionItems` in `TodaySection.tsx`) is built from it, so extending the ranking extends
   both and no second sort exists. The answer is `[...warm-ups, ...ranked]`:
   - **They do not count against the list's limit.** The five-in-all limit (and the two-per-piece cap) apply to the
     ranked part only, so three warm-ups and a full ranking are eight lines.
   - **They are ordered by their own title** (`localeCompare`, then piece id), not by score. A warm-up has no score.
   - **A warm-up is one whole-piece item**, key `piece/<id>` (`pieceKey`), the same key a pinned piece has, so "✅ Done for
     today" and the done-today stamp work unchanged: a warm-up marked done leaves the list until the next local day,
     and comes back first thing then. A pinned warm-up is listed once, as a warm-up, never also as a pinned piece.
   - **Its own hard bits and spots still rank with the rest.** A warm-up piece is not special beyond its own line; if
     one of its bits is slow, that bit is suggested like any other. (The alternative, hiding a warm-up piece's bits, would
     silently drop practice that was due.)
   - **Nothing else rests it.** A pinned piece rests three days after it was practised; a warm-up does not rest on
     practice, only on "Done for today", because a warm-up is daily by definition and the player decides when it is done.
4. **The line says what it is.** `TodaySuggestion.warmUp` is `true` for these. The line reads
   `🎼 Scales: last practised 2 days ago` (or `not practised yet`) and carries a `🔥 Warm-up` marker
   (`strings.library.today.warmUpMarker`, with a tooltip saying why it is first) before the link. The marker is the only
   sign; a piece's page and card are unchanged.
5. **The timed session needs nothing of its own.** Its items are the list's items in order, so the warm-ups are its
   first items.
6. **Per person.** Tags are the piece's and shared, but "done for today" is per person (the resume state, ADR 0019), so
   Dewi marking a warm-up done does not hide it for his wife.

## Consequences

- A library with a piece tagged `warm-up` always has a Practise today section, even with nothing else to suggest.
- A warm-up that is never marked done stays at the top every day, however much it was played. That is the point; the
  button is the way to say "enough".
- The facts grow by the tag list of each listed piece (at most 30 short strings).
- The ranking's other rules are untouched, and so are their tests.

## Alternatives considered

- **A `warmUp` flag on the piece.** Rejected: a second place to say the same thing as a tag, a schema change, and a new
  control, where the tag box already exists and already shows in search.
- **Count warm-ups against the limit.** Rejected by the brief: five ranked items should still appear.
- **Hide a warm-up for the rest of the day once it has been practised.** Rejected for now: "practised" is only known for
  logged time, and the explicit button is honest. Revisit if the daily "Done" press is a nuisance.
