---
title: Phone, tablet and the installed app
status: shipped
updated: 2026-12-29
---

# Phone, tablet and the installed app

Dewi, 26 Dec 2026: _"I would love for our piano app to also have a nice progressive web app for mobile."_ It is the same app on every
screen. Why it is built this way: [ADR 0059](../adr/0059-phone-tablet-and-laptop-are-one-app.md) for the layout and touch,
[ADR 0060](../adr/0060-installed-app-and-service-worker.md) for the installed app.

## A piece

- The music has the screen. A slim line at the top has the way back and the title. A bar at the bottom has 🧰 Tools, the views, and for
  Play-along play, one bar back, one bar on and the place.
- 🧰 Tools opens everything else over the music: on a phone from the bottom, on a tablet from the right. The music plays on. Its button, Esc
  and the back gesture of Android close it.
- The top of the tools is one row that stays: ❌ Close and whether everything is saved. Distraction-free is the first thing below it.
- Every button, link and label has room for its own words, in both languages. A full row wraps; it never squeezes a button.
- Play-along works a little further ahead than on a laptop, so that the sound does not crackle, and says so when it stuttered
  ([ADR 0062](../adr/0062-the-app-plays-every-version-live.md)). If it crackles all the same, 🐞 Record a sound problem in 🧰 Tools shows an
  agent why ([Recording a sound problem](problem-reports.md)).
- On a phone the zoom buttons are in 🧰 Tools too, so that they do not cover notes.
- A phone shows the score or the notes. A tablet also has Both: one above the other when upright, side by side on its side.
- Turning the device stops nothing.

## Fingers and pens

| Do this                                              | And this happens                                         |
| ---------------------------------------------------- | -------------------------------------------------------- |
| Drag a finger over the score                         | it scrolls and never draws                               |
| Tap the left or right quarter of the score           | the page turns                                           |
| Move two fingers apart or together                   | the score or the notes zoom, the falling notes show less |
| Press ✏️ Draw, then drag a finger                    | it draws, until ✅ Done                                  |
| Write with a pen                                     | it always draws                                          |
| Hold a finger on a bar, a ribbon or the edge of bars | the loop menu opens                                      |
| Put several fingers on the keys                      | they all sound                                           |
| Tap the middle in distraction-free                   | the controls come back                                   |

The screen stays on while music, the metronome or a recording runs, and for 20 minutes after the last touch in an open piece.

## The installed app

- **📲 Install the app** is on the Tools page and under the library, when the browser can do it. On an iPhone or iPad it explains the way:
  Share, then Add to Home Screen. It is gone once the app is installed.
- Without a connection the app opens. On the Pi a piece still needs the connection. In the public build your pieces are in the browser, so
  they open too.
- When there is a new version, a small **🆕 New version** appears with a button to reload and one to put it off. The app never reloads by
  itself.

## Files

`apps/web/src/ui/layout.ts` (which layout), `piece/use-tools-sheet.ts`, `piece/piece-view.ts`, `ui/Movable.tsx`, `ui/close-request.ts`,
`annotate/who-draws.ts`, `score/pinch.ts` and `use-pinch.ts`, `score/tap.ts`, `ui/long-press.ts`, `music/pointer-keys.ts`,
`ui/stay-awake.ts`, `ui/accept.ts`, and `pwa/` for the installed app.

Tests: `test/layout.test.tsx`, `test/touch-rules.test.ts`, `test/annotation-touch.test.tsx`, `test/small-screen-rules.test.ts`,
`test/stay-awake.test.ts`, `test/app-worker.test.ts`, `test/pwa-notices.test.tsx`, `test/play-along-practice.test.tsx` (on a small screen),
`e2e/touch.spec.ts`, `e2e/installed-app.spec.ts`, `e2e/language.spec.ts` (390 pixels wide).

## Not tried yet

A real iPhone, iPad, Android phone or stylus. The tests use a phone and a tablet that Chromium imitates.
