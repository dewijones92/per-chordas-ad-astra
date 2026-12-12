---
title: A timed Practise today session that chimes and waits, never jumping mid-pass
status: accepted
date: 2026-12-09
updated: 2026-12-12
---

# 0039 · A timed Practise today session

## Context

Practise today (ADR 0025, 0038) says what to work on but leaves the pacing to the player: a hard bit gets ten
minutes and the other four items get none. Dewi approved the idea on 9 Dec 2026: walk the list a few minutes per
item, chime when the time is up, and wait. The two things to get right are that nothing moves by itself (a player
mid-pass must never be thrown to another piece) and that the practice log stays honest (ADR 0038 decision 7: only
real, timed practice is logged).

## Decision

1. **The session is a small pure state machine** (`apps/web/src/practice/timed-session.ts`, unit tested with a fake
   clock). Phases: `running`, `finishing` (time is up and a looping pass is still playing), `timeUp` (the choices are
   showing) and `summary`. Time is wall-clock (`Date.now()`), so a session keeps counting while the tab is in the
   background or on another page. There is no pause: it is a stopwatch on the item, not a practice timer.
2. **The list is a snapshot taken when Start is pressed**, the items Practise today was showing (up to five), each as
   `{ key, name, href }` where `href` is `suggestionHref`, the very link a click on the line follows. Opening an item
   is `navigate(href)`, so Play-along opens the bit's loop, a PDF spot opens at its bookmark and a piece opens plain,
   exactly as today. The list does not re-rank during the session (a bit rests for a day once its loop is played, which
   would otherwise remove the item being practised).
3. **Minutes per item** is a small `⏲️ Minutes per item` number beside the Start button (`CountInput`, 1 to 60,
   default 5). It is a per-person setting in the resume state, `sessionMinutes: { minutes, at }` (ADR 0010, 0013, 0019):
   per person, outside git, newest wins when two devices disagree, empty by default. The session copies the number
   when it starts, so changing it mid-session changes nothing.
4. **The provider lives at the app level, next to the metronome** (`TimedSessionProvider`, inside `MetronomeProvider`
   in `App.tsx`). The session survives moving between pages and does not survive a reload: its state is not stored,
   because a restored countdown would chime for a session the player has long forgotten. The Start tooltip says so.
   One session at a time: Start is disabled while one is running, and a finished session's summary is replaced by the
   next Start.
5. **Time up chimes and waits.** `tick` is checked every 250 ms, and also at once when the tab becomes visible (11 Dec
   2026: a hidden tab throttles the interval, so a chime due while it was hidden was late until the next tick; both
   call one `checkExpiry`, so a looping pass still finishes first). When the item's time runs out it chimes once
   (`playChime`: three rising clicks, 784, 1175 and 1760 Hz, from the metronome's own `playClick`, so there is no second
   sound engine and no sampled file; the rising triple is not a beat the metronome ever plays). The metronome engine owns
   the audio context (`unlock()`, `chime()`); Start unlocks it from the click so the chime is allowed to sound later.
   Then the card says `⏰ Time’s up` and offers `➡️ Next item`, `➕ 2 more minutes` and `⏹️ End session`. Nothing
   navigates until Next is pressed.
6. **A looping pass finishes first.** Play-along registers a handle with the session through a second, separate context
   (`session-bridge.ts`: stable, so a ticking countdown never re-renders Play-along). If a loop is switched on and the
   player is active when the time runs out, the phase is `finishing` and the chime sounds at once. The session waits for
   the player's own `loop` event, which fires when the played position wraps, not when the pump schedules the wrap about
   150 ms earlier (CLAUDE.md: the loop wrap is scheduled early). Then it pauses Play-along on the next tick of the event
   loop, so the pass record being written by the same event is complete, and shows the choices. Play-along stopped by
   the player while finishing settles the session at once; a pass that never wraps (Wait for me holding for a note) is
   given up on after 90 seconds. Without a loop, or with nothing playing, the music is left alone and only the chime
   and the choices appear.
7. **`➕ 2 more minutes` counts from the moment it is pressed**, not from when the item started, so a chime left for ten
   minutes does not re-fire at once. Pressed before the time is up it adds two minutes to what is left. The extra time is
   for this item only; the next item gets the minutes setting again.
   (11 Dec 2026) Pressed after time was up, it folds the minutes the countdown ran into the item's spent time and starts
   a fresh two-minute countdown from the press, so the wait at the chime is never counted (decision 12).
