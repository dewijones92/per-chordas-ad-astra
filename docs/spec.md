---
title: What per-chordas-ad-astra is
updated: 2026-12-26
---

# Spec

A practice workspace for playing music: PDF scores you can draw on, MuseScore, MusicXML and MIDI files played as
falling notes with the notation beside them, a metronome and drum beats, a practice timer and log, a tuner and a
slow-down looper. It replaces a folder of PDFs, a phone metronome, a notebook and a separate tuner. It is built for
Dewi on a laptop, a tablet or a phone ([ADR 0059](adr/0059-phone-tablet-and-laptop-are-one-app.md)), reached through the Pi's Google gate, and shared with his wife, who has her own place, settings,
log and best speeds on the same pieces ([ADR 0019](adr/0019-people-behind-the-gate.md)). It speaks English and Taiwanese
Mandarin, each person's own choice ([ADR 0058](adr/0058-english-and-taiwanese-mandarin.md)). The same code also runs as a
public static site on GitHub Pages, where each visitor's library lives in their own browser and, if they sign in, their
own Google Drive ([ADR 0031](adr/0031-static-hosting-and-google-drive-storage.md)).

> **This page was out of date until 4 Dec 2026.** It said the app was for "one player (Dewi)", for guitar, and listed
> notation playback as out of scope. None of that was true any more: two people have used it since 30 Oct 2026 (ADR
> 0019), piano is played as well as guitar (Play-along has a keyboard, and a guitar score played on piano gets an
> automatic hand split, [ADR 0018](adr/0018-piano-hands-for-guitar-scores.md)), and Play-along reads MuseScore,
> MusicXML and MIDI, draws the notation and plays a sampled piano
> ([ADR 0014](adr/0014-play-along-own-parser.md), [ADR 0015](adr/0015-notation-with-verovio.md)). The static build
> (ADR 0031) was missing too.

## Must never break

1. **No practice data is lost.** On the Pi every change reaches the disk at once and GitHub within about 20 s (or on
   leaving a piece, hiding the page, or shutdown); if GitHub is unreachable, commits wait and retry, and the pill says
   so. In the static build every change is written straight to the browser's storage or Google Drive and awaited, and
   a failed save stays in the pill until that kind of save succeeds. Two devices writing at once must not lose each
   other's data (drawings, loops, hard bits and the practice log are saved as changes or per item, not as whole
   documents; notes, tags, the target tempo and the setlists are refused when they started from an older version, and
   the person chooses what to keep, [ADR 0057](adr/0057-a-stale-save-is-refused.md)).
2. **The original PDF and music files are never modified.** Drawings and transpositions live beside them.
3. **Drawings stay where they were drawn** at any zoom, layout or screen size.
4. **The metronome keeps time.** Sample-accurate scheduling, no drift over an hour (unit tested).
5. **The data repo stays readable by a human**: plain JSON with one point per line, JSONL logs,
   commit messages that say what changed.
6. **Nobody gets in without the Google gate**: on the Pi the app trusts only the nginx network, and the gate's email
   says whose place, settings, log and bests a request reads and writes. (The static build has no server and no gate;
   a visitor can only reach their own browser or their own Drive.)
7. **One person's place and bests never overwrite another's.** Where you left off, play-along settings, the practice
   log and best speeds are per person; pieces, scores, music, drawings, hard bits themselves, loops, setlists and
   metronome settings are shared.

## Out of scope (for now)

Practising offline on the Pi, with a local queue that sends changes later (the installed app opens without a connection, but only the
static build has its data in the browser, [ADR 0060](adr/0060-installed-app-and-service-worker.md)), and stylus pressure tuning. See
[todos](todos/_index.md).
