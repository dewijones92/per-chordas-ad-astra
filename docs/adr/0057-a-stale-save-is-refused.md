---
title: A save that started from an older version is refused, and a hard bit is checked against its bar numbers
status: accepted
date: 2026-12-24
updated: 2026-12-24
---

# 0057 · A stale save is refused, and a hard bit is checked before it is used

## Context

Two rows of the backlog were about work going wrong without a word. A tab left open could save an old copy over newer
work, and a hard bit could loop the wrong bars after a change to the repeat unroller.

Most of what is saved was already safe on 24 Dec 2026, because only the change is sent: drawings on the score and on the
falling notes (ADR 0030), page turns, loops and setlist ticks (ADR 0041), bookmarks and their tempos, page bars, fingering and
hand moves, hard bits, their best speeds and cold tries, and practice log lines. Where you left off is merged, newest wins.
Four things still wiped newer work: a piece's **notes**, **tags** and **target tempo**, which the page saves from the copy it
opened, and the whole **setlists** file on create, rename, delete and reorder.

A hard bit stores its place in play order (`from`, `to`) and the numbers of its first and last bar (`fromBar`, `toBar`). Only
the place was used.

## Decision

### Stale saves

1. **A version is a fingerprint of the content**, not a counter: `versionOf` in `packages/shared/src/versions.ts` hashes the
   value with its keys sorted (64 bits; it finds changes, it is not a security check). Nothing new is written to a data file, so
   files from older versions work, and an older version of the app reads every file a newer one wrote.
2. **The save says what it started from.** `PATCH /api/pieces/:id` takes `basedOn.notes`, `basedOn.tags` and
   `basedOn.targetBpm`, and `PUT /api/setlists` takes `basedOn`. Each is a list: the version last known to be stored, then those
   this tab has sent without an answer yet.
3. **The store decides, inside the lock it already takes**, after it has read the file again. A save is taken when the
   stored version is in the list, or when the store already holds exactly what is being saved. Anything else throws
   `ChangedElsewhereError`, writes nothing of that request, and is answered with `409` and the stored value. The check is in
   `CoreRepo`, so the server, the browser store and Google Drive share it. There are no nested locks.
4. **A save without `basedOn` is taken as before**, last write wins, with a `dewidebug` line. Tabs opened before this version send none,
   and refusing them would lose their edit, because they have no way to show the choice. If one overwrites newer work, a
   newer tab notices at its next save.
5. **A tab never warns about itself.** Its own unanswered saves are in its list, so quick saves, a retry of a save that had
   landed, and undo followed by redo pass. When an older save of a tab arrives after its newer one, the refusal
   names a version that tab sent, and it is dropped quietly.
6. **For notes, tags and tempo the person chooses.** What was typed stays in the box, nothing more of that field is sent, and
   a panel under the box shows the other version with ✅ Keep mine, 📥 Use the other one and, for notes, ➕ Keep both (the
   other version first, then yours). The unsaved text is kept in the tab's session storage, so it survives leaving the piece
   and a reload, and closing the tab asks first. A refusal can arrive after the piece was left and opened again: what was typed
   then goes into the new box. If something newer was typed there meanwhile, the box keeps the newer text and the panel shows the
   earlier one with 🔄 Put this in the box, which swaps the two. Keep both then keeps all of them.
7. **Setlist changes are redone by themselves when that is safe.** A create, rename, delete or move is a small change, not a
   document. It is applied to the newest setlists when the setlist it touches is as this tab showed it. If that
   setlist was changed elsewhere, the newest version is shown and the change is listed in the sidebar with 🔁 Do it again and 👍 Leave it.
   Changes of one page are sent one after another. The held list is kept in session storage like the text, closing the tab asks first,
   and a change stays on the list until the store has answered that its save was taken. When the store refuses what a change says (a
   piece on it was deleted), that change stays on the list with the reason beside it and the next one is still tried. A lost
   connection or an expired sign-in stops the run. A change shows at once, and when the last one is answered the page shows the
   setlists the store last confirmed, so a change that failed is never taken for a stored one.
