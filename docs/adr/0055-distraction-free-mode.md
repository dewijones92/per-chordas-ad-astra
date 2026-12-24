---
title: Distraction-free mode, one body class that floats the existing controls over the music
status: accepted
date: 2026-12-24
updated: 2026-12-24
---

# 0055 · Distraction-free mode

## Context

Dewi asked on 7 Oct 2026 for a mode that hides the app's chrome and shows the score full screen, to discuss. Agreed with
Dewi on 24 Dec 2026: the metronome and play controls hide, come back when the mouse moves, and hide again when it
rests. The choices below are Claude's, made under that agreement.

🔼 Fewer controls (ADR 0020, `C`) already hides the top menu and the title bar and puts the play bar in the right-hand
column, but that column and the drawing toolbar still take room. Showing and hiding them in the page's flow is not
possible: Page layout fits pages to the score area's height, so anything that appears above the score resizes every page
and moves the reader's place.

## Decision

1. **The controls are the ones that exist, moved by the stylesheet.** The mode forces Fewer controls without saving it, and
   the body class `distraction-free` lifts the right-hand column, the drawing toolbar and the bookmark bar out of the flow,
   so they float over the music. A second class, `distraction-free-awake`, shows them. Only visibility and opacity change
   between the two, so nothing in the page can move. No control has a second version. React does not render when they come
   and go. `C` and the Fewer controls button do nothing in the mode, because they would change a setting out of sight.
2. **What counts as controls** is one class, `distraction-free-part`: the column, the toolbars, the bookmark bar, and the small
   buttons on a page or on the stave (🔄 Turn, the bars box, the stave's zoom). The stave, the bar strip, the falling notes
   and the keyboard are the music and always stay.
3. **They hide 2.5 seconds after the mouse rests** and return when it has moved 4 pixels, so a mouse that shakes on the desk
   while someone plays does nothing. They stay while the mouse is over them, the keyboard is in them, or a menu, a dialog or
   a list is open. Tab brings them back, so they can be reached without a mouse. A button that was only clicked
   loses focus when they hide, so focus is never on something invisible. A click on the music does not bring them up, or they would appear
   under the pointer in the middle of the click. A touch does.
4. **A stroke puts them away at once**, and between strokes the moving pointer does not bring them back. They return when the pointer leaves
   the page or comes within 40 pixels of the window's edge, which is also how to reach for another tool.
5. **Trouble is never hidden.** A small strip in the top right corner stays in sight and holds the save status when a save or
   a sync failed, the connection or the sign-in is lost, a running recording or take, a metronome that could not start, and a
   timed session whose time is up. Each part reports its own line (`DistractionFreeNotice`). The "Drawings not saved yet"
   strip stays too, as a small box at the window's top edge. The toolbar moves down for it, so neither covers the other.
6. **`\` turns it on and off, and Esc leaves it.** Both are in the one shortcut table (ADR 0020). Every letter is taken, and
   `\` has no job elsewhere. The key handler runs last on the window, so a picked note, a selected mark, a text, a menu or a
   dialog that uses Esc has already claimed it.
7. **The browser's full screen follows the mode, and the mode follows it.** The mode asks for it and works in the window if the
   browser refuses. When the browser leaves full screen by its own key, the mode ends. A full screen granted after the mode
   was left is closed. In Chrome and Edge the Keyboard Lock API gives Esc to the page first (holding Esc still leaves).
   Other browsers keep Esc for themselves, so there it always leaves.
8. **It does not survive a reload**, and leaving the piece ends it. A browser gives full screen only after a click or a key, so a
   remembered mode would come back half on. Moving to the next item of a timed session keeps it. No setting is stored.
9. **A page turn or a jump to a bookmark counts as done when the score is resized.** The place is normally noted 300 ms after
   the scroll ends, so a turn followed at once by a resize went back to the page before. The place a turn or a jump is going to
   is now kept until that note is made, and a resize before it uses that place. A turn that goes nowhere, such as `←` on
   page 1, keeps no place, or a much later resize would save an old place as the newest. The place is not measured at the resize
   itself: by then the Two layout has put the old pages on new rows. A place read while the pages are being laid out again is
   ignored.

## Consequences

- Chrome closes full screen when a page opens its own question box or a file picker, so naming a bookmark or adding a file ends the
  mode. The place in the score is kept.
- While they show, the controls cover the right side of the falling notes. To click a note under them, let the mouse rest on it
  until they hide.
- A new control that belongs to the chrome needs the class `distraction-free-part`, and a new kind of trouble needs a notice.
- The notice strip polls the sync status like the two pills do, while the mode is on.
