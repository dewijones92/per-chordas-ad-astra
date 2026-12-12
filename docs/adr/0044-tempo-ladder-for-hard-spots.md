---
title: Tempo ladder for a PDF hard spot, the metronome climbing to the target
status: accepted
date: 2026-12-12
updated: 2026-12-12
---

# 0044 · Tempo ladder for a PDF hard spot

## Context

A hard spot (ADR 0038) has a target tempo and a best the person has reached. Getting from one to the other is done by
hand: set the metronome, play, nudge it up. The speed trainer (+N bpm every M bars up to a ceiling) already does the
climbing, but it starts at whatever the metronome is set to and its ceiling is a setting, not the spot's target. Dewi
asked for a **🪜 Ladder** on a hard spot that starts below the target, steps up every few bars until the target and
holds. This was decided by Claude under Dewi's standing instruction (12 Dec 2026) to use sensible defaults; each choice
below is Claude's, not Dewi's.

## Decision

1. **A Ladder button on every hard spot, beside 📈 I managed….** A plain bookmark has none. It is part of the spot's
   controls in the jump bar (`SpotLadder.tsx`, rendered by `SpotControls`), and in `aria-pressed` while its own ladder
   climbs, when it reads `⏹️ Stop ladder` and the same button stops it. No key was added (ADR 0020, ADR 0036 decision 8).
2. **It starts under the best, and never over the target.** The start is the person's best minus 10 bpm, or 70% of the
   target (rounded) when there is no best yet, never below the metronome's slowest tempo (`MIN_BPM`, 20) and never
   above the target, so a best at or past the target holds there from the first bar (`ladderStart`, `piece/ladder.ts`).
3. **The climbing is the speed trainer's, not a second stepper.** `ladderSettings` is the person's own metronome
   settings with `bpm` set to the start and the trainer switched on with the spot's target as its ceiling; the step
   (`stepBpm`) and the bars per step (`everyBars`) are the trainer's own numbers, held to its limits by `clampTrainer`,
   even while the trainer is switched off. `bpmForBar` in `metronome/scheduler.ts` does the stepping, unchanged, so the
   ladder rises a step every N bars, ends exactly on the target and holds there. Beats per bar, subdivision, accent,
   sound, groove and the gap click are the person's own too.
4. **A ladder is ephemeral: it never changes the saved metronome.** `MetronomeProvider` runs the ladder's settings as an
   override the engine is started and retuned with, and holds a `ladder` state (`owner`, `startBpm`, `targetBpm`,
   `stoppedAt`). The saved settings (`settings.json`, the browser's copy and the pushes to the data repo) are not
   touched; the Metronome page keeps showing the person's own settings, and changing them while a ladder runs is saved
   but does not change the ladder. A plain start of the metronome afterwards runs the saved settings and clears the
   ladder. Starting a ladder on another spot replaces a running one.
5. **The tempo reached is the tempo of the bar being played when it stops.** Stopping (the ladder's button, the
   Metronome page's button or the metronome key all go through one `toggle`) reads the engine's current tick before
   stopping it; with no tick sounded yet it is the start tempo. While it runs the spot shows `🪜 85 bpm, climbing to 100`,
   then `🪜 Holding at 100 bpm` at the target.
6. **Stopping offers one tap, and nothing is recorded by itself.** If the tempo reached is faster than the person's best
   the spot shows `🏆 Record 85 bpm as best`; tapping it uses the existing raise-only route (`putBookmarkBest`, ADR 0038
   decision 2) through the same function as 📈 I managed… (`submitBest`), so it shows ⏳ then ✅ or ❌, marks the spot as
   tried today, and lets the offer go once it is saved. A failed save keeps the offer for another try. If the tempo
   is not faster the spot says `⏹️ Stopped at 85 bpm, not faster than your best of 90` and offers nothing. The offer
   stays until the person starts a ladder or the metronome, records it, or leaves the page.
7. **The count is not a number of rungs.** It is whatever the trainer's two numbers give, so a person who wants a
   gentler or longer ladder changes the speed trainer's step and bars on the Metronome page; the ladder has no
   settings of its own.

## Update, 12 Dec 2026: a start that fails is shown

A start the browser refuses (the audio context cannot resume, a device is busy) used to be a `console.error` and a
fall back to stopped, so Start simply did nothing, for the metronome and for a ladder alike. `MetronomeProvider` now holds
one `startError` (the reason, an Error's message or the text of whatever was thrown), set when `engine.start` rejects in
`toggle` or `startLadder` and cleared by the next attempt of either; it is not cleared by a stop. Each place Start
lives reads it and shows `strings.metronome.startFailed` as one red alert line through the shared `StartError`: the
metronome panel (the Metronome page and its compact form in the piece page's dock) and the hard spot's Ladder. The
Ladder shows it only on the spot whose button asked, so several spots do not repeat one line in the single-line jump
bar. This was decided by Claude under Dewi's standing instruction (12 Dec 2026) to use sensible defaults. Not covered: a
start by the `M` key or Space with no panel or ladder on screen shows nothing.

## Consequences

- The ladder shares the app-wide metronome: starting it stops a metronome that was running, as a start on the
  Metronome page would.
- The offer and the readout appear in the jump bar, which is a single scrolling row (`nowrap`), so nothing above the
  score changes height while a ladder runs (the Page layout rule in CLAUDE.md).
- A ladder is not in the practice log (nothing records time), the same as a recorded best.
- `MetronomeApi` gained `ladder`, `startLadder` and `dismissLadder`; the other screens' mocks of `useMetronome` that
  never render a hard spot are unchanged.
