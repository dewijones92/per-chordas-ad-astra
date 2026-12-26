---
title: The app speaks English and Taiwanese Mandarin, switched live in the header
status: accepted
date: 2026-12-25
updated: 2026-12-26
---

# 0058 · English and Taiwanese Mandarin, switched live

## Context

Dewi, 25 Dec 2026: "I want a language option within the piano app … obvious … like, Great Britain flag and Taiwan, for
Mandarin." Every visible word already lived in one file (ADR 0017), and about 140 files read it as `strings.x`. Practice is easy to
interrupt: a reload stops the music, the timer and a recording, and can lose half-typed notes.

## Decision

1. **A switch changes the words and nothing else.** `apps/web/src/strings.ts` is a small front. It exports `strings`, `tips` and
   `units` as live bindings (`export let`), so every file that reads them keeps its import and sees the new words at its next
   render. `App` subscribes and renders again. Nothing is mounted again and no `key` depends on the language, so an
   open score, a stroke, half-typed notes, playback, a recording and the timer all stay.
2. **The two sets of words are files beside each other**: `apps/web/src/strings/en.ts` and `zh-hant-tw.ts`. The shape of the
   Chinese is worked out from the English (`strings/shape.ts`), so a missing or extra key fails the type check. File icons, the
   app's name and the language names are shared.
3. **Text that outlives a render is kept as a way to say it.** Tables hold keys and look the words up when shown. A message in
   state is a `Said` (`ui/said.ts`), an object that says its text when asked.
4. **What is stored is always in English**: practice log lines, commit messages, the names of timed session items and the messages in
   the sync state. The stored files do not depend on who had which language on. Known shapes are translated when shown.
   Names a person gives, or accepts from a prompt or a button, such as `Warm-ups` or a hard bit's bars, are their own data and keep the
   language they were made in.
5. **Messages that start life in English are translated when they are shown, on the Chinese side only.** Server answers, file
   checks, parser warnings, Drive and microphone errors match a table of exact texts and patterns (`strings/zh-hant-tw-messages.ts`).
   Text nobody translated passes through, because an English reason is better than none. A test reads the places in the source that
   make a message and fails when one is missing. Twelve messages no player can meet are listed there by name.
6. **The language belongs to a person** (`language: { code, at }` in the resume state, null means English, newest stamp wins). It is
   applied from the browser's own copy before the first render, so there is no flash of English, and again after each pull. A switch
   made while a pull is in flight wins. When another person signs in on the same browser, theirs applies.
7. **The switch is always in the header**, right after the logo, as two joined buttons: a flag with `English`, a flag with `中文`.
   Both flags are drawn as SVG, because Chrome on Windows shows flag emoji as two letters. On these two buttons the flag stands in for
   the emoji of ADR 0017.
8. **The header has narrower steps and a phone layout**, so that the switch is always on screen. The words of the logo go first, then the
   page links move to a second row, and on a phone that row wraps rather than hide a button. The steps depend on the
   width of the window only, never on what is showing, so nothing above an open score changes size when the metronome button comes and goes.
9. **`<html lang>` follows**, and with it the browser picks Traditional Chinese letter shapes. Dates, times and big numbers follow too
   (萬 rather than k). English dates still use the browser's own settings, as before. Sorting never depends on the language. The
   fonts are the ones on the device: a Chinese web font would be megabytes.
10. **A tag that switches something on works in both languages.** The Chinese tooltip speaks of the 暖身 tag, so a piece tagged `暖身`
    counts as a warm-up like `warm-up` does (ADR 0045), whatever language is on.

## Consequences

- New text is written twice. The type check, and the rules in `apps/web/test/strings.test.ts`, say so when it is not.
- A new error message needs a line in the message table, or a place on the list of technical ones.
- Text must be read when it is shown. A constant made from `strings` when a module loads keeps the first language, and no
  test finds that in general.
- **The Chinese was written and checked by an AI, not by a native speaker.** Terms are listed in
  [the feature page](../features/language.md). A correction is one line.
- Some text stays English: `privacy.html` (its tooltip says so), Google's own sign-in, the browser's own dialogs, technical errors,
  licence names and what people typed themselves.

## Alternatives considered

- **An i18n library.** Everything it offers beyond this (loading languages on demand, plural rules, translation files) is not needed
  for two languages, one of them without plurals, and every import site would change.
- **Reload the page on a switch.** Much simpler, and it stops the music and the timer.
- **A `key` on the language, or a React context.** The first mounts the whole app again. The second changes 140 files, and plain `.ts`
  files cannot read it.
- **Send an error code from the server and translate that.** The clean way for a new app. Here the messages come from five places,
  some of them the browser itself, and old servers and stored messages would still send text.
- **Follow the browser's language.** Two people share a browser here, and the owner asked for a button.
