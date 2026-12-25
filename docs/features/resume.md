---
title: Resume where you left off
status: shipped
updated: 2026-12-25
---

# Resume where you left off

Dewi, 7 Oct 2026: _"I always wanna resume from where I left off."_

- Opening the app at `/` goes back to the last place you were (a piece, the log or the tools page). If
  you last left from the library, it opens the library. Any other URL opens exactly that URL.
- On a piece: the score tab you last had open, scrolled back to the same page and spot (saved 300 ms after
  scrolling stops). Changing layout or zoom also keeps your place. Each score's **zoom**, the **page layout**
  (Page / Two / Width) and the **library sort** are kept too, and follow you between devices.
- The looper: same track, playback position, speed, A-B loop and its 🔁 Loop switch (saved on pause, every 2 s while
  playing, and when the page closes). What the looper and the timer hold at that moment is written first and then
  pushed, whatever order they were mounted in (`onResumeFlush`; 11 Dec 2026, ADR
  [0010](../adr/0010-resume-state-on-the-server.md)); before, a closing page pushed the copy from before it.
- **A big state still gets through at page close** (12 Dec 2026, ADR 0010). Chrome refuses a keepalive request over
  64 KiB, and the close-time push used to send the whole state, so a person with years of pieces lost everything written
  at close. It now sends only what changed since the server last answered (`resumeChangesSince` in
  `packages/shared/src/resume.ts`; the server's merge keeps the rest). If even that is over 60,000 bytes it goes without
  keepalive, which a closing page may drop. A push from a page that stays open sends the whole state as before. The
  console line `dewidebug resume keepalive push` says which was sent, with both sizes. Known gap: with nothing confirmed
  by the server yet (the start-up pull failed) the whole state is sent, so a very big state loses the close-time push
  until one push or pull has been answered.
- The practice timer: an unfinished session comes back **paused** at its time so far, so a closed laptop
  never logs hours you did not practise.

- **Practise today** keeps two stamps here (ADR [0025](../adr/0025-practise-today.md)): when each hard bit's
  loop was last played (`bitsTried`) and which suggestions you marked done for today (`todayDone`). A PDF hard spot
  (ADR [0038](../adr/0038-pdf-hard-spots.md)) is stamped in `bitsTried` when you record a tempo on it, under the same key
  shape `<piece>/<pdf>/<bookmark>`.
- **Timed session minutes** (ADR [0039](../adr/0039-timed-practise-session.md), 9 Dec 2026) keep the number of
  minutes per item in Practise today's timed session (`sessionMinutes`: `{ minutes, at }`, 1 to 60, empty means 5; the
  newest stamp wins). The running session itself is not stored: a reload ends it.
- **Timed session rounds** (ADR [0046](../adr/0046-interleaved-rounds.md), 12 Dec 2026) keep whether the `🔁 2 rounds`
  switch is on (`sessionRounds`: `{ on, at }`, empty means off; the newest stamp wins), the way the minutes are kept.
- **The language** (ADR [0058](../adr/0058-english-and-taiwanese-mandarin.md), 25 Dec 2026) is kept per person
  (`language`: `{ code, at }`, `en-GB` or `zh-Hant-TW`, empty means English; the newest stamp wins). It is applied from this
  browser's copy before the first render and again after every pull. A switch made while a pull is in flight is kept, also when
  the answer turns out to be another person's; otherwise the other person's own language applies.
- **Turn by bars** (ADR [0049](../adr/0049-turn-by-bars.md), 12 Dec 2026) keeps, per piece, whether `📖 Turn by bars` is on
  (`turnByBars`: `{ <piece>: { on, at } }`, empty means off; the newest stamp wins per piece, only changed pieces are sent,
  the entry goes with its piece). The bars on each page are not here: they are on the piece, shared by both people.
