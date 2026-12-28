---
title: Autosave immediately, commit in batches, push with backoff
status: accepted
date: 2026-10-07
updated: 2026-12-28
---

# 0002 · Batched autosave commits

## Context

Dewi chose "autosave, batched" over a Save button or a commit per stroke. One commit per stroke would
make an unreadable history; a Save button loses work.

## Decision

- The browser sends each change to the server straight away (annotations debounced 800 ms).
- The server writes the file atomically and records a human description ("Annotate 'Romanza'
  (romanza.pdf p.2)").
- After **20 s with no further change** (`COMMIT_IDLE_MS`), or on an explicit flush (leaving a piece,
  the page being hidden, `docker stop`), it makes **one commit** whose message lists the changes, then
  pushes.
- A failed push keeps the commits locally and retries at 5 s, 30 s, 2 min, then every 5 min. A
  non-fast-forward push fetches, rebases and retries once.
- A failed commit (a stale lock, conflicting edits) keeps its edits pending and arms the same retry. A push that runs
  in the same flush, because an earlier commit was still unpushed, leaves that retry armed when it succeeds and keeps
  the backoff step (8 Dec 2026: it used to cancel the timer, so the edits sat uncommitted until the next save).
- Commits made on GitHub are also fetched when nothing is waiting here ([ADR 0061](0061-folders-and-version-notes.md)).
- Every git command is cut off after 120 s, except a **push, which gets 15 minutes** (`pushTimeoutMs`, 4 Dec 2026):
  a backlog of 50 to 100 MB tracks on a slow uplink used to be killed at 120 s and restart from nothing on every retry.
- The rebase uses `--autostash`, because a save can land between a commit and the rebase. If git cannot re-apply that
  stash over what GitHub changed, the working tree holds conflict markers and the edit sits in `git stash`. The engine
  checks for unmerged paths or a leftover autostash entry (a stash whose message says "autostash"; one made by hand
  does not count) after the rebase, at every commit and at startup, and refuses to commit (and so never runs
  `git add -A` over the markers): the status says so (`Not committed`, with the files in the tooltip) until someone
  resolves the files on the Pi, runs `git add` on them, then `git stash drop` (4 Dec 2026). `git stash pop` is the wrong
  advice: the conflict is already in the working tree, so it fails with "needs merge". At startup a conflict is kept as
  the status and the rebase onto GitHub is skipped, so the conflict message is not replaced by "Local and GitHub copies
  have diverged".
- The UI pill shows the real state: _Saving…_ → _Saved on Pi_ → _In GitHub_, or _GitHub unreachable_
  with the next retry time.

## Consequences

- Up to ~20 s of edits exist only on the Pi's disk; a power cut loses nothing already written, and
  startup commits any stray files.
- `SIGTERM` handling matters: tini forwards it, and the server flushes before exiting (verified: the
  commit lands about 60 ms after `docker stop`).
