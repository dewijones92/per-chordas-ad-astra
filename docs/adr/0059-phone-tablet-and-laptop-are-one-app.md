---
title: Phone, tablet and laptop are one app, with one layout rule and one rule for who draws
status: accepted
date: 2026-12-26
updated: 2026-12-26
---

# 0059 · Phone, tablet and laptop are one app

## Context

Dewi, 26 Dec 2026: "I would love for our piano app to also have a nice progressive web app for mobile … keep everything DRY, unified …
I want it to work on mobile and tablet screens." On a phone the tools column covered the music, and a finger that tried to scroll a
score drew on it, and the stroke was saved.

## Decision

1. **One place decides the layout.** `apps/web/src/ui/layout.ts` asks the browser and answers `desktop` (1200 pixels wide or more),
   `phone` (700 or less, or a touch device at most 500 high, which is a phone on its side) or `tablet` (the rest). It puts the answer on
   `<html data-layout>` before the first paint. Stylesheets and components read that answer and hold no widths of their own. A
   narrow laptop window, or one zoomed in a lot, gets the tablet layout.
2. **One component tree.** There is no phone version of anything. What sits elsewhere on a small screen is the same JSX in another
   slot, the way fewer controls (ADR 0016) already moved the play bar. A turn of the device mounts nothing again, so the
   music, the timer, a recording and half-typed text go on. `ui/Movable.tsx` moves a part whose own state must survive the move.
3. **The tools are a sheet over the music.** On a phone the side panel is a sheet from the bottom, on a tablet a drawer from the right,
   opened from a bar at the bottom. It is always mounted; shut means hidden and `inert`. It is not a dialog: the music stays in view and
   can be used. Its button, Esc and the Android back gesture close it. Esc keeps its order: a menu or an edit claims it first, then the
   sheet, then distraction-free.
4. **The bar at the bottom always shows the same things**: tools, the views, and for Play-along play, the bars before and after, and the
   place. It is the same height while music plays. Notices float over the music, so nothing above the score comes or goes.
5. **A phone has no Both view.** A piece kept on Both opens in Notes there, and Both stays kept for the laptop, with
   the music file chosen on the phone. A tablet stacks the
   two when upright and puts them side by side on its side.
6. **A small screen changes no choice of the laptop.** It starts with fewer controls without saving that, and keeps its own zoom for each
   score (`file@phone`, `file@tablet`), because the zoom that suits a laptop does not suit a phone.
7. **One rule says who draws** (`annotate/who-draws.ts`), for the score, the notes, the falling notes and distraction-free: a mouse and a
   pen always, a finger only while ✏️ Draw is on. Otherwise a finger scrolls, two fingers zoom, and a tap at the left or right quarter of the
   score turns the page. A second finger drops the unfinished stroke, and so does a pen that lands beside a palm:
   the pen then draws, and the two are not taken for a pinch. In distraction-free the controls come back a moment after a finger's stroke,
   because a finger that draws has no other way to call them.
8. **A stroke the browser cuts off**: a finger's is dropped, because the browser took it for a scroll. A pen's is kept when it is at least
   24 pixels long, because losing real writing is worse than a short stray line, which Undo removes.
9. **We handle the pinch ourselves** (`score/use-pinch.ts`). The browser's own would zoom the buttons too, and leave the page
   blurred. While the fingers move the page is only stretched; it is drawn sharp once, when they lift. On the falling notes a pinch
   changes how many seconds are in view.
10. **A long press is the right button of a finger** (`ui/long-press.ts`), for the loop menus. Safari on an iPhone never sends
    `contextmenu`; Android sends its own as well, and only one of the two opens the menu.
11. **The screen stays on while someone practises** (`ui/stay-awake.ts`): while music, the metronome or a recording runs, and for 20
    minutes after the last touch while a piece or the tuner is open.

## Consequences

- A new control needs a place in the sheet or the bar, and a target a finger can hit (40 pixels, from one block in `global.css`).
- Hover looks belong inside `@media (hover: hover)`, or they stick after a tap.
- On a phone and a tablet the file picker for music shows every file, because it greys out `.mscz` and `.musicxml`. The app checks the
  file after it is picked, as it always did.
- **Tested with a phone and a tablet that Chromium imitates.** Nobody has tried a real iPhone, iPad, Android device or stylus yet.
