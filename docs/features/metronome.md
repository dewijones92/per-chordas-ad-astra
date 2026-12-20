---
title: Metronome
status: shipped
updated: 2026-12-20
---

# Metronome

- 20–400 bpm, 1–12 beats, subdivisions (♩ ♫ triplets ♬ 32), accent on beat 1, tap tempo (averages the last
  4 intervals, resets after 2 s).
- **🔊 Click / 🥁 Drums.** The Sound choice swaps the click for a synthesised drum beat; the ♩ ♫ 3 ♬ 32 buttons keep
  working for both (with drums they set how busy the hi-hat is). Six grooves ([ADR 0022](../adr/0022-drum-beats.md)):
  🎸 Rock/pop, 🌙 Ballad, 💃 Waltz (3), 🌊 6/8 (six eighth-note beats), 🎷 Swing/shuffle (swung ride at eighths,
  shuffled at triplets) and 🌴 Bossa nova. Picking a groove sets the beats per bar to its own meter; changing the
  beats afterwards is fine and the groove cycles by its own length. Accent 1 lifts the bar's first beat, and the
  speed trainer works as before. The choice and groove are saved in `settings.json` like the rest.
- **Tempo ladder** (12 Dec 2026, [ADR 0044](../adr/0044-tempo-ladder-for-hard-spots.md)): a hard spot's 🪜 Ladder runs
  the metronome on the speed trainer's step and bars, from under the spot's best up to its target (`piece/ladder.ts`
  builds the settings, `bpmForBar` does the stepping). `MetronomeProvider` runs those settings as an override that is
  never saved or pushed (`startLadder`, `ladder`, `dismissLadder`), keeps them when the saved ones are retuned meanwhile,
  and on stop remembers the tempo reached; a plain start clears it. See [score-annotation](score-annotation.md).
- **A sound that cannot start says so** (12 Dec 2026, [ADR 0044](../adr/0044-tempo-ladder-for-hard-spots.md)). When the
  browser refuses the audio (a blocked or busy device), Start used to do nothing and only the console knew. The provider
  now holds one `startError` (the engine's reason) from a failed start of the metronome or of a ladder until the next
  start attempt, and every Start shows it as one red line, `❌ Could not start the sound: <why>`: the Metronome page's
  panel, its compact form in the piece page's dock, and the hard spot's 🪜 Ladder (only on the spot that asked, so
  four spots do not repeat it). The tuner drone's `❌ Could not play the note` is the precedent. A start by the `M` key
  with none of those on screen shows nothing.
- **📖 Turn by bars** (12 Dec 2026, [ADR 0049](../adr/0049-turn-by-bars.md)): the piece page's dock offers a button that
  makes the open PDF turn its page on the last beat of the page's last bar. It reads only `tick.bar`, `tick.beat`,
  `running` and `settings.beatsPerBar` from `useMetronome()` (the provider is unchanged), so the gap click, the trainer and
  a ladder do not affect it. See [score-annotation](score-annotation.md).
- **Speed trainer**: +N bpm every M bars up to a ceiling, applied from the bar it changes on. Its three numbers have
  limits in one place, `packages/shared/src/prefs.ts`: +1 to 40 bpm, every 1 to 64 bars, a ceiling of 20 to 400 bpm
  (11 Dec 2026). The step and bars boxes are the shared `CountInput` (a typed number is pulled into the range, an emptied
  box is ignored); the ceiling box settles on leaving it (`clampOn="blur"`), so 150 can be typed digit by digit without
  the first digit jumping to 20. They used to be raw inputs that turned anything into a number, so 5000 produced
  settings the schema refuses; the provider then dropped every push with a console warning only, and nothing synced.
  Now `clampTrainer` holds a trainer to the limits wherever one is made (the boxes, the provider's `update`, and
  `normalise` when settings are read, so a bad stored one heals), and a push the schema still refuses shows in the sync
  pill as `Not saved` (`Could not save metronome: these settings are out of range (…)`) until a metronome save works. The
  stored schema itself still accepts 1 to 1000 for each, so a settings file written before this is never refused.
- **🤫 Gap click** (4 Dec 2026): the click, or the drums, play for N bars (1–16) and go silent for M (1–16), over and
  over, counted from the bar you pressed Start at, so you have to keep the time yourself. Off by default, two on and
  two off when ticked; saved in `settings.json` as `gap` with the other settings. The ticks keep coming while it is
  quiet, so the beat dots keep moving and the speed trainer is unaffected; only the sound is skipped. While it runs
  the panel says `🤫 Silent bar 1 of 2` through each silent bar, and the compact panel on a piece page has just the
  tick box. The rule is one function, `gapSilent` in `packages/shared/src/prefs.ts`, which the Play-along's own gap
  click shares; the Play-along keeps its own numbers per file ([Play-along](play-along.md)).
- **Count-in** (12 Dec 2026, [ADR 0042](../adr/0042-count-in-before-record-myself.md)): `metronome/count-in.ts` holds
  the beat maths of a count-in (how many beats a bar counts in, how long each lasts, where each click falls) for
  Play-along's count-in and for Record myself's, and `MetronomeEngine.countIn` plays one on the same audio context
  without starting the metronome. Record myself counts in one bar at this page's tempo and beats per bar
  ([looper](looper.md)); the speed trainer, the gap click and the drum sound do not apply to it.
- The engine's audio context also plays the tuner's drone (`MetronomeEngine.setDrone`, 12 Dec 2026,
  [ADR 0043](../adr/0043-tuner-drone.md)); a drone and a running metronome do not affect each other.
- Scheduling: a pure `TickScheduler` computes each tick as `anchor + n × interval` (no accumulated
  drift; an hour at 97 bpm triplets is checked to 9 decimal places). The engine schedules 120 ms ahead
  every 25 ms on the Web Audio clock.
- It lives app-wide, so it keeps going while you move between pages; the header shows a mini stop
  button. `M` toggles it on any page, and `Space` does too on a PDF-only score view and the Metronome page (where the play-along shows, Space is the play-along's, ADR 0020); `+`/`−` nudge the tempo on a score page. Settings are saved to GitHub as `settings.json`
  and follow you to every device; the newest change wins and each commit says what changed
  ([ADR 0013](../adr/0013-where-preferences-live.md)).

Files: `apps/web/src/metronome/*`, `apps/web/src/drums/*`. Tests: `test/metronome.test.ts` (including the gap click), `test/drums.test.ts`, `test/settings-store.test.ts`, the metronome settings tests in
`apps/server/test/data-repo.test.ts`, `e2e/tools.spec.ts`, `e2e/devices.spec.ts`.
