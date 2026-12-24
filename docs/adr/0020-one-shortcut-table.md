---
title: One shortcut table; Space plays whatever is on screen
status: accepted
date: 2026-11-04
updated: 2026-12-24
---

# 0020 · One shortcut table; Space plays whatever is on screen

## Context

Dewi, 4 Nov 2026: "make sure that spacebar always plays and pauses", and that the keys are sensible in general.
Space did nothing after clicking a tick box or the speed slider (the key handlers treated every `<input>` as typing,
so the browser ticked the box instead), and in the Both view it ran the metronome rather than the play-along.

## Decision

- **One table** (`apps/web/src/ui/shortcuts.ts`) maps keys to actions. Every handler asks `shortcutOf(event)`, and
  the ⌨️ Keys list in the top bar is built from the same strings, so a binding and its help cannot drift apart.
- **A focused control keeps only the keys it uses.** Text boxes and text areas keep every key; number boxes keep
  every key but Space (see the update below); a
  slider keeps its arrows and Page keys; a select keeps everything but Space; a tick box, radio or button keeps
  nothing, so Space still plays after clicking one. Ctrl, Cmd and Alt combinations stay with the browser.
- **Space and K play and pause the play-along whenever it is on screen** (Notes and Both views). The play-along
  listens on `document` and claims the key; the metronome's Space handler listens on `window`, runs later in the
  same bubble, and only acts when nothing claimed it. So Space runs the metronome on a PDF-only view and on the
  Metronome & tuner page, and nowhere else (it still scrolls the library).
- **M starts and stops the metronome on every page.**

## Consequences

- An e2e test covers each case: Space with a tick box, the slider, the Play button and the canvas focused; Both
  view; M; a PDF-only view; the Metronome page; a number box still typing.
- New bindings go in the table and the ⌨️ Keys strings, never as a new `e.key ===` check in a component.
- The one exception is the computer keyboard as a piano while 🎹 Wait for me is on (`computer-keys.ts`, ADR 0024):
  its letters are a note map, not commands, and a unit test checks that none of them is in this table. K and M are
  left out of it so Space, K and M keep their jobs.

## Update, 7 Nov 2026: Space leaves number boxes too, and a held Space plays once

Dewi asked again: "make sure spacebar always plays and pauses". Space still did nothing after typing a speed: the
speed % box stopped every key from reaching the page, and number boxes were treated like text boxes. A space cannot
be typed into a number, so a number box now keeps every key but Space; the speed box applies what was typed, then
lets Space play. Holding Space down used to flip play and pause with every key repeat; a repeat is now ignored by
the play-along and the metronome. Text boxes (names, links, the hard-bit name) still type a space.

## Update, 29 Nov 2026: Loop and fewer-controls shortcuts (`I`, `N`, `B`, `C`)

Added `I` (loop from here), `N` (loop to here), `B` (toggle loop on/off) and `C` (toggle 🔼 Fewer controls / 🔽 More
controls in Play-along and Score views) to the single shortcut table and ⌨️ Keys help. `F` (computer piano F4),
`O` (drawing ellipse) and `L` (drawing line) were intentionally avoided so the shortcut table stays completely disjoint
from both the computer-keyboard piano (`computer-keys.ts`) and the drawing tool keys (`annotate/tools.ts`); unit tests
enforce both disjointness invariants.

## Update, 8 Dec 2026: `;` marks a Self-check pass wrong

Added `;` (`selfCheckWrong`, ADR 0035) to the table and the ⌨️ Keys help. No letter was free, so it is a punctuation
key: it is not a computer-piano key, a drawing tool key or a finger key (Backspace, Delete, Enter, Escape, 0 to 5),
and `shortcuts.test.ts` checks all three. It only does something while ✋ Self-check is on and a pass is playing;
otherwise it is ignored and logged.

## Update, 4 Dec 2026: `Q` records a take

Added `Q` (`recordTake`: arm or disarm ⏺️ Record, ADR 0033) to the table and the ⌨️ Keys help. `Q` is neither a
computer-piano key (`KeyQ` is unmapped) nor a drawing tool key, and `shortcuts.test.ts` checks both. It does nothing
while Wait for me is on, where recording is not offered.

## Update, 24 Dec 2026: `\` is distraction-free, and Escape is in the table

Added `\` (`distractionFree`, [ADR 0055](0055-distraction-free-mode.md)) and `Escape` (`leaveDistractionFree`) to the table and
the ⌨️ Keys help. `\` is not a computer-piano key, a drawing tool key or a finger key, and `shortcuts.test.ts` checks all
three. Escape only leaves the mode, and only when nothing else used it: the handler is always the last one on the window.
A finger pick reads Escape first, through `fingerKeyOf`.
