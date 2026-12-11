---
title: Metronome settings in the data repo; view preferences in the resume state
status: accepted
date: 2026-10-14
updated: 2026-12-11
---

# 0013 · Where preferences live

## Context

Metronome settings, the score layout (Page / Two / Width) and the library sort were kept per browser in
`localStorage`, and zoom was not kept at all, so none of them followed Dewi between devices. He asked
why not save everything to GitHub (14 Oct 2026). Putting fast-changing view state in git would mean a
commit for every zoom step and noise in the data repo's history, which the spec says must stay readable
(ADR 0010 made the same call for scroll positions).

## Decision

- **Metronome settings go in the data repo** as `settings.json` (`{ metronome, updatedAt }`). They are
  part of how Dewi practises and change rarely. `GET /api/settings`, `PUT /api/settings/metronome` with
  `{ settings, at }`. The browser keeps a stamped copy, pushes 1.5 s after the last change (and with
  keepalive when the page hides), and on start reconciles: the newer stamp wins. A save older than the
  stored one is ignored, a save that changes nothing is not written, and the commit message lists what
  changed (`Metronome: bpm 80 → 92`).
- **Zoom per score, the page layout and the library sort go in the resume state** on the Pi (ADR 0010),
  newest-wins per entry, so they follow you between devices without commits.
- The old per-browser values are still read once when nothing newer exists (`pcaa.metronome.v1`,
  `pcaa.score.view.v1`, `pcaa.library.sort.v1`), so the first device to load after the change carries
  its preferences over.
- Search text, tag chips and the selected setlist stay unsaved: a fresh start is expected there.

- **🎵 Start in C major or A minor** (Dewi, 4 Nov 2026: he prefers to learn in C major or A minor) is a per-person
  choice in the resume state (`learnKey`), off until ticked and then remembered. When it is on, music added through
  the New piece dialog or ➕ Add music has its Play-along key set to C major (A minor for a minor key) by the
  nearest way, at most six semitones (`learnKeyShift` in `music/learn-key.ts`); the file is untouched and 🎵 Key can
  put it back. The shift is saved as one file's transposition (`PiecePatch.transposeFile`, merged into the piece on the
  server), never as the whole music list, so it cannot overwrite a change to another file made meanwhile; the piece-page
  🎵 Key buttons use the same patch. Off by default, because a person who has not chosen it should see the key as
  written.

- **🔥 Trouble spots** (4 Dec 2026): whether the bar strip shows them is a play-along preference (`heat`, on to start
  with), kept per music file in the resume state with the others. The heat itself (`trouble`: per music file, each
  written bar's `heat` and `plays`) is also in the resume state, per person and outside git: it changes after every
  judged pass, so a commit each time would bury the data repo's history, and it is a private record of where you go
  wrong, not part of the piece. The newest stamp wins per file, so 🧹 Clear trouble spots is a stamped empty entry
  and not a deletion. Saving the worst bars writes a hard bit, which is shared like any other.

- **🤫 Gap click** (4 Dec 2026): two sets of values, one rule. The metronome's gap (`gap`: enabled, bars on, bars
  off) is part of `settings.json` like the speed trainer, so its commit message names the field, as in
  `gap.enabled false → true`, and settings written before it read with the default (off, two on, two off). The
  Play-along's gap
  (`clickGap`) is a per-file play-along preference in the resume state, per person. Both are the `GapClick` shape and
  both call `gapSilent`, so a sounding or silent bar means the same thing on either side.

- **🚂 Speed trainer limits** (11 Dec 2026): +1 to 40 bpm, every 1 to 64 bars, a ceiling of 20 to 400 bpm, exported once from
  `packages/shared/src/prefs.ts` (`TRAINER_STEP_MIN/MAX`, `TRAINER_EVERY_MIN/MAX`, `MIN_BPM/MAX_BPM`) and enforced by
  `clampTrainer` wherever settings are made or read. The stored schema keeps accepting 1 to 1000 for each number, on
  purpose: the old boxes let a value up to 1000 through, so a file already in the data repo may hold one, and a tighter
  schema would refuse to read it. A push the schema does refuse is shown in the sync pill, not only logged.

## Consequences

- A tempo change on the laptop shows on the desktop the next time it loads the app (not live).
- Two devices changing the metronome at once: the later change wins as a whole, not field by field.
- Shapes for all of these live in `packages/shared/src/prefs.ts`.
