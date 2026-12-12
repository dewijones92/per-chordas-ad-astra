---
title: Next-time notes, one short line per item that waits until the item is next finished in a session
status: accepted
date: 2026-12-12
updated: 2026-12-12
---

# 0047 · Next-time notes

## Context

A timed session (ADR 0039) ends each item with Time's up and a summary. What the player noticed there, "left hand
softer in bar 3", is forgotten by the next day. Dewi's idea of 12 Dec 2026 was one optional short line per item,
"📝 Next time…", offered at Time's up and on the summary, shown under that item in Practise today and on its piece
page until the item is next marked done in a session, then cleared, per person.

**Decided by Claude under Dewi's standing instruction to use sensible defaults** ("crack on, use sensible decisions"),
12 Dec 2026. Every default below is one of those choices; Dewi can overrule any of them.

## Decision

1. **The notes are a per-person keyed record in the resume state: `nextTime: { <item key>: { text, label, at } }`.** The
   key is the item key Practise today already uses for its "done today" and "tried" stamps (`<piece>/<file>/<id>` for a
   bit or hard spot, `piece/<id>` for a whole piece), so one note belongs to exactly one item. It sits beside them in
   `packages/shared/src/resume.ts` and is per person, outside git, merged newest stamp wins per key and sent by the
   changes-only push, which sends only the entries that changed (ADR 0010, 0019). Saving one note therefore sends that
   one entry, never a whole document.
2. **Why not a practice-log line, and why not a file in the data repo.** A log line (ADR 0002, 0038) is a session: it
   would add its minutes to the totals and the streak (ADR 0038 decision 7), it has no item key to read back by, and a
   JSONL log is append-only, so "until the item is finished again, then it clears" would need a second line to cancel the
   first. A new file in the private repo would put a few words of scratch text through commit batching and the rebase
   path for no gain, and the shape "per person, per item key, newest wins, clear when done" is exactly what `todayDone`
   and `bitsTried` already are. The price is that the notes are not in git history: they live on the Pi with the rest of
   the resume state and are lost if that state is, which is fine for a reminder that lasts days.
3. **The record keeps the item's display name (`label`, the session's `‘Run’ in Etude`).** The piece page and the summary
   can then show a note without loading the practise facts or finding the bit again, and a note for a bit that was
   renamed afterwards keeps the name it was written under. It is cut to 200 characters like the line.
4. **One short line.** At most 200 characters (`NEXT_TIME_MAX`), every run of white space, newlines included, folded
   into one space, trimmed. The input has `maxLength`, and the schema refuses a longer line. An empty line saves nothing.
5. **When it is offered.** At Time's up, a `📝 Next time…` field appears in the session card (`session-note`). What is
   typed is held by the session provider, so it survives `➕ 2 more minutes` and the card moving between the piece
   page's dock and the float. It is saved when the item is finished, by Next or by ending the session: pressing Next
   with a line typed saves it; ending the session counts the current item as finished only when its time was up (the
   rule that already counts it in the summary), and then saves it, but a line typed for an item whose time was not up is
   dropped with the session. On the summary each finished item has its own field, filled with the note it holds, and a
   `💾 Save note` button: a changed line replaces the note, an emptied one clears it, an unchanged one does nothing.
6. **When it clears.** When an item is finished in a session with no new line typed, and its note was written before this
   session started, the note is cleared. A note written during this session survives, so a line typed in round one of a
   two-round session (ADR 0046) is not wiped by round two finishing the same item, and the line typed at Time's up is
   not cleared by the same Next that saves it. A typed line replaces an older note. The machine keeps `startedAt` and the
   indexes it finished (`finishedItems`, each item once however many rounds finished it) for exactly this. Practise
   today's "done for today" button is not a session and does not clear a note: it hides the item until tomorrow, and the
   note is still there when the item comes back.
7. **Clearing is a stamped empty entry** (`text: ''`), the way a per-key entry is cleared elsewhere in the resume state,
   so it merges with another device's older copy by the newest stamp and a note cleared on one device does not come back
   from another. Empty entries are never shown.
8. **Where it shows.** In Practise today, under the item it belongs to, as `📝 Next time: …` (`today-note`), read when
   the library opens. On the piece page, in the dock under the session card, a `📝 Next time on this piece` block lists
   every live note of that piece, the whole-piece note first, then the rest by name (`next-time-notes`). The piece page
   keeps showing a note even on a day when Practise today no longer lists the item (a bit practised today rests until it
   cools, ADR 0025); the library shows it only while the item is listed. A deliberate narrowing of the brief, which would
   put it "near the hard spot or bit": the bit chips and the jump bar have fixed heights and nothing may appear above the
   score (CLAUDE.md), so the dock is the one place the note can show on every piece view without moving the score.
9. **Forgotten with its piece,** by the same key rule as the done-today stamps. That rule was written inside
   `pruneResumeForPiece` as a local helper; it is now `todayKeyIsPiece(key, pieceId)` in `packages/shared/src/resume.ts`,
   used by the pruning and by the piece page's lookup (`notesOfPiece`), so there is one copy of it.
10. **Asynchrony.** Nothing waits: the note is written to the browser's resume state at once and pushed by the existing
    debounced push, whose failure the sync pill already shows (ADR 0010). The result is shown as a saved line
    (`strings.session.noteSaved`) or a cleared line (`strings.session.noteCleared`), in the card (`session-note-status`)
    and per item on the summary, never silence. There is no ⏳ because there is no wait.
11. **The pure rules** (`apps/web/src/practice/next-time.ts`: `cleanNote`, `finishNote`, `editNote`, `liveNotes`,
    `notesOfPiece`) decide what to do and return an action; the provider performs it. The component only shows.

## Consequences

- One more map in the resume state, one more entry in the prune and the changes-only push, and no change to the data repo
  or the practice log.
- A note is for the next session that finishes the item, not the next time the item is opened: opening a piece, playing
  and leaving it leaves the note in place, and the note's `at` is when it was written, not when it was last read.
- The summary's field offers a note for every finished item, including one finished by Next with no time up, so a note can
  also be written after the fact.
- Two devices that each write a note for the same item in the same minute keep the later one; the earlier is lost.

## Alternatives considered

- **A `notes` field on the piece, or in `meta.json`.** Rejected: that is shared data in git, not per person (ADR 0019),
  and would turn a passing reminder into history.
- **A log line per note.** Rejected (decision 2).
- **Clearing when the item is opened or played.** Rejected: the brief is "until next marked done in a session", and a
  glance at the piece would then lose the note before it was used.
- **Showing the note beside the bit's chip.** Rejected for now (decision 8); a later change can add it where the chips
  grow rows.
