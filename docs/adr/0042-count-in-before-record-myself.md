---
title: Count-in before Record myself, one bar of clicks at the metronome's tempo
status: accepted
date: 2026-12-12
updated: 2026-12-12
---

# 0042 · Count-in before Record myself

## Context

Pressing 🎙️ Record myself (ADR 0036) opened the microphone and recorded at once, so the first notes of every take
were the sound of getting the guitar ready, and the take began wherever the button press happened to fall. Play-along
already counts a bar in before the music (ADR 0014, `countInFor` and `PianoPlayer.countInAt`). Dewi asked for the same
before a recording: one bar of clicks at the metronome's tempo, then the take, with no click during it. This was
decided by Claude under Dewi's standing instruction (12 Dec 2026) to use sensible defaults; each choice below is
Claude's, not Dewi's.

## Decision

1. **One bar of clicks before every take.** The bar is the metronome's own settings: its `bpm` and `beatsPerBar` as
   shown on the metronome (`metronomeCountIn`), not a tempo the speed trainer has stepped to and not the groove. The
   first click is the bar's accent (1760 Hz), the rest are beat clicks (1175 Hz), the same `playClick` sounds as the
   metronome and Play-along, at the metronome's volume. Drums are not used even when the metronome's sound is drums.
2. **The maths is shared, not copied.** The part of Play-along's count-in that only depends on a bar, `Math.max(2,
   round(beats))` beats of `barSeconds / barBeats / speed` each, and the place and accent of each click, moved from
   `music/performance.ts` (`countInFor`) and `music/player.ts` (`countInAt`) into `metronome/count-in.ts`
   (`countInBeats`, `countInBeatSeconds`, `countInClicks`). `countInFor` still finds the bar in a performance and
   returns the same `{ beats, seconds }` for the same inputs; the player still plays the same clicks or drum hits at the
   same times. Play-along's behaviour is unchanged (its count-in unit and e2e tests are the guard). The recorder uses
   `metronomeCountIn`, which asks the same functions about a bar of the metronome. So a one-beat bar counts two beats,
   as it does in Play-along.
3. **The clicks come from the app-wide audio context.** `MetronomeEngine.countIn(plan)` unlocks the same context the
   metronome and the chime use, schedules the clicks 60 ms ahead on its clock and returns `{ leadSeconds, cancel }`.
   `MetronomeProvider` hands it to the looper as `playCountIn`. The engine does not start the metronome: a count-in
   is its own thing, and a metronome the person had running is neither stopped nor started by it.
4. **The microphone opens after the count-in, so the take has no click in it.** The recorder's new `counting` phase
   runs from pressing Record to the end of the bar; `starting` (waiting for the microphone) follows it, then
   `recording`. Opening the microphone only when the bar is over keeps the speakers' clicks out of the recording; the
   cost is that the microphone's own start-up time (and, the first time, its permission prompt) comes after the bar,
   so the first note after the last click can be late by that much.
5. **The button carries the count and cancels it.** While counting, the Record button reads `🥁 3…` (the beat the bar
   is on, counting up so that the take starts on the next "1"), is enabled, and pressing it cancels: the unplayed
   clicks are silenced, the recorder goes back to idle and nothing is recorded, uploaded or kept. Leaving the piece
   cancels it the same way. A count-in that cannot play (audio blocked or unavailable) shows
   `❌ Could not play the count-in, so nothing was recorded: …` and records nothing, so the result is never silence.
   Nothing here can be lost, so a count-in is not an "unkept take" for a timed session's Next (ADR 0036 decision 3).
6. **No setting, no shortcut.** There is no switch to skip the count-in and no key for it (the button is the only way
   to record, ADR 0036 decision 8; nothing was added to the shortcut table, ADR 0020). A switch can be added later if
   the bar becomes a nuisance for a long practice session.

## Consequences

- Every take costs one bar before it starts: three seconds at the metronome's default 80 bpm in 4/4. The record
  e2e specs wait up to 20 seconds for the `recording` phase instead of ten, and each take adds a bar to their run.
- The count-in follows the metronome's tempo and beats per bar, so changing them on the Metronome page changes the
  next count-in. The speed trainer and the gap click have no effect on it.
- A metronome that was already running keeps running and clicks under the take; stopping it first is the person's
  choice.
- The recorder's `RecorderOptions.countIn` is optional: with none given the take starts at once, as before.
