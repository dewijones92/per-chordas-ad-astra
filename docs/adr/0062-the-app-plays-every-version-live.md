---
title: The app plays every version itself, like a person, and asks which one you want
status: accepted
date: 2026-12-29
updated: 2026-12-29
---

# 0062 · Live sound for every version

## Context

A piece can have many piano versions ([ADR 0061](0061-folders-and-version-notes.md)). Hearing one needed a recording stored in the data
repo: megabytes for each version, out of date as soon as a note changed, always in one key, and missing for most. Play-along played the
same notes stiffly, each as loud as the next. A piece also opened on its first version, with the others in a list below, and nothing
said in words which key a version was in. Dewi is a beginner at the piano and learns best in C major or A minor.

## Decision

1. **The app makes the sound itself; no recording is needed.** A version may name a **performance file** (`performance` on its line in
   `music`): a small JSON list of every key press, with its start, end, pitch and loudness. The app plays that list on the piano it already
   has. [Performance files](../features/performance-files.md) says what is in one. A version without one is played from its score.
2. **It must be the same sound, not a similar one.** The app does the sums the program that made the recordings did: which sample, how
   loud for each key and layer, how a note is let go, left to right, the room, the overall level, and the limiter as a line of points.
   `e2e/exact-sound.spec.ts` renders an invented performance through the app's own graph and compares it with a recording of it: on each
   channel a correlation of at least 0.99 and a loudness within 0.5 dB. If it fails, find the difference; do not lower the bar.
3. **Play-along plays like a person too**, unless **🤖 Plain** is chosen (`playStyle`, kept with its other settings). A
   performance file gives each note its loudness, its moment and its ringing. Notes are paired per pitch and in order, not by the nearest
   time, because a performance drifts up to a second from the score's clock. That drift is taken out bar by bar, so a note sounds where
   it falls on the screen and only the small differences stay: hands apart, rolled chords.
4. **A piano score that says nothing gets a human touch worked out by the app** (`human-touch.ts`): the tune above the rest, a swell over
   four bars, tiny differences in time and loudness, and the pedal. It is a pure function with a fixed seed, so a file always sounds the
   same. Whatever the file does say wins. The tempo is never touched, because the click, the drums and Rhythm depend on it.
5. **Only the sound changes.** `soundStart` and `soundEnd` sit beside the written `start` and `end`. The falling notes, the notation and
   all judging use the written ones.
6. **The limiter's points are followed only when they fit**: every note plays, at full speed, with no loop and no click. Otherwise the
   level is fixed at 80% of the lowest point, which leaves room. In another key they are followed at 80% (see below).
7. **A piece with several versions opens on a question**, "Which one do you want to play?", at its own address
   (`/piece/:id/versions`). It is a page and not a pop-up, so Back, reload and a link work, and there is room for a card for each version. "▶️
   Carry on with …" is the first row. Practise today, Continue, the log and resume still go straight to the music. A piece with one version
   opens as before.
8. **The key is said in words everywhere**: the key it is in now, the key it came from and how many keys away that is. `originalKey` on the
   piece is the composer's key; without it the app says "the key it is written in". One press moves every version to C major or A
   minor, or back, in a single save (`transposeFiles`).
9. **A file's written key is remembered on the device** (`pcaa.written-keys.v1`), so a library card can say it without downloading
   music. A piece not opened on this device yet has no key on its card.

## Changed after the first try on a phone (29 Dec 2026)

Dewi heard crackling on an Android phone. The likely causes were too much work for the phone, sound louder than full strength in a moved
key, and levels that jumped. The sound of a version in its own key is meant to stay the same, and `e2e/exact-sound.spec.ts` still guards it.

1. **One pair of buses for left and right, not two gains, a splitter and a merger for each note.** A note adds its share to a middle bus and
   a side bus, and one merger makes left and right of them. A note is unplugged when it has ended.
2. **A ceiling at the very end** (`ceiling.ts`). Up to 0.95 it changes nothing. Above that it bends, and never passes 1. The limiter's points
   were worked out for the written key. Measured on 10 versions in a moved key: none passed 0.90 in its own key, and 7 went over
   full strength in the new one, the loudest at 1.33. It is a `WaveShaper` and not a compressor,
   because a compressor adds a delay and colours the sound that has to stay the same. Music played straight from the score has a
   compressor already, but that lets the first milliseconds of a loud chord through, so the same ceiling comes after it.
3. **In another key the whole is played at 0.8 of the limiter's points**, so that the loudest is 1.06 and the ceiling bends at most about 6%.
   In the written key at full speed nothing is turned down.
4. **Levels glide** (`gain-line.ts`). A change of level while sound is playing takes 20 ms, also when the key is changed. Playback from the start follows the points exactly.
   Stopping fades the notes that ring instead of cutting them.
5. **A phone or tablet gets a bigger sound buffer** (`latencyHint: 'balanced'`), a laptop keeps the smallest. The cost is a slightly
   later sound for a key you press. The metronome has its own sound and keeps the smallest buffer.
6. **The app says when the sound stuttered**, where the browser counts it (`AudioContext.playbackStats`): a short line by the piano's
   small print and on the version's card, and `dewidebug sound stutter` in the log. Where the browser does not count it, nothing is shown.

## Consequences

- `recording` stays in the schema and in old files, and a track that a version names is still not counted as a backing track. The app no longer plays it.
- The first Listen loads the whole piano (about 3 MB, kept by the browser), so it takes a few seconds.
- Sounds in Play-along now have a place from left to right and a little room, also without a performance file.
- At most 64 notes sound at once, live. The quietest gives way.
- A performance made for another score is not used in Play-along: at least half the notes must pair up.
- Finger numbers were chosen for the written key. Under a moved version the app says so.
- The app does not read staccato and accents yet, so its own human touch can pedal over a staccato.
