---
title: Metronome
status: shipped
updated: 2026-12-04
---

# Metronome

- 20–400 bpm, 1–12 beats, subdivisions (♩ ♫ triplets ♬), accent on beat 1, tap tempo (averages the last
  4 intervals, resets after 2 s).
- **🔊 Click / 🥁 Drums.** The Sound choice swaps the click for a synthesised drum beat; the ♩ ♫ 3 ♬ buttons keep
  working for both (with drums they set how busy the hi-hat is). Six grooves ([ADR 0022](../adr/0022-drum-beats.md)):
  🎸 Rock/pop, 🌙 Ballad, 💃 Waltz (3), 🌊 6/8 (six eighth-note beats), 🎷 Swing/shuffle (swung ride at eighths,
  shuffled at triplets) and 🌴 Bossa nova. Picking a groove sets the beats per bar to its own meter; changing the
  beats afterwards is fine and the groove cycles by its own length. Accent 1 lifts the bar's first beat, and the
  speed trainer works as before. The choice and groove are saved in `settings.json` like the rest.
- **Speed trainer**: +N bpm every M bars up to a ceiling, applied from the bar it changes on.
- **🤫 Gap click** (4 Dec 2026): the click, or the drums, play for N bars (1–16) and go silent for M (1–16), over and
  over, counted from the bar you pressed Start at, so you have to keep the time yourself. Off by default, two on and
  two off when ticked; saved in `settings.json` as `gap` with the other settings. The ticks keep coming while it is
  quiet, so the beat dots keep moving and the speed trainer is unaffected; only the sound is skipped. While it runs
  the panel says `🤫 Silent bar 1 of 2` through each silent bar, and the compact panel on a piece page has just the
  tick box. The rule is one function, `gapSilent` in `packages/shared/src/prefs.ts`, which the Play-along's own gap
  click shares; the Play-along keeps its own numbers per file ([Play-along](play-along.md)).
- Scheduling: a pure `TickScheduler` computes each tick as `anchor + n × interval` (no accumulated
  drift; an hour at 97 bpm triplets is checked to 9 decimal places). The engine schedules 120 ms ahead
  every 25 ms on the Web Audio clock.
- It lives app-wide, so it keeps going while you move between pages; the header shows a mini stop
  button. `M` toggles it on any page, and `Space` does too on a PDF-only score view and the Metronome page (where the play-along shows, Space is the play-along's, ADR 0020); `+`/`−` nudge the tempo on a score page. Settings are saved to GitHub as `settings.json`
  and follow you to every device; the newest change wins and each commit says what changed
  ([ADR 0013](../adr/0013-where-preferences-live.md)).

Files: `apps/web/src/metronome/*`, `apps/web/src/drums/*`. Tests: `test/metronome.test.ts` (including the gap click), `test/drums.test.ts`, `test/settings-store.test.ts`, the metronome settings tests in
`apps/server/test/data-repo.test.ts`, `e2e/tools.spec.ts`, `e2e/devices.spec.ts`.
