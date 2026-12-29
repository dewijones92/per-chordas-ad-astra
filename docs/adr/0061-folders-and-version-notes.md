---
title: Pieces have folders and versions say what they are, and commits made on GitHub are picked up
status: accepted
date: 2026-12-28
updated: 2026-12-29
---

# 0061 · Folders, version notes and quiet pulls

## Context

A guitar piece can now have several piano versions: easy, full, a richer one. They were a bare row of names, with nothing to say what
a version is like, how hard it is, how it sounds or who checked it. The library was one flat grid. And these versions are written into
the data repo from outside the app, where the Pi only noticed them when some save happened to push.

## Decision

1. **A folder is a text on the piece**, `folder: "Guitar to piano/Tárrega"`: at most 3 levels, 60 characters a name. There is no list of
   folders, so there is nothing to keep in step and no empty folder. `packages/shared/src/folders.ts` works the tree out.
2. **The open folder is in the address as a path**, `/folder/Guitar%20to%20piano/T%C3%A1rrega`, so back, reload and links work. It is not
   a query, because in the public build, whose pages are behind a `#`, a query stays when the page changes.
3. **Folders show only on the plain library.** A search, a tag or a setlist looks everywhere and gives one flat list whose cards name their folder.
   Practise today and Continue also look everywhere, and show at the top level only. 🎲 Pick for me picks from the open folder and
   everything below it.
4. **A version's facts sit on its line in `music`**: `about`, `level`, `recording` (a file in the same piece's `tracks`) and `checks`. All
   are optional, so an older file reads as it did and nothing is written until one is used. Since 29 Dec 2026 the app plays every version
   itself, so `recording` is no longer played; `performance` is the field that matters ([ADR 0062](0062-the-app-plays-every-version-live.md)).
5. **Checks are read-only in the app.** They record what a program, an agent or a person found, so they are written where that work is
   done. A check that is still `open` is always in sight, never only behind the press that shows the rest. The rest is one line, how
   many and the day of the last, that opens.
6. **The app changes one version at a time**, with `describeFile` ([ADR 0041](0041-one-item-at-a-time-saves.md)). The store keeps its own
   facts when a whole `music` list is sent, so a page opened earlier cannot wipe them. `about`, like the piece's own `folder` and `about`,
   is refused when it changed elsewhere ([ADR 0057](0057-a-stale-save-is-refused.md)); for `level`, one choice of five, the last one wins.
7. **A recording that is gone is nothing, not an error.** Removing a track also removes it from the versions that name it.
8. **The server asks GitHub for new commits** every 5 minutes (`PULL_EVERY_MS`, 0 for never) and when the library is opened, at most once
   a minute (`PULL_GAP_MS`). The library's answer never waits for it.
9. **A pull only runs when nothing is waiting here.** It uses the queue, the repo gate and the conflict check a push uses
   ([ADR 0002](0002-batched-autosave-commits.md)). It fetches outside the gate, so saves go on, then looks again inside the gate: if anything was
   saved meanwhile it leaves the files alone, because the push that follows fetches too.
10. **A failed pull is a log line, not a red pill.** Nothing the person made is at risk. Every pull, skip and failure says why in a
    `dewidebug sync pull` line.

## Consequences

- A library that is already open shows what a pull brought the next time it is opened or refreshed.
- Renaming a folder means changing each piece in it.
- A slow fetch holds up the next commit for as long as git allows it (120 s), but never a save.
- Whoever writes `piece.json` from outside must keep to the shapes in `packages/shared/src/schemas.ts`.
