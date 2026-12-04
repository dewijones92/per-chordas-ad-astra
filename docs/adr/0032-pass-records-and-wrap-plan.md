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
- Not built yet, deliberately: a `'pause'` pass end, per-bar badness, timing bias and `revealed` on a judgement. Each is
  additive when its idea needs it.
