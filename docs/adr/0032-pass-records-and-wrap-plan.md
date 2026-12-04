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
- `useWaitForMe` takes `loop: { start, end } | null` (it was only the start) and an `onPass` callback.
- **A wrap plan** (`Transport.wrapPlan`, `PianoPlayer.setWrapPlanner`). When the transport schedules a wrap (up to
  0.15 s before it happens) it asks the plan for `{ speed, loop }` for the next pass. With no planner it keeps today's
  behaviour (`defaultWrapPlan`: the ramp's next speed, the same loop), so nothing changes until an idea sets one. The
  notes transport and the click transport both reach the same wrap, so the player caches one answer per wrap time and the
  planner (which may count passes) runs once per wrap.
- **The wrap is reported with the loop that ended.** `Transport.takeWraps` replaces the player's old position-drop
  detection: the gate's `looped(loop)` and the `loop` event fire from it, so a planner that changes the loop still ends
  the right one. `takePasses` now returns `{ speed, loop }` for each whole pass.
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
- Not built yet, deliberately: a `'pause'` pass end, per-bar badness and `revealed` on a judgement. Each is additive
  when its idea needs it.