8. **The warning takes the place of the sync pill** as `⚠️ Changed elsewhere`. A second pill could wrap the top bar and resize the
   score. The pill is also the copy that stays in sight in distraction-free mode (ADR 0055), and a click leads to the
   choices, which are in the right-hand column or the library's sidebar, never above the score. Each piece of unsaved work is kept with the
   store that refused it: the browser's own or Google Drive (work kept without that counts as Drive's). While the app has fallen
   back to the browser store because Drive is signed out, work that Drive refused has to wait: the buttons that save a choice are
   off and say why, so that it does not land in the browser's own copy by mistake, and the pill offers to reconnect. Work that the
   browser store refused can be settled there and then. While Drive is connecting (pieces may be on their way there) or its pass
   has expired while it is in use, all of them wait.
9. **In the browser store, tabs take turns** through the Web Locks API, so no other tab can write between the check and the write. A
   browser without it saves as before.

10. **Only the person drops unsaved text.** A piece that cannot be opened proves nothing: in the browser-only app a piece on Google Drive
    is "not found" until Drive is connected again. The text is kept, and the page that says the piece could not be opened shows
    it, to copy, with 🗑️ Throw this away. That also settles a piece that was deleted elsewhere. Deleting the piece here, after
    the usual question, drops its text too. When the text was typed in the browser store and Drive is open now, the page also offers 🚪
    Switch to browser storage, because the piece may exist only there.

### Hard bits

11. **On use, the numbers of the bars at `from` and `to` are compared with `fromBar` and `toBar`.** When they match, nothing changes. When
    they do not, the bars it names are looked for and a `dewidebug` line is written.
12. **A place is certain** when it starts and ends at bars with those numbers, has the beats the bit uses, and every
    such place of the saved length plays the same written bars; the one nearest the saved place is used. If no place has the saved
    length, a single place of another length will do. Two different written bars with one number (a pickup and bar 1, or numbers
    that start again after a section break) are not certain.
13. **Without a certain place the bit is not looped.** It is shown as `⚠️` with the bars it names and can be forgotten. Opened from
    Practise today or a timed session, it switches the loop off and says so in a box that floats over the page.
14. **Reading never rewrites the file.** The place found is used in memory only.

## Consequences

- **Google Drive keeps a gap of under a second.** Drive's API has no "write only if unchanged", so the file is read again and then written. Two
  saves from two devices, or two tabs, inside that moment can still both pass.
- The same single drawing changed in two tabs is still last write wins, as ADR 0030 accepted. So are single small values: the title, the
  artist, the pin, the key change, the source and its rating, and the metronome settings.
- A closed tab cannot show a refusal. A save sent while the tab closes, within a second of typing, can be refused with
  nobody there to see it. The newer version is the one kept.
- Leaving a piece and coming back before its last save has landed can show the older text; typing over that is refused and shown like
  any other stale edit.
- Only refused saves are kept like this. A save that fails for another reason (no connection, a piece deleted elsewhere) is tried again
  while the field is open, and its text is lost if the piece is left before one works. The same goes for a choice just made with
  Keep mine. A setlist change that fails that way the first time is put back on screen as stored, and the pill says it was not saved.
- Session storage belongs to one tab. When the browser refuses to write it (full or switched off), the text is kept only until the
  tab is reloaded or leaves for the Google sign-in page; the browser's own question comes first.
- A tab that is reloaded in the moment between sending a held setlist change and its answer still lists it, although it may have been
  saved. Doing it again changes nothing for a create, rename or delete; a move would move the piece once more.
- Work that Google Drive refused can only be settled after Drive is connected again. The text waits meanwhile. After 🚪 Switch to browser
  storage there is no Drive to wait for, and a choice is saved in the browser's own copy.
- When a setlist change fails or stays on the list, another change to the same setlist made before that answer can be held as well,
  although only this tab changed it. It is not lost, and 🔁 Do it again does it.
- If the app is rolled back, a tab still open on this version sends `basedOn` to a server that does not know it. The server answers `400`, the
  field says it is not saved, and a reload mends it.
- A hard bit is only found to have moved when a number differs. If other bars with the same numbers now sit at the saved place,
  nothing can tell. The loop remembered per file (not a hard bit) stores a place without numbers and is not checked.

## Alternatives considered

- **A counter or a timestamp in the file:** needs a new field in data files, and an older version of the app would drop it.
- **`updatedAt` of the piece as the version:** a pin, an upload or a bookmark in one tab would refuse the notes of another.
- **Messages between tabs only:** they do not reach another device, and a message can be missed. The store has to decide.
- **Merging the text by itself:** a wrong merge of notes is a quiet loss. Keep both is one click.
