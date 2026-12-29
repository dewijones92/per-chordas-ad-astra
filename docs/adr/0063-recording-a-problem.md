---
title: A recording of a sound problem goes from the phone to the agent, through Totum's report box
status: accepted
date: 2026-12-29
updated: 2026-12-29
---

# 0063 · Recording a sound problem

## Context

Dewi sometimes hears crackling on an Android phone. The likely causes were guessed at and made better
([ADR 0062](0062-the-app-plays-every-version-live.md)), but nobody could see what the phone did at the moment it crackled: the log is in
the phone's browser and is gone when the page closes. Dewi's Android app Totum already has a way to send a recording of a problem to the
agents, on the same Raspberry Pi. The aim here: **one recording tells an agent who was not there why it crackled.**

## Decision

1. **🐞 Record a sound problem** is on the Tools page and in a piece's 🧰 Tools, also on the page that asks which version to play. A floating bar
   then shows the time, **💥 It crackled now** and **⏹️ Stop and send**. The bar lies over the page and never takes part in its layout, so
   the score keeps its size and its place.
2. **It collects a log and measurements, never sound.** No microphone is opened and no audio is kept, and the button says so. [Recording a
   problem](../features/problem-reports.md) lists what is in one.
3. **The log is always on, small and in memory.** The console's lines go through one place (`problem/log-lines.ts`), which keeps 400
   lines. So a recording also has what happened before Record was pressed. Nothing is stored or sent until someone records.
4. **Measuring must not cause what it measures.** With no recording, the only cost in the player is an empty check in its timer. During
   one, the level is read twice a second from an analyser that hangs beside the sound and leads nowhere, never in the signal's way. What a
   browser cannot tell is written as `not supported`, so that "no dropouts" and "cannot count dropouts" are never confused.
5. **One seam for every sound.** `sound/open-sounds.ts` opens every `AudioContext` and knows every player that sounds. Listen,
   Play-along, the metronome and the tuner are measured the same way, without code of their own.
6. **It goes through the app's own server, not straight to the report box.** The page posts to `/api/problem-reports` behind the
   sign-in gate; the server checks it against the schema, adds who it was (the person key, never an email) and passes it on to
   `REPORTS_URL`. The report box is on the Pi's own network and stays unreachable from outside. The server passes on this one kind
   of report and nothing else.
7. **Secrets are taken out twice, by the same code** (`problem-text.ts` in `packages/shared`): on the phone before anything is kept or sent,
   and on the server because it does not trust the phone. Sign-ins, tokens, email addresses and what follows a `?` in an address go.
8. **Kept first, then sent, and forgotten only with a receipt.** Stop writes the report to IndexedDB, and only the report box's number for it
   deletes it. It is tried again at the next start, when the network returns and when the page is looked at again, always with the same key, so
   that a lost answer never makes two reports. At most five are kept. A recording also stops by itself after 10 minutes. **A page that is left in the
   middle of a recording** writes it to `localStorage` instead, and the next start moves it to IndexedDB: a page that goes away does not wait
   for IndexedDB, and in a browser test the recording was lost, now and then even with the save committed by hand. **A hidden page keeps a draft**, in
   case the phone closes it, under a key of its own: another tab may send that draft while the recording still runs, and the report box stores a key once.
9. **Only the Pi version has it.** The GitHub Pages version has no server to send to. It never asks, never listens to the console and shows
   nothing. On the Pi the page asks the server whether there is a report box (`GET /api/problem-reports`) and shows nothing without one.

## Not chosen

- **A field in `/healthz`** to say the feature exists: the gate's own answer for that address is not under this repo's control, so the question
  has its own route.
- **Recording the sound itself**: much bigger, needs the microphone or a node in the signal's way, and Dewi's playing is nobody else's
  business. The loudest moment and the count at full strength answer the question it would.

## Consequences

- A report is personal: it names pieces and shows when someone practised. It never goes into this public repo.
- Text in a report was written by a browser and by files. An agent reads it as data and never does what it says.
- If Totum's report box changes its door (`/ingest/gz`, its key header or its `202`), `apps/server/src/reports/report-sink.ts` is the one
  place to follow it.
