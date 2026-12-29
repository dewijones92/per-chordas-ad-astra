---
title: Library, search, tags and setlists
status: shipped
updated: 2026-12-29
---

# Library

- Piece cards with title, artist, tags, target tempo and counts in words: `🎹 4 versions`, `📄 1 score`, `🎧 2 tracks` (a track that is
  only a version's own recording is not counted). When every version is in one key and this device has opened the piece, the card says
  it: `🎵 C major`.
- **New piece** dialog: title, artist, comma-separated tags, optional PDF, optional MuseScore / MusicXML / MIDI file
  for Play-along. Picking a music file fills an empty title and artist from it. Creates and opens the piece;
  with music and no PDF it opens in Play-along. A failed upload keeps the created piece and does not upload
  a file twice on retry.
- **🎵 Start in C major or A minor** (in the dialog and beside ➕ Add music on a piece): when ticked, new music opens
  in C major, or A minor if it is in a minor key, by the nearest shift (saved as that one file's transposition); remembered per person, off until ticked
  ([ADR 0013](../adr/0013-where-preferences-live.md)).
- **🔍 Find a score** (top of the New piece dialog): search Mutopia and Wikimedia Commons for free, public-domain
  or openly licensed scores (ADR [0026](../adr/0026-find-a-score.md)). Each result shows title, composer, instrument,
  licence (a link), its files (PDF, MIDI) and a link to the source page. Choosing one runs the 🔎 File check on its
  music file, then **⬇️ Import** makes a piece with the PDF for the score view and the music file for Play-along.
  A PDF-only result says it has no check. A site that is down or has nothing is said plainly, per site. The piece keeps
  its licence and source page (`piece.source`), shown in the piece header as attribution. If one file cannot be fetched the piece keeps the other and says what was skipped; if none can be stored
  nothing is created. Search results are remembered for ten minutes and requests are spaced a second apart.
- **Sites it cannot search**: a notice above the Find search box (always visible) says MuseScore.com ("its robots.txt
  asks automated tools to stay out of search and downloads, and it blocks them") and IMSLP ("blocks automated
  downloads") are not searched, and gives **🔎 Search MuseScore.com ↗** and **🔎 Search IMSLP ↗** buttons that open
  the site's own search, with what you typed, in a new tab. The app never fetches either site.
- **🔗 Source on every piece** (ADR [0028](../adr/0028-piece-sources-and-ratings.md)): under the title of a piece,
  **🔗 Add a source link** (or **✏️ Edit** beside an existing one) takes a pasted link (MuseScore, IMSLP, a YouTube
  tutorial, anything `http(s)`; `https://` is added if left off) and, optionally, what the page shows: ⭐ stars (0 to 5,
  one decimal), 🗳️ ratings and 👀 views (`120`, `15k`, `1.2M`). The site name comes from the host. The header shows
  🔗 From MuseScore (a link to the page, new tab), the licence if Find a score recorded one, and
  `⭐ 4.8 (120 ratings) · 15k views · noted 4 Nov 2026`; the date is when the numbers were saved and stays until they
  change. The library card shows `⭐ 4.8` beside its counts. 🗑️ Remove clears the whole source. Saving writes only the
  source (`Source for 'X': MuseScore ⭐ 4.8` in the commit).
- **🎯 A source per file** (4 Nov 2026, ADR 0028): the same form's **🎯 For** list chooses the whole piece or one of
  its files (📄 a score, 🎹 a music file, 🎧 a recording), so a PDF from IMSLP and a MuseScore file can each name
  where they came from. A file with its own link shows on its own line under the piece's (`📄 Gran Vals: 🔗 From
IMSLP ✏️ Edit`); a file without one goes by the piece's. The commit says which file
  (`Source for 'Gran Vals' (gran-vals.pdf): IMSLP`). Renaming or reordering files never drops a file's source: the
  server keeps what it holds, and only the For form changes it.
- **📁 Folders** (28 Dec 2026, ADR [0061](../adr/0061-folders-and-version-notes.md)): a piece can sit in a folder, up to three
  deep (`Guitar to piano/Tárrega`). The library shows the folders of the open level first, each with how many pieces are in it
  and below it, then the pieces of that level. Inside a folder a line above the pieces leads back, and the address names the
  folder, so back, reload and a link work. A new piece made there goes into that folder; one from Find a score does not. A
  search, a tag or a setlist shows one flat list from every folder, and each card names its folder. With no folders the
  library looks as before. Set it on the piece page, under 🏷 About, folder, tags & setlists: pick one, type a new one, or
  ✖️ No folder. A folder is gone when its last piece leaves it. The piece page's library button goes back to the piece's folder.
- **💬 About a piece**: a description of up to 2000 characters, typed in the same place, opened with 💬 beside the title.
- **🎹 Which one do you want to play?** (29 Dec 2026, ADR [0062](../adr/0062-the-app-plays-every-version-live.md)): a piece with two or
  more versions opens on this question, with a card for each. ▶️ Carry on with … is first once you have played one. **🎼 Versions**, beside
  the view buttons, leads back to it, and so does the browser's Back. Practise today, Continue and links in the log go straight to the
  music. A piece with one version opens as before.
- **🎹 Version cards** (on that page, and in the piece's Play-along section, ADR 0061): each music file has a card with its name, how hard
  it is (🌱 🟢 🟡 🔴), what it is like, its key, 🎹 Open the notes, 🎧 Listen, and its checks: how many and the day of the last, which opens
  them all, and every check that is ⚠️ Still open. ✏️ changes the description and the level. Checks are written in the data repo, not in
  the app.
- **🎧 Listen** works for every version, with no recording. The app plays it on its own piano, from the version's
  [performance file](performance-files.md) or else from the score, and the card says which. One version sounds at a time, and it stops
  for Play-along, for the looper and when the page is left. ❓ How does this work? explains it in a few lines.
- **🎵 Keys in words**: each card, and the line at the top of Play-along, says the key a version is in now and where it came from:
  `C major · moved from G major (5 keys higher on the piano, counting the black ones)`. Below it: finger numbers were chosen
  for the written key, and whether the key changes on the way. **🎹 Learning key (C major / A minor)** and **🎼 Original key** move all
  versions in one press and one save. **🎼 Original key** under 🏷 About, folder, tags & setlists says which key the composer
  wrote it in; without it the app says "the key it is written in". A note that would leave the keyboard moves by an octave.
- **Search** (`/` focuses it): MiniSearch over title, artist, tags, notes, folder and descriptions (the piece's and its versions'), with prefix matching and
  small typos forgiven; title matches rank first.
- **Tag chips**: a piece must have every selected tag.
- **Sort**: Title A–Z, Artist A–Z, Recently added, Recently edited (drawings and loops count),
  Recently opened, Recently practised, Needs practice (never practised first, then the longest ago),
  Most practised and Target tempo. **Reverse** flips it; pieces missing the value (never opened, no
  artist, no target) stay last either way. The choice follows you to your other devices (resume state, ADR 0013). A setlist opens in
  its own order (the only order where ↑/↓ show). While searching, results are best match first and the
  sort is paused. ADR [0012](../adr/0012-library-sort-facts.md) says where each date comes from.
- **Pin** (☆ on a card, or ☆ Pin beside the title on a piece): pinned pieces sit at the top of every
  sort and are tinted. Saved in `piece.json`; commits say `Pin`/`Unpin`, and pinning is not an edit.
- **📅 Practise today** (above Continue, on All pieces with no search or tag): up to five suggestions, each
  saying why, e.g. "📌 ‘The run’ in Gran Vals: best 55%, last tried 6 days ago". Hard bits that are furthest
  below full speed or have not been tried for longest, and pinned pieces not practised for 3+ days. A hard-bit
  line opens the piece in Play-along with that bit's loop already set; "✅ Done for today" hides a line until
  tomorrow. A hard bit's best reads like its play-along chip: `Right 100% · Left 85% · Both 60%` when a hand has a
  best of its own (4 Dec 2026). A hard bit's 🧊 cold first try (play-along chip, ADR
  [0040](../adr/0040-cold-first-try.md)) is not shown here and does not affect the ranking. Per person, and hidden
  entirely when there is nothing to suggest. The rule is in ADR [0025](../adr/0025-practise-today.md).
  A **PDF hard spot** (9 Dec 2026: a score bookmark given a target tempo) is ranked by the same rule, by its best tempo
  over its target: "📌 ‘Bars 17-32’ in Etude: best 60 of 100 bpm, last tried 3 days ago". Its line opens the piece on
  the Score view at that bookmark. Plain bookmarks never appear. ADR [0038](../adr/0038-pdf-hard-spots.md).
  **🔥 Warm-up first** (12 Dec 2026): a piece tagged `warm-up` (or `warmup`, any case, or `暖身`) is always listed first, before the
  ranked suggestions, with a `🔥 Warm-up` marker and a line like `🎼 Scales: last practised 2 days ago`. Warm-ups do not
  count against the five-suggestion limit, are ordered by their own title, and need no pin or hard bit. "✅ Done for
  today" hides one until tomorrow. A warm-up piece's own slow hard bits still rank with the rest. The timed session
  walks the same list, so the warm-ups are its first items. No new data: the tag is the switch. ADR
  [0045](../adr/0045-warm-up-first.md).
  **⏱️ Start a timed session** (9 Dec 2026) walks the list a few minutes per item (**⏲️ Minutes per item**, 1 to 60,
  default 5, remembered per person). It opens the first item the way a click on its line does and counts down. When
  time is up it chimes (three rising clicks from the metronome's click sound) and waits; if Play-along is looping it
  lets the current pass finish and then pauses. The card then offers **➡️ Next item**, **➕ 2 more minutes** (from the
  moment it is pressed) and **⏹️ End session**; nothing opens by itself. The last item, or End, shows a short summary,
  `✅ 3 of 5 items · ⏱️ 14 min`, the minutes being those each countdown ran (the wait after a chime is not counted;
  11 Dec 2026). Next asks first when a recorded take has not been kept as a track, because opening the next item throws
  it away (ADR [0036](../adr/0036-record-myself.md)). The card is the first block of a piece's side dock and a small fixed card on other
  pages, so the score area never changes; a session survives moving between pages (opening another piece keeps it
  counting) but not a reload. Time is checked every 250 ms and at once when a hidden tab becomes visible again, so a
  chime due while the tab was in the background sounds as it comes back. It logs nothing itself: real practice time is logged as ever by the timer and Play-along, and the summary
  minutes are display only. No keyboard shortcut. ADR [0039](../adr/0039-timed-practise-session.md).
  **🔁 2 rounds** (12 Dec 2026), a tick box beside the minutes, off to begin with and remembered per person: each item's
  minutes are halved (rounded half up to a whole minute, at least one, so 5 becomes 3) and the list is walked twice in
  the same order. The card's title says `🔁 Round 1 of 2`, then `🔁 Round 2 of 2`; the item line and the summary count the
  whole walk (`4 of 4 items` for two items). The switch is read when Start is pressed. ADR
  [0046](../adr/0046-interleaved-rounds.md).
  **📝 Next time** (12 Dec 2026): at Time's up the card offers one short line (200 characters, white space folded, empty
  saves nothing). Next, or ending the session once time was up, saves it for that item; the summary lists every finished
  item with a field to write, change or empty its note. The note is shown under its item in Practise today and in the
  piece page's dock, per person (in the resume state, keyed like the done-today stamps), until that item is next finished
  in a session with no new line: then it clears. A line written in the same session is kept, and "done for today" does not
  clear one. In Practise today it shows only while the item is listed; the piece page shows it always. ADR
  [0047](../adr/0047-next-time-notes.md).
- **Continue** row: the four most recently opened pieces, shown on All pieces with no search or tag.
- **Card badges**: when it was last practised and the total time (or "Not practised yet"), plus the
  added/edited/opened time when that is the sort.
- **🎲 Pick for me** opens a random piece from what is shown and the folders below it, weighted by days since it was last
  practised (capped at 60; never practised counts as 60).
- **Setlists**: ordered lists in `setlists.json`. Create, rename and delete from the sidebar; reorder
  and remove on the cards; add a piece from its page (About, folder, tags & setlists). Deleting a piece removes it
  from every setlist. Ticking a setlist on a piece page, and removing a piece from a setlist on its card, send only
  that one change (`POST /api/setlists/:setlist/pieces`, `DELETE /api/setlists/:setlist/pieces/:id`), so a page opened
  earlier never drops what another device ticked since. It shows `⏳ Adding to “Warm-ups”…`, then `✅`, or puts the
  tick back and says `❌` with the reason (11 Dec 2026, ADR [0041](../adr/0041-one-item-at-a-time-saves.md)). Creating,
  renaming, deleting and reordering are each redone on the newest setlists, so they keep what another tab or device
  saved to the others. If the same setlist was changed elsewhere, the newest version is shown and the sidebar lists what was
  not saved, with 🔁 Do it again and 👍 Leave it (24 Dec 2026, ADR [0057](../adr/0057-a-stale-save-is-refused.md)). That list
  survives a reload of the tab, and a change leaves it only when its save was taken. One that the store refuses for good (a piece
  on it was deleted) stays with `❌ Still not saved` and the reason, and the others are still done.

Files: `apps/web/src/library/*` (`sort.ts` is the pure sort/stats/pick module, `today.ts` the pure Practise-today ranking, `TodaySection.tsx` the list), `GET /api/today` and `DataRepo.getTodayFacts`, `rememberOpened` and
`lastOpenedAt` in `apps/web/src/resume/resume.ts`, `DataRepo.createPiece/updatePiece/deletePiece/putSetlists/addToSetlist/removeFromSetlist`, `apps/web/src/setlists/membership.ts`, `edits.ts`, `held-edits.ts` and `use-setlist-edits.ts`.
The timed session: `apps/web/src/practice/timed-session.ts` (the pure machine), `TimedSession.tsx` (provider and cards),
`session-bridge.ts` (what Play-along tells it), `playChime` in `apps/web/src/metronome/click.ts`, `sessionMinutes` in
`packages/shared/src/resume.ts`, `sessionRounds` beside it (`roundOf`, `halfMinutes` and the `rounds` argument of
`startSession` are in the machine). Next-time notes: `apps/web/src/practice/next-time.ts` (the pure rules),
`SessionNotes.tsx` (the fields), `apps/web/src/piece/NextTimeNotes.tsx` (the dock block), `nextTime` in
`packages/shared/src/resume.ts` with `todayKeyIsPiece`, `rememberNextTime` in `apps/web/src/resume/resume.ts`.
`apps/server/src/find/*` (the sites, the polite client, the service), `apps/web/src/library/FindScore.tsx`.
`apps/web/src/piece/SourceLine.tsx`, `packages/shared/src/source.ts` (site names, link and number parsing, `applySourceEdit`).
Tests: `packages/shared/test/source.test.ts`, `apps/web/test/rating-line.test.ts`, `e2e/source.spec.ts`,
`apps/web/test/search.test.ts`, `apps/web/test/library-sort.test.ts`, `apps/web/test/practise-today.test.ts`,
`apps/server/test/data-repo.test.ts`, `e2e/library.spec.ts`, `e2e/hard-spots.spec.ts`, `apps/server/test/find-*.test.ts`,
`apps/web/test/find-view.test.ts`, `e2e/find.spec.ts`, `apps/web/test/timed-session.test.ts`,
`apps/web/test/timed-session-provider.test.tsx`, `apps/web/test/chime.test.ts`, `e2e/timed-session.spec.ts`,
`packages/shared/test/warm-up.test.ts`, `e2e/warm-up.spec.ts`, `apps/web/test/next-time.test.ts`, `e2e/next-time.spec.ts`,
`packages/shared/test/folders.test.ts`, `apps/server/test/piece-versions.test.ts`, `e2e/folders.spec.ts`, `e2e/versions.spec.ts`,
`apps/web/test/choose-version.test.tsx`, `apps/web/test/key-story.test.ts`.