8. **Where it shows, and what stays put.** On a piece the session card is the first block of the dock, under the
   Play-along bar and above the Metronome section; the score area is not touched, so nothing appears or vanishes above
   the score and no Play-along control row gains a line. On every other page a small card is fixed to the bottom right
   (`position: fixed`, so it takes no room and moves nothing). It carries the item, `⏳ m:ss left`, the status and the
   three buttons, and wraps its text.
9. **Opening a different piece mid-session keeps the session going**: it is the player's choice, the countdown keeps
   running and the card is on that page too; Next opens the next item of the list whatever page the player is on.
10. **Same-piece items remount the piece.** `PiecePage` reads `?bit=` and `?spot=` once, when it mounts. Two items of one
    piece would otherwise leave the second link unread, so `App.tsx` keys the piece route by `<id>:<open count>`, a
    counter that only a session's Start and Next raise. A remount runs the piece's normal clean-up, so Play-along's own
    time is logged (decision 12) before the next item opens.
11. **No keyboard shortcut.** ADR 0020's table has no free key that suits and every control is a button.
12. **The session logs nothing itself.** Real practice time is recorded exactly as before: by the practice timer and by
    Play-along's own logging when the piece is left. The summary (`✅ 3 of 5 items · ⏱️ 14 min`) counts items finished
    with Next, or with End after the time was up, and the minutes the countdown ran. It is on screen only and is never
    written to the practice log, which would put invented minutes into the totals.
    (11 Dec 2026, a bug against this decision: the minutes were counted from the start of the item to the press of
    Next or End, so the wait at `⏰ Time’s up` was counted, and a five minute item left for a quarter of an hour
    showed 15 min. Each item now adds at most the length of its countdown, and an extension adds only what it gave.)

13. **Next asks before it throws away an unkept recorded take** (11 Dec 2026, Dewi: "sensible decisions"; an exception
    to ADR 0036 decision 3's "no confirmation on leaving"). Next opens another page and unmounts the piece, which
    discards a Record myself take that is recording, being prepared or finished and not kept as a track. Next is
    pressed on a card away from the recorder, so nothing tells the player a take is about to go, and a take is the one
    thing Next loses for good. The recorder publishes "has an unkept take" through the session bridge (`unkeptTake`,
    beside Play-along's handle), and `next` asks with `window.confirm`; no keeps the item and its countdown as they
    were. It asks only when Next would navigate: on the last item, and for End, nothing opens and nothing is asked.

## Update, 12 Dec 2026: two rounds

A `🔁 2 rounds` switch beside the minutes walks the snapshot twice, each item for half the minutes (decision 2's list is
repeated, nothing else in the machine changes). See [ADR 0046](0046-interleaved-rounds.md). Decision 12's summary then
counts steps, so a two-item list walked twice reads `4 of 4 items`.

## Update, 12 Dec 2026: next-time notes

At Time's up the card offers one short line for the item, and the summary lists every finished item with a field for
its note; the machine now records its start time and which items were finished (`finishedItems`) for that. The note is
kept per person in the resume state and shown in Practise today and on the piece page. See
[ADR 0047](0047-next-time-notes.md). The session still stores nothing of itself.

## Consequences

- The chime shares the metronome's audio context; nothing new owns audio. If a browser keeps that context suspended
  (no Start click happened first), the chime is silent but the card still says `⏰ Time’s up`.
- A countdown does not pause: a break during an item is spent from its time; `➕ 2 more minutes` is the way to give it back.
- A reload, or closing the tab, ends the session without a summary.
- An item whose piece, bit or bookmark has been deleted (9 Dec 2026): the piece page that cannot find it (a missing
  piece, a missing music or PDF file, or a `?bit=` or `?spot=` that matches nothing) tells the session
  (`itemGone(path)`, the path passed by the page because the static build routes by hash), and only when it is the
  current item's page. The card then says `⚠️ This item is gone, so there is nothing to practise here. Open the next
item.`; Next and End work as before, and Next clears it.
- Practise today, left open past midnight, refreshes its clock every minute and when an item is marked done, so a done
  item no longer stays listed.
- An item that is no longer in Practise today after it is played (it rests for a day) is still in the session, since
  the list is a snapshot.
- Practise today's ranking, the stamps (`bitsTried`, `todayDone`) and the practice log are unchanged by a session.
