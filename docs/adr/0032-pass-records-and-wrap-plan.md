---
title: Pass records, and a plan made at each loop wrap
status: accepted
date: 2026-12-04
updated: 2026-12-04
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
  The pass listener matches a pass to its bit by the span it played, not by the current loop. Shuffle and grow are
  exclusive: starting one stops the other.
- `Judgement.revealed` is an optional field nothing sets yet: the idea that reveals a note will set it, and
  `barBadness` already counts it.
- Not built, deliberately: a `'pause'` pass end. Pausing leaves the pass open and the next Play closes it as a jump,
  so a pass abandoned by pausing and then leaving the page is not counted by anything that reads pass records.
