---
title: Interleaved rounds, a timed session that walks its list twice at half the time
status: accepted
date: 2026-12-12
updated: 2026-12-12
---

# 0046 · Interleaved rounds in the timed session

## Context

A timed session (ADR 0039) gives each item its minutes in one block. Interleaving, coming back to an item after
others, is the usual way to make what was practised stick: two short visits to each item instead of one long one. Dewi's
idea of 12 Dec 2026 was a "🔁 2 rounds" switch beside the session minutes: each item's minutes are halved and the
list is walked twice, in the same order.

**Decided by Claude under Dewi's standing instruction to use sensible defaults** ("crack on, use sensible decisions"),
12 Dec 2026. Every default below is one of those choices; Dewi can overrule any of them.

## Decision

1. **The switch is a tick box beside the minutes, off to begin with, and remembered per person.** `🔁 2 rounds`
   (`strings.session.twoRounds`) in Practise today's session row. Its value is `sessionRounds: { on, at }` in the resume
   state, the way `sessionMinutes` is (ADR 0010, 0013, 0019): per person, outside git, newest stamp wins, `null` (off)
   when never set, sent by the changes-only push. It shares one schema (`switchSetting`) with `learnKey` and
   `scoreFocus`, which were the same `{ on, at }` shape written out twice.
2. **The pure machine does the work; the component only shows it.** `startSession(items, minutes, now, rounds)` in
   `apps/web/src/practice/timed-session.ts` takes `rounds` (`1` or `2`, default `1`, so every existing caller and test is
   unchanged). With two rounds it repeats the snapshot, `[...items, ...items]`, so every other function of the machine
   (`nextItem`, `isLastItem`, `summaryOf`, `endSession`) already does the right thing on a longer list and none was
   forked. `perRound` (the snapshot's length) and `rounds` sit in the state; `roundOf(state)` is
   `floor(index / perRound) + 1`.
3. **Halved, rounded half up to a whole minute, never under one.** `halfMinutes(m) = max(1, floor((m + 1) / 2))`, in
   integers: 5 becomes 3, 4 becomes 2, 1 stays 1, 60 becomes 30. The setting is clamped to 1 to 60 first, as before. So
   two rounds of an odd number of minutes take a minute more than the one-round session, and two rounds of one minute take
   twice as long: the floor of a minute is the cost of keeping a countdown that means something. That halved number is the
   state's `minutes`, so Next gives each item of both rounds the same time, and `➕ 2 more minutes` stays two minutes
   for the item it is pressed on.
4. **Round two is the same list in the same order,** the warm-ups (ADR 0045) included, so a warm-up is played at the start
   of each round. The snapshot is taken once, when Start is pressed, and is not re-ranked between rounds (ADR 0039
   decision 2), so an item that rests for a day after round one is still in round two.
5. **The header says the round.** With two rounds the card's title carries `🔁 Round 1 of 2`, then `🔁 Round 2 of 2`
   from the first item of the second pass (`strings.session.round`, test id `session-round`). With one round nothing is
   added. The item line keeps counting over the whole walk, `📌 3 of 4: …`, and the summary counts the whole walk,
   `✅ 4 of 4 items`, so a two-round session of two items reads as four.
6. **The countdown, chime, finishing a looping pass, Next's confirmation of an unkept take and the minutes spent are
   unchanged.** Round two's first item is opened the way any item is (the piece route is keyed by the open counter, ADR
   0039 decision 10, so a piece that is also round one's item remounts and re-reads its bit or spot).
7. **The switch is read when Start is pressed.** Ticking it during a session changes the next session, as the minutes do.

## Consequences

- A session of N items has 2N steps, each at half the time, so it takes about as long as the one-round session, or a little
  longer when the minutes are odd or small (decision 3).
- The summary's item count is of steps, not of distinct items; the title of the card says which round it was in.
- The switch costs one stamped value in the resume state.

## Alternatives considered

- **Round two only for items that were not mastered.** Rejected: the list is already what needs work, and a rule for who
  gets a second visit would be a new ranking.
- **A third round, or a free number.** Rejected for now: the brief is two, and `SessionRounds` is the one type to widen.
- **Floor instead of round half up.** Rejected: 5 minutes would become 2 and 2, a fifth of the time lost; half up loses
  none.
