---
title: Practice timer and log
status: shipped
updated: 2026-12-12
---

# Practice timer and log

- On a piece: **Practise** / Pause / **Done**, then log the top clean tempo (pre-filled from the
  metronome) and a note. One JSON line per session in `log/YYYY/MM.jsonl`.
- **A laptop's sleep is not practice** (11 Dec 2026). The timer counts wall-clock time, so a lid closed for an hour with
  it running used to log an hour. While it runs, its 250 ms tick is a heartbeat; when a tick arrives more than 150 s
  after the last one (`SLEEP_GAP_MS`, set above the once-a-minute tick Chrome gives a hidden tab so a tab left in the
  background is not mistaken for sleep) the timer is paused at the last heartbeat (`heartbeat` in `timer.ts`, pure and
  unit tested) and says `💤 The computer was asleep, so about 30 min was left out. Press Resume to carry on.` It stays
  paused until Resume, and the saved place (resume state) is written with the corrected time too. A sleep shorter than
  150 s still counts. Play-along's own logging is a separate timer and is not changed.
- Per piece: session count, total time, a target tempo, and a **BPM-over-time chart** (best tempo per
  day against the target line). The target tempo box takes a whole tempo from 20 to 400 bpm and saves after a pause;
  anything else (500, 15) says `⚠️ Enter a tempo between 20 and 400 bpm.` and saves nothing (11 Dec 2026: it used to
  be dropped silently), with the same check and message as a PDF hard spot's target (ADR 0038); emptying the box
  clears the target. A failed save says `❌ Not saved yet. Trying again.` and is retried ([sync](sync.md)).
- **Play-along logs itself** (Dewi, 24 Oct 2026): after at least a minute of playing along, a session is
  logged when you leave the piece or stay paused for two minutes. Only time actually playing counts. Switching between
  Score, Both and Notes views on the same piece pauses timing without splitting the session (`PlayAlongPractice` lives
  on the piece page, 29 Nov 2026). When the page is hidden while the music is still playing, the session so far is
  logged and timing carries on from that moment, so the rest of the playing is counted in the next session (4 Dec 2026:
  it used to stop at the hide). The
  note names the file, the bars looped and the top speed ("Play-along: Gran Vals, looped bars 12–16, up to
  75% speed"), and the tempo is the file's tempo × that speed, so the chart shows the hard bits getting
  faster. Delete it from the log like any other session.
  **A save that fails is not lost** (11 Dec 2026): the session is taken out of the tally before it is sent, and a
  rejected `POST /api/sessions` used to lose it for good. The page now hands it back (`PlayAlongPractice.restore`) as
  its own session, with its own file name and numbers, and sends it again on the next 15 s check, or when the page is
  hidden or left, ahead of any newer minutes; each session is in flight or waiting, never both, so a retry does not log
  it twice. The failure shows as the sync pill's red `Not saved` (the `practice log` kind, cleared by the next practice
  log save). A request that reached the server but whose answer was lost can still be logged twice, since the log has
  no id to dedupe on.
- **A hard spot on a PDF does not log** (9 Dec 2026, ADR [0038](../adr/0038-pdf-hard-spots.md)): **📈 I managed…** on a
  bookmark records the tempo on the spot and stamps it as tried, but adds no session, so the BPM chart, the streak and
  "last practised" count only timed practice.
- **A timed Practise today session does not log** (9 Dec 2026, ADR [0039](../adr/0039-timed-practise-session.md)): its
  countdown is a pacing aid and its summary minutes are on screen only. Real practice inside it is logged as usual, by the
  practice timer and by Play-along when you leave each piece; moving from one item to the next on the same piece
  remounts the piece, which logs what Play-along had played so far.
- **A new best of a hard spot or hard bit is a line in the log that is not a session** (12 Dec 2026, ADR
  [0048](../adr/0048-tempo-history.md)). Each time `putBookmarkBest` or `putHardBitBest` actually raises a best, one
  `BestMark` line (`kind: 'best'`, the spot's or bit's key, its tempo or speed and hand, `who` for anyone but the owner)
  is appended to the month's file, inside the piece's lock; a best that is not faster writes nothing. No reader of
  sessions counts it: `listSessions` leaves it out, so no minutes, streak, "last practised", chart point or Practise
  today ranking comes from it, and `listBests` (`GET /api/bests?pieceId=`) reads it back, per person. It feeds
  **📈 History** (best per day, [score annotation](score-annotation.md) and [play-along](play-along.md)); bests from
  before this change are not in it.
- The **Practice log** page shows the day streak (today counts once you practise), minutes this week
  (weeks start Monday), sessions logged, a four-week bar chart, and recent sessions. It refreshes when a save
  finishes, so a session logged as you left a piece appears without reloading.

- **Per person** (ADR 0019): each session someone other than the owner logs records who (`who`, a person key from the gate's email), and
  the log, the piece's totals and the library's practised sorts show only your own; lines from before count as
  the owner's. Hard-bit best speeds are per person too.

Files: `apps/web/src/practice/*`, `DataRepo.addSession/listSessions/listBests`, `apps/server/src/person.ts`.
Tests: `test/practice.test.ts`, `best-history.test.ts`, `best-history-http.test.ts`, `best-mark.test.ts`, `e2e/practice.spec.ts`, `e2e/people.spec.ts`, `e2e/tempo-history.spec.ts`.
