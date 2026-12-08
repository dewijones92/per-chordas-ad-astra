---
title: Pass records, and a plan made at each loop wrap
status: accepted
date: 2026-12-04
updated: 2026-12-08
---

# 0032 · Pass records, and a plan made at each loop wrap

## Context

Several practice ideas (a clean-pass gate on the speed-up, timing bias, trouble spots, growing the loop, shuffling
hard bits) need to know how a pass over the music went, and some need to change the next pass's speed or loop at the
moment the loop wraps. Until now the judged modes kept only running totals, and the transport fixed the next pass's
speed by itself when it scheduled the wrap.

## Decision

- **A pass record** (`music/pass-record.ts`): `PassRecord { index, from, to, speed, ended, judgements }`, where each
  `Judgement` is one note (Rhythm: one per pitch of a target, with `grade`, and `offsetMs`, the signed real milliseconds
  early (negative) or late; a wrong press is a judgement with no note) or, in Wait for me, one per target with
  `wrongs`, `waitedMs` and no timing. `passAccuracy` is hits over everything judged (the same formula as the Rhythm
  card's accuracy), `isClean` is that at or above a threshold with at least one judgement.
- **Both judged sessions emit records.** `RhythmSession` and `WaitSession` keep the judgements of the open pass and call
  `onPass` when it closes: at a loop wrap (`ended: 'wrap'`, Rhythm from the gate's `looped`, Wait from `wrapped`), when
  playback finishes, or when the player jumps away from a pass that has judgements. `RhythmSession.provisional(to)` is
  the open pass so far, leaving targets nobody has played and whose window is still open out; `targetsBetween` counts
  the targets in a span. A pass with no judgements is not announced when it is left by a jump.
- **One target type**: `WaitTarget` is `RhythmTarget`, so both modes know each target's notes (and through them the bar
  and the hand).
- `useWaitForMe` takes an `onPass` callback. It no longer takes the loop: the sessions are told which loop ended and
  which one follows when a wrap happens (below), so they follow a loop that changes at the wrap.
- **A wrap plan** (`Transport.wrapPlan`, `PianoPlayer.setWrapPlanner`). When the transport schedules a wrap (up to
  0.15 s before it happens) it asks the plan for `{ speed, loop }` for the next pass. With no planner it keeps today's
  behaviour (`defaultWrapPlan`: the ramp's next speed, the same loop), so nothing changes until an idea sets one. The
  notes transport and the click transport both reach the same wrap, so the player caches one answer per wrap time and the
  planner (which may count passes) runs once per wrap.
- **The wrap is reported with the loop that ended and the loop that follows.** `Transport.takeWrapped` (and
  `takeWraps`, which maps it to the ended loops) replaces the player's old position-drop detection: the gate's
  `wrapped(ended, next)` and `looped(ended, next)` and the `loop` event fire from it, so a planner that changes the loop
  still ends the right one and the sessions rewind to the start of the next one (`RhythmSession.passEnded(loop, now,
next)`, `WaitSession.wrap(loop, now, next)`; both default `next` to the loop, so a plain wrap is unchanged). A loop
  that grows backward needs this: the pass closes at the old span's end and the next begins at the new span's earlier
  start. `takePasses` now returns `{ speed, loop }` for each whole pass.
- **A press delivers due wraps first.** The pump notices a played wrap only every 25 ms, but a key is judged the moment
  it is pressed, so a press just after a wrap used to reach a session still on the old pass (graded wrong, then its
  chord counted missed). `PianoPlayer.deliverDueBeforeJudging()` runs the same delivery as the pump tick (`takeWraps`,
  then `takePasses`, the `loop` event order unchanged) for the current audio time, and the Rhythm press path calls it
  before judging; the log line says `via: 'press'` or `'pump'`. Wait for me needs no such call: its session is rewound
  by the gate's `wrapped`, which fires when the wrap is scheduled, not when it is played.
- **An early press belongs to the next pass** (4 Dec 2026, spec G0a's second half). People play a loop's downbeat a
  little early. Without this, a press just before the played wrap matched nothing in the open pass and was graded wrong,
  then the next pass's first note was missed; and a press during a count-in arrived while the player was not judging and
  was dropped, so a four-note loop topped out at 60% (no count-in) or 75% (count-in) and the clean gate never advanced.
  `Transport.passAhead` / `PianoPlayer.passAhead()` say when the next pass starts: `{ start, seconds, speed, pending }`,
  from the held anchor during a count-in or the first start (`pending: false`, the session has already rewound), from the
  scheduled wrap, or from the loop end when no wrap is scheduled yet (`pending: true`, still inside the old pass). In
  Rhythm a press that matches nothing in the open pass, or that arrives in a count-in, and that is within `GOOD_SECONDS`
  before that start is judged against the next pass's first targets at a virtual position `start - seconds * speed`, so
  it grades `perfect` or `early` with a negative offset (the timing bias sees it) and is not also graded wrong.
  `RhythmSession.pressAhead` is the count-in entry, `judge` takes the same `ahead` for the loop case. When the pass is
  still open the credit waits in `upcoming` and `passEnded` hands it to the new pass after the rewind, so the rewind does
  not wipe it; any other rewind (a seek, a jump) drops it. A press that matches nothing in the next pass either is
  ignored in a count-in and wrong in a loop, as before. A normal match in the open pass always wins over an early credit.
  Known edge: before the wrap is scheduled (0.15 to 0.18 s before it) the next pass is assumed to be the current loop at
  the current speed, so a planner that grows the loop backward can make that sliver credit a note of the old span. In
  any-key mode a press in a count-in or the early window sounds the target's pitches when it can be credited, and is
  silent when it cannot.
- **Setting the loop it already has is a no-op** (`Transport.setLoop` returns whether anything changed), so a React effect
  that mirrors `prefs.loop` cannot restart the pass a planner has just started.
- `PianoPlayer.speedNow()` is the speed playing now (the transport's `speed` is already the next pass's once a wrap is
  scheduled), and the judged modes use it. `previousPassSpeed` is the inverse of `nextPassSpeed`.
- **The clean-pass gate is the first user of both** (`music/clean-gate.ts`). At the wrap the planner asks
  `CleanGate.plan` for a verdict from `RhythmSession.provisional(loop.end)` (`advance`: the ramp's next speed, `hold`,
  or `back`: `previousPassSpeed`, floored at the speed Play was pressed at); a pass is clean when it started at the
  loop start and `isClean` holds, and `runs` clean passes in a row are needed. The settled record arrives later in
  the same pump tick (`CleanGate.settle`, from `onPass`), restarts the run if it disagrees with the decision, and is
  what the pass listener checks before raising a hard bit's best speed. The planner returns null (so the plain ramp
  runs) when none of the player's notes are in the loop. The gate needs Rhythm and the ramp; unticked it is not
  installed, so nothing changes.
- **Timing bias is the second user** (4 Dec 2026). `RhythmSession` also keeps every timed hit since the last reset or
  Start again (`timed()`: the judgements with an `offsetMs`, across all passes, since the pass records are cleared
  as each one closes), and `timingBias(judgements, sideOf)` in `pass-record.ts` returns the median offset rounded to 5 ms
  overall and per hand (needing `BIAS_MIN_HITS` = 8 hits, and 8 for both hands before either hand is shown; `sideOf` is
  null unless the lanes are hands). `useWaitForMe` exposes it as `bias` while Rhythm is on and not playing, and the result
  card shows it. `median` moved from `tuner/notes.ts` to `ui/numbers.ts` so `music/` does not import from the tuner.
  No stored data.
- **Trouble spots are the third user** (4 Dec 2026). `barBadness(pass, barOf)` says, for each written bar a pass judged
  anything in, why it went badly (a missed or wrong note; Wait for me's wrong key; a wait of 2 s or more; a reveal), or
  that it went well, with a bar found from a judgement's `at` (a wrong press is where it was pressed). A written bar
  played twice in one pass gets one verdict. `nextHeat` keeps `heat · 0.7 + 0.3` per bad play and `heatLevel` shows a bar
  from its second play at 0.25, 0.5 and 0.75; `worstRun` picks the hottest shown bar and widens it over shown
  neighbours. `PlayAlong` feeds every settled pass, from either mode and whatever closed it, through them and saves the
  result with `rememberTrouble` (resume state, per person, ADR 0013 and 0019).
- **Growing the loop is the fourth user** (4 Dec 2026). `music/grow-loop.ts` has the pure `firstSpan`, `grown` and
  `isWhole` (built on the `loop-range.ts` helpers, one bar or one beat a step, forward or backward, stopping at the goal)
  and `GrowLoop`, the session state: the span, a snapshot for `useSyncExternalStore` (`useGrowLoop`), and a reason
  logged for each reset. The goal is simply the loop you set (`prefs.loop`); `grow`, `growBy` and `growDir` are
  preferences, the span is not. **One planner**: when growing or gating, `PlayAlong` installs a single wrap planner. If
  the finished span is not the goal it judges the pass (`judgePass` for Rhythm, `WaitSession.check` for Wait for me,
  nothing for no judged mode, which counts as clean; a span with none of your notes also counts as clean), advances
  `GrowLoop`, and returns `{ speed, loop }` with the speed held; once the span is the goal it hands over to the
  clean-pass gate (or the plain ramp). Two planners would have raced for the one answer per wrap. `judgePass` was
  extracted from `CleanGate.plan` so the accuracy is not worked out twice. The pass listener raises a hard bit's best
  only for a pass whose loop equals the goal in seconds (`sameLoopSpan`), so no extra state says "this pass was whole".
  A clean pass is judged about 0.15 s before the wrap, like the gate's, so a Rhythm note in that last window is not in
  the verdict. The span resets when a loop or hard bit is chosen, the goal or the settings change, grow is ticked again,
  or a seek lands outside the span; a pause keeps it.
- **Shuffling hard bits is the fifth user** (4 Dec 2026). `music/shuffle-bag.ts` has the pure `nextBag` (a Fisher–Yates
  shuffle of every bit id that never opens with the bit just played, the random function a parameter), `ShuffleRun`
  (the bag, the pass count and `advance()`, returning `{ bit, pass, left }`) and `ShuffleStore`, the session state for
  `useSyncExternalStore` (`useShuffleRun`). It is not a preference and is never saved. **Still one planner**: while
  shuffling, `PlayAlong`'s single planner takes the shuffle branch before grow and the gate: it calls
  `ShuffleStore.advanceAt(wrapAt)`, which advances once per wrap time (so the effect re-installing the planner inside
  the 0.15 s window cannot skip a pass), and returns `{ speed, loop }` with the speed held and the loop the next bit's
  (the same one while its passes last). With the clean gate on the planner still runs `CleanGate.plan` and ignores its
  verdict, so the settled pass can still raise a hard bit's best speed. The planner also sets the loop preference to the
  next bit's loop as it moves (about 0.15 s before the wrap, not at the `loop` event, which carries no loop; an effect
  copying the store into the preference was rejected as setState in an effect), deleting a hard bit does the same from
  its handler, and the loop-goal effect does not re-seat the
  judged sessions for a move the planner made (`consumeMove`), because the gate's `looped(ended, next)` already told them.
  The pass listener matches a pass to its bit by the span it played, not by the current loop (8 Dec 2026: this used to
  be so only while shuffling; with a plain loop it matched the loop that is on now, so clicking another bit's chip just
  after a pass ended could raise that bit's best with the pass that had just finished; `findLoopBySpan` in
  `loop-range.ts` is the one lookup, for every mode). Shuffle and grow are exclusive: starting one stops the other.
- **A wrap that is cancelled before it plays is given back** (8 Dec 2026). The transport commits the next pass's speed
  and loop when it schedules a wrap, up to 0.15 s early, while the page's speed box follows only the played `loop`
  event. A pause, a seek or a change of loop (the transpose and the parts changes seek) in that window drops the
  scheduled wrap: `Transport.dropWraps` now puts the speed back to the pass that was ending (each scheduled wrap
  remembers it as `before`), so the next Play does not step the ramp a second time for one pass. A speed the user sets
  wins over the restore. The loop is not put back: a planner that grew or shuffled the loop has already moved its own
  state and the page's loop, and the transport's loop matches them. The planner is asked again for the wrap that
  follows, so a counting planner (the shuffle's pass count, the clean gate's run) sees that pass twice; the shuffle's
  known edge above is the visible case.
- **Whether a wrap is waiting is the transport's fact, not a flag in the player** (8 Dec 2026). The player's hold test
  needs "no scheduled wrap not yet played", because the gate's limit has just been re-aimed at the next pass.
  It used to be a `wrapPending` flag set when the transport scheduled a wrap and cleared only when the wrap played or the
  player released a hold, so a cancelled wrap left it set and Wait for me never held again until a later wrap played
  (never, with no loop). It is now `Transport.wrapScheduled`, which a delivered or dropped wrap clears.
- **The notes transport is pumped before the click transport** (8 Dec 2026). The note transport's `onWrap` is what tells
  the gate to re-aim its limit, and the click transport reads that limit as it schedules. Pumped first, the click
  transport scheduled the next pass's first click at the wrap, in the same tick, before the limit moved; the player then
  held at the loop start and on release scheduled that click again. Now the click transport meets the new limit and
  schedules nothing past it.
- `Judgement.revealed` is an optional field nothing sets yet: the idea that reveals a note will set it, and
  `barBadness` already counts it.
- Not built, deliberately: a `'pause'` pass end. Pausing leaves the pass open and the next Play closes it as a jump,
  so a pass abandoned by pausing and then leaving the page is not counted by anything that reads pass records.
- **A third session emits records: Self-check** (8 Dec 2026, [ADR 0035](0035-self-check.md)). `SelfCheckSession` closes a pass at the same moments as the other two and emits one judgement per bar, `wrong` on a marked bar, with `selfCheck: true` on the record; `passAccuracy` is then 0 or 1, so the gate, clean-only Grow, hard-bit best speeds and Trouble spots need no change beyond reading a different probe (`CleanProbe` is picked by mode).