- **Next-time notes** (ADR [0047](../adr/0047-next-time-notes.md), 12 Dec 2026) keep, per Practise-today item key, the one
  line you left yourself in a timed session (`nextTime`: `{ text, label, at }`, at most 200 characters, `label` the item's
  name when it was written). The newest stamp wins per key; clearing is a stamped empty `text`, never shown; only the
  entries that changed are sent; the notes go with their piece (`todayKeyIsPiece`).
- **Trouble spots** (ADR [0013](../adr/0013-where-preferences-live.md), 4 Dec 2026) keep, per music file, how hot each
  written bar is and how often it was played (`trouble`: `{ at, bars: { <measure>: { heat, plays } } }`), so the bar strip
  colours the same bars on every device. The newest stamp wins per file; clearing is a stamped empty entry.
- **Loop ribbons** (ADR [0034](../adr/0034-loop-ribbons.md), 8 Dec 2026) keep, per music file, each stretch you loop and
  how often (`looped`: `{ <file>: { <written key>: { range, passes, top, last, day, dayPasses } } }`). Unlike the entries
  above they have no stamp of their own: spans merge one by one, taking the larger count and fastest speed and the later
  `last`, so two devices that both looped a stretch never lose each other's rounds. At most 60 spans a file are written by
  the app and a merge keeps at most 120 (the most recently looped).

**A deleted piece is forgotten** (11 Dec 2026, ADR [0010](../adr/0010-resume-state-on-the-server.md)): deleting a piece
removes its place from every person's resume state (and from the browser-only build's `resume.json`), and the browser
that deleted it forgets it too. A device that never saw the deletion and opens the dead piece (a 404) forgets it itself and
asks the server to, and if it got there by resuming, opens the library instead of the error page. The one function is
`pruneResumeForPiece` in `packages/shared/src/resume.ts`.

**And it stays forgotten** (24 Dec 2026): the deletion leaves a mark with its time (`forgotten`: `{ <piece>: at }`), and
every merge drops places of that piece from before it. So another device cannot push its old copy back, and a new piece
with the same name starts clean. A device that still has the deleted piece open and keeps using it can still add to it
(ADR 0010).

**A resume file the server cannot read** (half-written, the wrong shape, a read error; 11 Dec 2026, ADR
[0010](../adr/0010-resume-state-on-the-server.md)) is renamed to `.state/resume.json.bad-<time>` (or
`resume-<person>.json.bad-<time>`) with an error in the log, and that person starts fresh; it is never written over,
and a missing file is simply empty. Deleting a piece prunes each person's file the same way, so one bad file does not
stop the rest.

**Per person** (ADR 0019): with `OWNER_PERSON` set, each person signed in through the gate has their own resume
state, so their last piece, play-along settings and zoom are their own.

**In static builds** (ADR 0031) the state is `resume.json` in browser storage or Google Drive. Every change reads the
file fresh first and they run one at a time, so two devices on one Drive keep each other's places (24 Dec 2026). A read
that fails (a network error talking to Drive) is not treated as "nothing saved": the merge stops and writes nothing, the
app keeps using this browser's copy and tries again at the next push. Only a file that is there but not valid is treated
as empty (4 Dec 2026: any read error used to count as empty, and the merge then replaced the saved state with the
incoming one).

**Across devices**: the state lives on the Pi, outside git, and each entry's newest stamp wins
([ADR 0010](../adr/0010-resume-state-on-the-server.md)). Open on the laptop, carry on from the phone. Files:
`packages/shared/src/resume.ts` (schema + merge), `apps/server/src/store/resume-store.ts`,
`apps/web/src/resume/resume.ts`, plus hooks in `App.tsx`, `ScoreViewer`, `PiecePage`, `Looper` and
`PracticeTimer`. Tests: shared merge tests, server route test (newest wins, invalid rejected), sync-engine test (`.state/` never
committed), `test/resume.test.ts`, and `e2e/resume.spec.ts`, which includes **two separate browser profiles**: the
second opens on the first's piece and page (the restore was seen to fail when disabled), and `e2e/devices.spec.ts` (zoom,
layout and library sort in a second browser).
