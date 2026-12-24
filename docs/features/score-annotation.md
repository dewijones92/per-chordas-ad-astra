---
title: Score viewer and annotation
status: shipped
updated: 2026-12-24
---

# Score viewer and annotation

**Viewing.** pdf.js renders a page to a canvas when it comes within 1½ screens of the score panel, at device pixel
ratio, and frees the canvas and pdf.js caches once it is further away; the document is destroyed on leaving the
score. Tested on real scans (2026-10-07): a 128-page JBIG2+JPX method book opens in ~0.3 s and paints its first
page in ~1.1–1.4 s, mid-book pages in ~0.1 s, with ~9 MB of retained JS heap; CCITT fax and vector scores too.
Layouts are **Page** (fit one whole page, the default), **Two** (a spread) and **Width**; the choice
follows you between devices. **🔄 Turn** in a page's top-right corner turns that page a quarter turn clockwise,
with its drawings, for everyone who opens the score (11 Nov 2026, Dewi: "Why is this page horizontal? ... rotate
each page individually"; his Capricho Árabe PDF asks for pages 3–8 sideways, and the app followed it). Four clicks
bring it back; the PDF itself is never changed (ADR 0003). **🔼 Fewer controls**, beside the layouts in the Score view (11 Nov 2026, Dewi: "I
thought we did a button that removed all the vertical waste ... I can't do it on this. Is it only on the piano
pieces?"), hides the app's top menu and the piece's title bar as it does in Notes and Both, so a fitted page grows
taller; ⬅️ Library, the view switch and the save status move to the top of the right-hand column. It follows you
between devices, and 🔽 More controls brings the bars back. In Notes and Both the play-along's own Fewer controls
does this instead. **🧘 Distraction-free** (`\`, 24 Dec 2026, [ADR 0055](../adr/0055-distraction-free-mode.md)), in the piece's title bar or at the
top of the right-hand column, shows only the music, full screen. The toolbar, the bookmark bar and the right-hand column float over
the score when the mouse moves or Tab is pressed, and hide 2.5 seconds after it rests, without moving the page. While you draw they stay away until
the pointer leaves the page or nears the window's edge. A failed save, a lost connection and a running recording stay in sight.
**🚪 Show everything**, `\` or Esc leaves; a reload always starts with it off. Zoom −/+, or on the piece page `Ctrl` `+`/`−`/`0` and `Ctrl`+scroll or a trackpad pinch, which zoom the score instead of the whole browser (40–250%); each score keeps its own zoom, on every device (ADR 0013). `→`/`PageDown` and `←`/`PageUp` turn pages; inside a page taller
than the screen they scroll by 85% of the screen first.

**📖 Turn by bars** (12 Dec 2026, ADR [0049](../adr/0049-turn-by-bars.md)). With the metronome running, the page can turn
by itself so the hands stay on the guitar. In the dock's Metronome section a **📖 Turn by bars** button (off by default,
remembered per piece and per person) shows a small bars box in the top-left corner of every page: type how many bars
the metronome plays on that page (1 to 64) and leave the box or press Enter; it shows ⏳ then ✅ or ❌, an empty box clears
the page, and `⚠️ 1 to 64` says a number is not allowed. The bars are saved on the piece one page at a time
(`PUT /api/pieces/:id/page-bars/:file/:page`, `Piece.pageBars`) and are shared by everyone who opens the score. When the
metronome starts, the bar being played is bar 1 of the page on screen; the page turns, as `→` does (`ScoreViewerHandle.turn`,
`turn.ts`), on the last beat of its last bar, counted from the metronome's own ticks (`tick.bar`), and counting goes on
to the next page, stopping at a page with no bars set. The dock shows `📖 Turn in 2 bars` falling to `1 bar`, or
`📖 Set the bars on page 2 to turn it`, and nothing on the last page; nothing appears above the score. Meant for Page
layout; in Width a turn is a screenful and in Two a row, as the key is. A page turned by hand during a run does not
restart the count, and stopping the metronome or switching the button off does. The count and the maths are in
`score/turn-by-bars.ts`, fed by `score/use-turn-by-bars.ts`.

**Drawing.** Tools, with keys: select `V`, pen `P`, highlighter `H`, eraser `E`, text `T`, line `L`,
arrow `A`, box `R`, circle `O`, stamp `S`. Six ink colours and four highlighter colours, three sizes.
Stamps: fingers 1–4 and T, strum ↑↓, P/H/S, repeat signs, ✓ and !. Select to move; `Delete` removes;
double-click text to edit. `Ctrl+Z` / `Ctrl+Shift+Z`. A drag (move or erase) is one undo step.
The same tools draw on a Play-along notation strip in its ✏️ Draw mode (ADR 0016); there the drawing keys
belong to the notation, so `Ctrl+Z` never undoes the PDF's marks.

**Marks from other apps.** The first time a score opens, marks made in other apps (Preview's handwriting, highlights, strike-outs, lines and text boxes) are copied into the app's own drawings, with the same shape, colour and place, and the PDF's copies stop being painted, so each mark shows once and can be selected, moved, erased and undone. The PDF file itself is untouched. If a PDF holds a kind of mark the app cannot convert, it is left exactly as it was. See [ADR 0011](../adr/0011-import-pdf-annotations-as-drawings.md).

**Bookmarks.** "🔖 Bookmark" under the score saves the current page and offset with a name; the jump
bar scrolls back to it. Each bookmark is added (`POST /api/pieces/:id/bookmarks`) or removed
(`DELETE /api/pieces/:id/bookmarks/:bookmark`) on its own, never as the whole list, so a second device or browser that
still shows an old list cannot drop a bookmark someone else added or bring back one that was deleted (11 Dec 2026, ADR
[0038](../adr/0038-pdf-hard-spots.md) decision 8). The jump bar shows ⏳ then ✅ or ❌ beside the buttons for each add or
remove.

**Hard spots** (9 Dec 2026, ADR [0038](../adr/0038-pdf-hard-spots.md)). A bookmark becomes a hard spot when it is given a
target tempo: **🎯 Make a hard spot** asks for the bpm (prefilled with the piece's target tempo or the metronome's), and
leaving the answer empty later makes it plain again. A hard spot reads `🔥 Bars 17-32: 60 of 100 bpm` (click to jump), with
**🎯 Target tempo** and **📈 I managed…**, which asks for the bpm you managed today (prefilled with the metronome's) and keeps
it only if it beats your best. Recording also marks the spot as tried today; it adds no session to the practice log
(only timed practice is a session; the new best is logged as a separate non-session line, see 📈 History below). Each save shows ⏳, then ✅ or ❌ beside the buttons. The tempo fields are `targetBpm`, `bestBpm` (the owner's) and a
`best` map (other people's) on the bookmark in `piece.json`; they are written only through
`PUT /api/pieces/:id/bookmarks/:bookmark/target` and `/best`; adding a bookmark again by its id changes only its name and place and keeps them.
Hard spots feed Practise today ([library](library.md)); plain bookmarks do not.

**📈 History** (12 Dec 2026, ADR [0048](../adr/0048-tempo-history.md)). A hard spot also has a **📈 History** button
beside **📈 I managed…**. It opens a small popover (not part of the jump bar, so nothing above the score moves) with the
best tempo for each day as the practice log's BPM chart with the target as its line, and a count of the new bests
(`📈 2 new bests on 1 day`); ⏳ while it loads, `❌` with the reason and a Retry if it cannot, and a line saying nothing has
been beaten yet. It comes from the log line each raise writes ([practice log](practice-log.md)); a raise before this
feature is not in it, and the chart is per day, so two raises the same day are one point.

**🪜 Ladder** (12 Dec 2026, ADR [0044](../adr/0044-tempo-ladder-for-hard-spots.md)). A hard spot also has a **🪜 Ladder**
button. It starts the metronome at your best minus 10 bpm (70% of the target when you have no best; never under 20 bpm
or over the target) and steps it up every few bars until the target, then holds there, using the **speed trainer's**
step and bars (set on the Metronome page) through the metronome's own `bpmForBar`. While it runs the spot shows the tempo
(`🪜 85 bpm, climbing to 100`, then `🪜 Holding at 100 bpm`) and the button reads `⏹️ Stop ladder`. Stopping offers
**🏆 Record N bpm as best** (N is the tempo of the bar being played) when N beats your best, saved through the same
raise-only route as 📈 I managed… with ⏳ then ✅ or ❌; nothing is recorded unless you tap it. A ladder never changes
your saved metronome settings, and starting the metronome normally afterwards runs those.

**Saving.** 800 ms after the last change what changed since the last save is sent (`PATCH`: the marks added or
edited, and the ids removed; ADR 0030), and the server applies it to what it holds, so marks made meanwhile in
another tab or by the other person are kept. It describes which pages changed. Hiding the page or leaving the piece sends a keepalive save and a flush; when a save is already on its way the
keepalive one carries everything not yet confirmed, so a save that then fails cannot lose its strokes. A failed save is retried
(2 s, 5 s, 15 s, then every 30 s) with a visible "Drawings not saved yet" strip; if the existing drawings could not
be loaded, drawing is paused (with Retry) so a save can never overwrite them. The "Drawings loading", "could not be
loaded" and "not saved yet" strips are an overlay over the top of the score (`DrawingStatusSlot`, no height in the
column), because in Page layout the pages are fitted to the score area's height and a strip in the flow resized every
page and moved the reader's place when a save failed or recovered (11 Dec 2026; the same rule as the PDF-mark check).

Files: `apps/web/src/score/*`, `apps/web/src/annotate/*`, `DataRepo.changeAnnotations`, `packages/shared/src/annotation-changes.ts`, `DataRepo.importPdfMarks`, `apps/web/src/piece/SpotControls.tsx`, `SpotLadder.tsx`, `ladder.ts`, `hard-spots.ts` and `bookmark-status.ts`, `apps/web/src/practice/TempoHistory.tsx`, `CoreRepo.putBookmark/removeBookmark/putBookmarkTarget/putBookmarkBest/listBests/putPageBars`, `apps/web/src/score/turn-by-bars.ts`, `use-turn-by-bars.ts` and `PageBarsField.tsx`, `apps/web/src/piece/TurnByBarsControl.tsx`.
Tests: `history`, `geometry`, `turn`, `zoom`, `pdf-marks`, `hard-spots`, `ladder`, `spot-ladder`, `metronome-provider-ladder`, `tempo-history`, `tempo-history-view`, `turn-by-bars` and `turn-by-bars-view` unit tests; `e2e/annotate.spec.ts`, `e2e/zoom.spec.ts`, `e2e/pdf-marks.spec.ts`, `e2e/hard-spots.spec.ts`, `e2e/tempo-history.spec.ts`, `e2e/turn-by-bars.spec.ts`.
