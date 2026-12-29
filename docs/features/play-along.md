---
title: Play-along (MuseScore, MusicXML and MIDI, falling notes, transpose, loop)
status: shipped
updated: 2026-12-29
---

# Play-along

Dewi, 24 Oct 2026: open MuseScore files in the app, transpose them, and watch the notes fall onto a
keyboard from above, like the bird's-eye piano videos.

- **Files**: `.mscz`/`.mscx` from MuseScore 1 (and the 0.9 versions before it), 2, 3, 4 and 5, MusicXML `.mxl`/`.musicxml`, and Standard MIDI files
  `.mid`/`.midi` (see **MIDI files** below). Start a new piece
  straight from one (**+ New piece**, then the MuseScore / MusicXML / MIDI field: the title and composer fill in
  from the file if still empty, and the piece opens in Play-along), or add one to an existing piece from its
  **🎹 Play-along** section. Stored untouched under `pieces/<slug>/music/`. The title and composer come from
  the file's metadata, or from MuseScore's title frame (first line only, so "Arranged by…" is left out).
- **MuseScore 1 files** (9 Nov 2026, after a popular musescore.com download of Beethoven's "Tempest" sonata, saved
  by MuseScore 1.3 in 2013, failed with "This MuseScore file has no score in it"): `music/mscx-114.ts` rewrites an
  old file into the layout the MuseScore reader already reads, so there is still one reader. Bar lengths come from
  the file's time signature list (so a pickup bar is as short as written), key signatures from their old number
  code (and C major when the first bar has none), clefs from each staff's clef list, the tempo from the tempo list,
  first and second endings from the score-wide list, title and composer from the title frame's HTML, fingering
  from the note's text, and two-note tremolos play as two halves. A note's own `<tick>` places it, so a second
  voice that starts partway through a bar lands where written. The oldest files (MuseScore 0.9) write pitches as
  attributes and lengths in ticks; those are read too. Drums are left out, as everywhere.
- **Multi-measure rests** (9 Nov 2026): a score saved with multi-measure rests showing (MuseScore 3–5) also holds a
  combined "rest for N bars" bar; it is skipped, so the bars after it play on time.
- **MIDI files** (4 Nov 2026, so Chopin's Nocturne Op. 9 No. 1 can be learned from the free Mutopia
  edition, which exists only as LilyPond, MIDI and PDF): our own small Standard MIDI File reader
  (`music/midi.ts`, ADR 0014), format 0 and 1; SMPTE timing and format 2 are refused with a message saying so.
  Each track becomes a staff (a format 0 file is split by channel; the percussion channel is left out). When
  exactly two staves have notes, they become one piano part with two staves, the one with the higher average
  pitch first and on the right, so the hand split and 🔎 File check work as for a grand staff; the part is
  called "Piano" unless both tracks share a name. Bars come from the time signatures (4/4 until one is given),
  tempo and key from their meta events, the title from a track that has no notes (a placeholder such as
  "Track 0" is ignored, and then the file name is used). The General MIDI program names the instrument for the
  file check: 0–7 piano, 24–31 guitar, anything else is "other". Each note keeps its own velocity. A MIDI file has
  no engraving, so there is no 🎼 Notation strip, no stave to draw on and 💾 MusicXML is disabled; 💾 MIDI still exports, and ✏️ Draw still draws on the falling notes.
- **Views** (top of the piece page, only when the piece has a music file): **📄 Score** (the PDF),
  **📄🎹 Both** (PDF on the left, falling notes on the right) and **🎹 Notes** (falling notes only). A piece
  with music but no PDF opens in Notes. The view is remembered per piece, on every device.
- **Notation** (🎼, on by default): the score drawn from the file itself, one line scrolling above the
  falling notes, with the notes being played coloured and the current bar kept in view. Click a bar to
  jump there. Transposing redraws it in the new key, the same key the key line shows (ADR 0015). MuseScore
  files are converted to MusicXML for this; MusicXML files are drawn as they are.
- **Notation zoom** (🔍 −/+ in the strip's corner, or `Ctrl`+scroll / pinch over it): 40–250%, about 11 bars
  across at 100% and about 4 at 250%; the strip grows taller to fit. Remembered per music file on every device.
- **✏️ Draw** on the notation: pauses, gives the strip most of the pane (the settings rows hide until ✅ Done, so
  the strip stays big in the narrow side-by-side view), shows the same drawing toolbar and
  keys as on PDFs (pen, highlighter, eraser, text, shapes, stamps, undo/redo) and raises the zoom to at least
  150%. Scroll sideways to any bar and draw; **✅ Done** shrinks it back, and the marks scroll with the music
  while you play. Marks are pinned to bars, so they stay on the right notes when you transpose or zoom.
  Saved per music file in the data repo (ADR 0016).
- **✏️ Draw on the falling notes** (4 Nov 2026, ADR 0027): the same ✏️ Draw mode, toolbar and keys also draw on the
  falling notes, so a mark can be put where the music will be: a circle round a chord, a word over a bar, an arrow
  to a jump. Press where you want to draw (the stave or the falling notes) and the keys and ↩️ Undo follow that
  surface. Marks fall with the music, so to reach the bar you want scroll the notes with the mouse wheel (and
  `Ctrl`+wheel to zoom them) or click the bar strip; a drag draws instead of scrubbing. Each mark is pinned to a written pitch and a bar: it
  stays on its notes through a transposition, a different 🔭 look-ahead, a speed change and a different keyboard
  size, and shows on every pass of a repeated bar. Pen width, text and stamps keep their size on screen. The marks
  show outside Draw mode too, and do not take clicks: a click on a note still picks it for fingering. Marks are
  drawn only, never played. Saved per music file, apart from the stave's, in the data repo; the notes area gets
  half the pane in Draw mode when the stave is showing. MIDI files can be drawn on too.
- **Falling notes**: notes fall onto a keyboard fitted to the piece in whole octaves (at least three), or
  all 88 keys. Sounding keys light up in their part's colour: right hand violet, left hand teal, other
  parts coral, blue, amber. Bar lines carry their numbers. Drag or scroll the notes to move through the
  piece.
- **🔎 File check**: a line under 🙋 I play on says whether the file was written for piano (✅), guitar (🎸) or is not
  clearly piano (⚠️), from the three clues a file carries: the instrument it names, its layout (one part on two joined
  staves, single staves, guitar tab) and its fingering marks by kind; ❓ explains. Piano fingering in the file shows
  as red numbers on the stave and on the falling notes ([ADR 0021](../adr/0021-fingering.md)).
- **✋ Your fingering**: click a falling note, or a note on the stave, and press 1–5 (Backspace clears, Enter or Esc lets go; hints nudge Enter so fullscreen users on Firefox never exit fullscreen by mistake).
  It shows as a red number on the falling note and on the stave, replaces the file's own mark on both, follows a
  transposition and the Split-for-piano grand staff, and is saved to GitHub for everyone who opens the piece (if a save
  fails the number goes back to the last saved one). Draw mode lets go of the picked note and does not read 1–5 or
  Delete as fingering. A picked
  note is outlined on the falling notes and drawn red on the stave. Clicking a note on the stave also moves to its bar;
  clicking the bar anywhere else moves to the bar and lets go of the note; in Draw mode the stave belongs to drawing.
  Clicking just beside a hollow note head still picks it. A grace note cannot be picked on the stave
  ([ADR 0021](../adr/0021-fingering.md)).
- **🤖 Suggested fingering** (on by default): grey finger numbers worked out by the app where neither the file nor you
  has given one; red always wins. Untick to hide them; remembered per file ([ADR 0021](../adr/0021-fingering.md)).
  A ❓ beside it says how to put your own number over a grey one (click a falling note, press 1–5).
- **🔭 Look ahead** (Dewi, 4 Nov 2026: "zoom out and see quite a lot"): how many seconds the falling notes show, from
  1 to 20 (3 to start), by − / + on the play bar or Ctrl + scroll over the falling notes, which leaves the PDF's zoom
  alone. Note names stay 12 px however far you zoom out: on a note too thin to hold one, the name sits just above it,
  and where two would overlap in one key the later one is left out rather than drawn on top. Finger numbers are
  placed before names, so a name gives way to a finger and turning names on never hides one; the finger of the
  picked note is always shown (Dewi, 7 Nov 2026: "I can't change finger numbers when the note names are on").
- **More room**: drag the bar under the stave (or focus it and use ↑ ↓) to give the stave or the falling notes more
  height; double-click it to go back to automatic, and a click that does not drag changes nothing. With the 🎸 Fretboard on and Fewer controls, a stave dragged tall is drawn shorter so that the
  neck stays in the window; the saved height comes back when the fretboard is off. The settings sit in fixed rows under the play bar (10 Nov 2026, Dewi: "screen a bit all over the place",
  with the speed-up "a mile away from the speed"): 🔁 the loop with its count-in, click and drums; 📌 hard bits; 🎵 the
  key, what it plays on, the file check and export; 👀 what is shown (notation, names, fingering, hands or fretboard, chords,
  tails, all 88 keys); then the hands and parts. Speed up each loop sits on the play bar right after the speed.
  Before, one wrapping row put each control wherever the window's width left it. **🔼 Fewer controls** folds away the settings rows and (9 Nov 2026,
  Dewi: "the vertical space on the left should just be taken up by the bird's eye view") moves the play bar (play,
  rewind, bar and time, Wait for me, look ahead, speed, speed up each loop, 🔽 More controls) and the Wait for me strip to the top of the
  right-hand column, above the metronome, in the Notes and Both views alike. The left keeps only the stave (if
  ticked), the bar strip and the falling notes. It is the same bar, drawn into a slot in the column through a React
  portal, so its buttons, shortcuts and readout are unchanged; 🔽 More controls brings it back above the notes.
  Fewer controls also hides the app's top menu and the piece's title bar (9 Nov 2026, Dewi: "can we also hide this
  bit"), so the falling notes start at the top of the window; the right-hand column then starts with ⬅️ Library, the
  Score / Both / Notes switch and the save status, so nothing is more than one click away. The piece page sets
  `notes-focus` on the page body while Play-along reports its bar is docked (`onCompactChange`), and the stylesheet
  hides `.topbar` and `.piece-head`; the Score view has no Play-along, so the bars come back there. The app reopens
  where you left off, so a piece left in Fewer controls reopens that way. Look ahead, the stave height and folded controls are remembered
  per file, per person.
- **🧘 Distraction-free** (`\`, 24 Dec 2026, [ADR 0055](../adr/0055-distraction-free-mode.md)): only the stave, the bar strip, the
  falling notes and the keyboard, full screen, in Both and Notes alike. It uses the Fewer controls layout without saving it,
  so the play bar is in the right-hand column, which floats over the notes when the mouse moves and hides when it rests.
  The 🎸 Fretboard stays in sight if it is on. Every key still works while it is hidden. `⏺️ 3 notes` stays in the top right corner while a take is being recorded.
  To draw on the stave or the notes, start ✏️ Draw before turning it on.
- **Together lines** (Dewi, 7 Nov 2026: "when the hands are far apart I can't see if they align in time"): where
  notes in different hands (or parts) start at the same moment, a dark dotted line joins them across the gap, at the
  moment they start. No line means one hand comes first. A hidden hand draws none, a chord in one hand needs none,
  and hands already touching are left alone.
- **Note names**: a toggle prints each note's letter on it, spelled for the key it now sounds in (flats in
  flat keys, sharps in sharp keys), following any transposition. Remembered per file.
- **Parts**: each staff can be hidden (👁, still heard) or muted (🔊, still shown) on its own, to practise one
  hand while the other plays.
- **🖐️ Hands: ✨ Auto / 🎼 As written / 🖐️ Split for piano** (ADR 0018): As written uses the file's own staves (a
  piano score's treble is the right hand, bass the left). Split for piano works out which hand plays each note, so a
  guitar score played on piano never asks one hand to sit inside the other (Gran Vals bar 17); the lanes become 🫱
  Right hand and 🫲 Left hand, each with its own hide and mute, and switching does not stop the music. ✨ Auto (the
  default) picks Split for piano when you play the piece on piano and the file has no piano staves, and says what it
  chose and why beside the buttons. Every button has hover text and ❓ opens a plain explanation; the same goes for
  🙋 I play on (✨ Auto / 🎹 Piano / 🎸 Guitar). Remembered per file.
- **👐 I play: 🎧 Nothing / 👐 Both / 🖐️ Right / 🤚 Left** (Dewi, 4 Nov 2026), in the Hands row when the lanes include a
  hand. Choose the hand you play: it goes quiet but stays on screen to follow, and the app plays the other hand for
  you; Both silences both, Nothing lets the app play everything. It is a shortcut for each hand's 👁 and 🔊 and reads
  ⚙️ Custom when you change those yourself; remembered per file with them, separately for By part and By hand
  ([ADR 0018](../adr/0018-piano-hands-for-guitar-scores.md)). Hover text on each button and ❓ explain.
- **🔁 Other hand** (12 Dec 2026, [ADR 0050](../adr/0050-other-hand.md)): pick a note by clicking it on the falling notes
  or on the stave, as for fingering, and a bar of buttons appears under the ✋ hint, naming the hand it is in now.
  **🔁 Other hand** moves that note to the other hand; **🔁 Chord to other hand** (only where other notes start with it
  in the same hand) moves all of them. **↩️ Auto hand** (on a note you moved) and **↩️ Auto chord** (on a chord where
  you moved some) give them back to the app. In Split for piano the moved note is pinned inside the split, so its
  neighbours are split again around it, and the grand staff, colours, 🔊 and 👁, 👐 I play, Wait for me, the finger
  guess and chord names all follow; in As written it moves to the lane of the other hand where the file has hand staves
  (a piano score's RH and LH), and on guitar parts changes only the side the finger guess and chord names read. A
  ✂️ thinned octave note is not played, cannot be picked and is never part of a chord. It is saved to GitHub in
  `hands.json` for everyone who opens the piece, one request and one commit for a chord (`Left hand for the chord with
B4 in bar 5 of 'Nocturne' (a.mscz)`); the move shows at once, then `⏳ Saving the hand…` and `✅ Hand saved` or
  `❌ Could not save the hand: <why>`, and a failed save puts the hands back to the last saved ones. The buttons wait,
  with a hover text, until the saved hands have loaded. There is no keyboard shortcut for it.
- **🎸 Chord names** (off to start with, remembered per file): each new harmony of the left hand is named (G, Am, D7,
  C/E, Bdim, Gsus4) on a sticker at the left edge of the falling notes where it starts, one chord a bar (a waltz bass
  and two chords read as one), spelled for the key it now sounds in. Bars that are not a chord show nothing
  ([ADR 0023](../adr/0023-chord-names.md)).
- **🖐️ Show hands** (on to start with, remembered per file, piano only): two see-through hands drawn over the
  keyboard at the bottom of the falling notes, right hand violet and left hand teal, with the finger numbers on the
  fingertips. They glide to each new position (a shift, a jump, the thumb passing under) shortly before the notes
  arrive, a pressing finger dips and lights up, a stretched chord spreads the fingers, and a hand with nothing to
  play fades until its next note. The fingers are exactly the numbers on the falling notes (yours in red, the
  file's, then the 🤖 suggestion, which is still used for the hands when its grey numbers are switched off). The
  notes land on the fingertips and nothing is drawn above the keys ([ADR 0029](../adr/0029-hands-over-the-keyboard.md)).
- **🎸 Fretboard** (24 Dec 2026, on to start with, remembered per file, only when 🙋 I play on is 🎸 Guitar): a guitar neck
  under the keyboard with a dot on each sounding note, in its part's colour and with its name, at the pitch you hear. A
  red ring is a string and fret written in the file; a grey dashed ring is the app's own choice, one note per string and
  within reach of one hand. A line above the neck counts both. When you transpose up by 1 to 9 the capo is drawn at the
  fret the capo hint names and the shapes stay as written. A note this guitar cannot play is named beside the neck while
  it sounds (`⬇️ C2 is too low`, `⬆️ C7 is too high`, `🚫 G4 is out of reach`), and so is one cut short because its string is needed.
  Hidden parts are left off and muted ones stay, as on the keyboard. The tuning is the one the file names, otherwise standard.
  With every settings row open the neck is usually below the window: 🔼 Fewer controls or 🧘 Distraction-free makes room for
  it, and the hover text and ❓ say so. It is hidden in Draw mode ([ADR 0056](../adr/0056-guitar-fretboard.md)).
- **✂️ Thin octaves** (by hand only, on to start with): where the tune is written in octaves, as guitar music
  often is, the lower copy is left out (not drawn, not played, not on the grand staff), so in Gran Vals bars 18–21
  the right hand plays the tune and the left hand bass then chords instead of the right hand stretching an octave
  over the chords. Untick it to see and play every written note. Remembered per file (ADR 0018).
- **🔔 Ringing tails**: each note is drawn as a short strike (0.2 s) with a thin, paler tail for as long as it
  rings, and its key lights only for the strike, so a guitar's let-ring notes no longer look like keys to hold
  down (catch them with the pedal). With tails on, the hand split counts a key as released after its strike,
  which frees the hands further. Remembered per file.
- **🎹 Wait for me** (button in the top bar, remembered per file; ADR 0024): the falling notes stop exactly at each
  note or chord of yours until you play it, then carry on from there. Play on a **MIDI keyboard** (every connected
  one is heard, plugging one in later works, the bar names them; it says so plainly if the browser has no MIDI or
  permission was refused), by **clicking the keys** at the bottom of the falling notes, or on the **computer
  keyboard**: A W S E D F T G Y H U J are C to B from middle C, Z and X move an octave (K stays play and pause, M the
  metronome). The letter keys go where you last clicked: in ✏️ Draw mode, or after a click on the PDF in the Both
  view, they pick drawing tools instead, and the bar says so; a click on the play-along or Play gives them back to
  the piano (4 Nov 2026). The keys to press are outlined in coral,
  the keys you press are yellow with a dot, and they sound with the piano. A chord needs all its keys, in any
  order, pressed together or still held. A wrong key is counted and the music still waits. Your notes are the
  lanes you can see, or only the muted ones if you have muted a hand to play it yourself; a hidden hand is left to
  the app, and ✂️ thinned-out octave notes are not asked for. Count-in, 🔁 loops (each pass waits again, after its count-in: until 11 Nov 2026 a loop's count-in could be
  cut short by the wait and keys pressed during it were judged, unlike the first count-in), speed and
  transpose all work (the keys asked for are the ones that sound after transposing). The bar shows a running
  `✅ first time · ❌ wrong · ⏳ waited` line; at the end, or when you pause, a card gives the result and 🔄 Start again.
  8 Dec 2026: pausing, seeking or changing the loop in the last 0.15 s of a loop pass used to stop it waiting for
  the rest of the session (until a later wrap played, never when the loop was off), so the music ran through every
  note. With 🔊 Click or 🥁 Drums on and no count-in, a note on the loop's first beat no longer makes the first click
  of the next pass sound twice (once at the wrap, again when the held music resumes).
- **Stepping while paused**: `,` / `.`, a bar click or a scrub while paused moves the 📍 Bar readout, the bar
  strip and the notation with the notes (they used to wait until Play).
- **Sound**: a sampled grand piano (Salamander, CC BY 3.0, credited in the section), 30 notes in minor
  thirds at three loudnesses, about 3 MB. Dynamics in the file set the loudness. Only the middle loudness loads
  before the first note (on the first Play, or the first key pressed); the other two load while nothing is
  playing: at once for a key pressed while stopped, otherwise when playback next pauses or the piece ends, and
  never while the music or a held note is active, because decoding them stalled a slow machine's page past the
  150 ms schedule-ahead and an overdue click was pulled to "now" (29 to 52 ms late on CI, 11 Dec 2026). Once
  started they run to completion. Until then the first play uses the nearest loudness that is in, and the small
  print says `🎹 Piano ready · the fuller sound loads when you pause`; it shows `⏳ Piano 30/90` only while the
  rest really are loading.
- **🎭 How it plays** (29 Dec 2026, [ADR 0062](../adr/0062-the-app-plays-every-version-live.md)), in the row with the hard bits:
  **🧑‍🎹 Like a person** (to begin with) or **🤖 Plain**, remembered with the other settings, with a few words that say what is
  playing now and the whole story under ❓. Like a person takes each note's loudness, ringing and small time differences from the version's
  [performance file](performance-files.md). Without one, a piano part on two staves gets a touch worked out by the app, the same every
  time: the tune above the rest, a swell over four bars, hands and chords a hair apart, and the pedal. What the file says itself wins: loudness on
  single notes, dynamics, pedal. The tempo, the falling notes and all judging are the same in both. 💾 Exports use the written notes.
- **When the sound stuttered** (29 Dec 2026), a line by the piano's small print says how often since you pressed Play, in browsers that
  count it. A phone or tablet uses a bigger sound buffer than a laptop to prevent it, so a pressed key sounds slightly later there.
  **🐞 Record a sound problem** sends the agent what is needed to find out why ([Recording a sound problem](problem-reports.md)). It is
  next to that line on a laptop, and in 🧰 Tools on a phone or tablet.
- **The key in words** at the top: which key it is in, and where it was moved from. On a phone the remark about finger
  numbers is only on the version's card, so the notes keep the room.
- **Local time signatures** (one staff showing, say, 18/16 stretched over another's 3/4, as in Goldberg
  variation 26) play at the real bar length, with the stretched staff's notes scaled.
- **Play order**: repeats, first and second endings, D.C., D.S., al Fine, al Coda and section breaks are
  played as MuseScore plays them (checked against MuseScore's own repeat tests, ADR 0014).
- **Transpose**: − / + by semitone (±24). Shows the written key and the key it now sounds in, minor where
  the file says so, and for transposing up, the capo fret that keeps the written shapes on guitar (only when **🙋 I play
  on** is 🎸 Guitar; 🎹 Piano hides it). Its ✨ Auto picks Guitar when a part's name says guitar and Piano
  otherwise, and your choice is remembered per file with the other play-along settings. The key is saved
  in `piece.json`, so it opens in your key everywhere; the commit says `Transpose <file> to +2`.
- **Export**: 💾 MusicXML and 💾 MIDI download the piece in the key it is transposed to, named like
  `Gran Vals (+2).musicxml`. MusicXML is respelled for the new key (every key signature, key changes included, moves
  by the same interval, folded into seven sharps or flats, and each note is spelled in the key in force; the same
  rule as the key line and the notation; printed accidentals are left for the notation program to redo), so
  it opens in MuseScore or any notation program; MuseScore files go through our own converter first. MIDI
  is a type-1 file with a track per staff, repeats played out, written at the piece's first tempo with the
  timings from the performance (so a tempo change later on is kept in the timing but not as a tempo event),
  and with the key (transposed) and a time signature for every bar length, so the app's own reader gets the
  same notes, bars, tempo and key back. Nothing is uploaded; it is built in the browser.
- **Loop**: drag across bars on the **bar strip** above the notes, drag up or down the **bar edge** (the narrow
  column of bar numbers down the left of the falling notes, Dewi 7 Nov 2026: "select to loop any range I select"),
  right-click either the bar strip (whole bars) or the bar edge (beat-snapped) for a shared context menu (**⏮️ Loop from here**, **⏭️ Loop to here**, **📌 Save as hard bit** even in 🔼 Fewer controls mode, and **❌ Clear loop**),
  or use **⏮️ From here** / **⏭️ To here** (or `I` / `N`) — the shared loop controls (**🔁 Loop**, bar label, **⏮️ From here**, **⏭️ To here**, and **✕** clear) also dock onto the compact play bar in **🔼 Fewer controls** mode so you never have to expand all controls to set loop markers. The bar strip snaps to whole bars; the bar edge and From here / To here snap to the
  **beat** (9 Nov 2026, Dewi: "bars are too restrictive"; he chose beats over anywhere so the count-in still lines up):
  the edge drag runs from the beat you press on to the beat you let go on, From here starts at the beat under the
  playhead, and To here ends at the beat line nearest the playhead (at least one beat), so pressing it just after a
  passage ends, or with the playhead paused on a bar line, ends the loop on that line. A loop that starts on a first
  beat and ends on a last beat is still whole bars and reads "📍 Bars 12–14"; otherwise "📍 Bar 12 beat 3 – bar 14
  beat 2". Saved as bar indices with optional `fromBeat` (0-based) and `toBeat` (beats of the last bar included),
  so old loops and hard bits are unchanged (`music/loop-range.ts` turns either into seconds). The yellow band follows
  the drag, and letting go turns the loop on. Click a bar on either to jump to it, Shift+click on the strip to
  stretch the loop (to whole bars). The keyboard starts to
  the right of the bar edge, so the lowest notes can still be clicked for fingering; dragging the notes themselves
  still scrolls. **Speed up each loop** plays each pass faster than the one before by a chosen step (0.001–20, 5 to start with),
  until a chosen speed (100% to start with), both typed in beside the switch, with a live next-pass speed hint (`→ 10.1%`) right next to them. Once the speed has reached the target the hint gives
  way to `✅ At your target: 100%` in the same place (8 Dec 2026, `playalong-ramp-done`; it names the target, and like
  the hint it is replaced by the clean-pass verdict and hidden while shuffling). The transport logs
  `dewidebug ramp reached target` at the wrap where a pass first reaches it.
  A toggle beside the step picks how the step is added (Dewi, 4 Dec 2026: "60% → 61% → 62% rather than 60% → 63% → 66.15%"):
  **✖️ % of current** (the default, and what everyone had before) plays each pass that percent faster than the last, exactly (the speed box rounds it to a tenth), so 60% with a step of 5 goes 63% then 66.15%;
  **➕ points** adds the same number of percentage points every pass, so 60% with a step of 1 goes 61% then 62%.
  The step can be any typed number from 0.001: 0.25 counts as 0.25 (20 Dec 2026: Dewi asked for a step under 0.5 and three
  things each forced half a percent — the preferences' minimum, the shared % box's step and a rounding call where the box
  applies — so the box now takes any step, shows it as typed, and the hint shows the exact next speed: 46.5% with a 0.25
  ➕ points step reads `→ 46.75%`). Both stop at the target and never slow a pass down; the hint, the hover text and the speed the loop plays all follow the choice,
  which is remembered per file with the step and stop (`rampMode` in the play-along preferences; older preferences read as % of current). Until 10 Nov 2026 it added the step as
  points on the speed dial, so "1%" at 15% speed played about 7% faster; Dewi read it as "1% faster", and it now
  means that; the change happens exactly at the loop point, so no note is cut. The next pass's speed is decided about 0.15 s before the loop point; a pause, seek, transpose, parts change or new loop in that moment cancels it and the speed goes back to the pass that was ending, so the next Play steps once, not twice (8 Dec 2026: the speed box showed the old speed while the music went on at the new one, and the following pass stepped again). A speed you type or drag in that moment wins. **🔁 Loop** switches the loop off
  and on without losing it: off, the music plays straight through and the bars stay marked (paler) on the strip;
  setting a loop (From/To here, a drag, a hard bit) switches it back on. Speed runs from 5% to 200% in half-percent
  steps: drag the wide slider, use − / + or `[` / `]` (to the next half percent either way, so a speed a loop pass left at 55.1% goes to 55.5% or 55%), or type an exact number.
  Every % box (speed, speed-up step and stop, clean-pass accuracy; the shared `PercentInput`) applies a typed number
  at once on Enter or when you leave it, pulled into its range, and on its own once typing has paused for 0.7 s if
  it is already in range, so typing 50 never plays at 5% on the way. Until 17 Dec 2026 it applied only on Enter or
  leaving: Dewi typed a 0.5 step while a 1% speed-up was playing, went back to the instrument, and the box showed 0.5
  while every pass still stepped by 1% ("it ignores my 0.5% and just does a 1% increment"). Once a typed number has
  applied, a change from elsewhere (a loop pass speeding up, the slider, `[` / `]`) shows in the box at once, even
  while the cursor is still in it; a number still being typed is kept and applies after the pause. Until 18 Dec 2026
  the box went on showing the typed number until it was left: Dewi typed a speed, went back to the instrument with the
  cursor still in the box, and it stayed on that number while each pass sped up ("I refresh the page then it's
  fine"). The settled draft is dropped as it applies, so it cannot come back when the speed later moves away and
  back near the typed number (19 Dec 2026: the box read 38.5% beside "✅ At your target: 50%"). The arrow keys step from the number on screen, not the last applied one. Speed, the
  speed-up step and stop, the loop and the switch are remembered per file, on every device.
  **✅ Only after a clean pass** (the clean-pass gate, 4 Dec 2026, [ADR 0032](../adr/0032-pass-records-and-wrap-plan.md))
  appears beside the speed-up field once **📈 Speed up each loop** is ticked, greyed out until **🎮 Rhythm** or **✋ Self-check** is on (it
  used to be shown all the time, greyed out, and that extra row pushed the falling notes down the screen). Ticked, the loop only speeds up after a pass whose accuracy (hits over every note asked for plus every
  wrong key, the same figure as the Rhythm card) reached **at least** the chosen percent (90% to start with) for the
  chosen number of passes **in a row** (1 to 5), and a hard bit's best speed is only raised by such a pass. A pass that
  was not clean either **⏸️ Hold**s the speed (the default) or **⏪ Step back**s by one step, never below the speed you
  pressed Play at; a pass that did not start at the loop start (you jumped into the middle) never counts and never
  steps back. The verdict replaces the next-pass hint (`✅ Clean: next pass 65%`, `✅ Clean (1 of 2): staying at 60%`,
  `⏸️ Not clean (82%): staying at 60%`, `⏪ Not clean (82%): back to 55%`). It is decided at the wrap from the pass so far,
  with notes whose timing window is still open left out; if the finished pass turns out worse the run starts again.
  A seek, a speed change you make, a change of loop or of the settings starts the run again; pausing does not. With the
  gate unticked, in Wait for me, or with none of your notes in the loop, nothing changes. Remembered per file and per
  person (`cleanGate`, `cleanAccuracy`, `cleanRuns`, `cleanMiss`).
  **🌱 Grow the loop** (4 Dec 2026, [ADR 0032](../adr/0032-pass-records-and-wrap-plan.md)) builds up a long loop a
  step at a time. The loop you set is the goal (there is no second end to pick); with the 🌱 box ticked the music
  plays only its first bar (or first beat), and each **clean** pass adds one more toward the goal's other end until
  the whole loop plays, then it stays whole. It never shrinks. **➡️ From the start** adds after the end of the span,
  **⬅️ From the end** before its start; **📏 1 bar** or **🥢 1 beat** sets the step, and the two choices appear only
  while the box is ticked. A pass is clean by the same figure as the clean-pass gate (Rhythm: the accuracy at or above
  the gate's percent; Wait for me: no wrong key and no reveal); with neither mode on nothing judges a pass, so the loop
  grows after every pass (the readout's tooltip says so). The speed is held while the span is short and "Speed up
  each loop" and the clean-pass gate carry on once the whole loop plays, and a hard bit's best speed is raised only by
  a pass of the whole loop. The span goes back to one step when you choose a loop or a hard bit, move a loop end, change
  the step or direction, tick the box again, or seek outside the span; pausing keeps it. The readout beside the loop
  label counts how much of the goal plays, in the order it is played (`🌱 2 of 4 bars`, then `🌳 Whole loop`; 8 Dec
  2026: it used to print the printed bar numbers, `🌱 Bar 1 of bar 1` on a piece with a repeat, where the loop's
  third bar is bar 1 again). The unit is fixed for the whole growth by the step and the goal, never by the span
  it has reached: growing by the bar counts bars when the goal is whole bars, and beats when an end of the goal falls
  inside a bar; growing by the beat always counts beats (`🌱 5 of 12 beats`), since a span that happens to end on
  a bar line would otherwise flip the readout to bars and back; `growProgress` in `music/grow-loop.ts` does
  the counting, and `data-from`, `data-to` and `data-bars` are unchanged. The bar strip shows the goal in the pale loop
  colour and the span in the full one. A span with none of your notes counts as clean. Remembered per file and per
  person (`grow`, `growBy`, `growDir`; the span itself is not). **Layout**: the loop row is already full at 1440 px
  with a beat loop, and an extra line pushed the falling notes off the screen and failed `bar-edge.spec.ts`, so the
  box is a bare **🌱** at the end of that row (8 Dec 2026, Dewi asked for a word on it; "🌱 Grow" fitted with a bar
  loop but wrapped the row once a beat loop's longer label showed, moving the falling notes mid-drag and failing
  `bar-edge.spec.ts` on CI, so it went back to the seedling; the full name is the accessible label and the tip),
  the readout shares the
  loop label's line and nothing was added that shows while the box is unticked. In Fewer controls the readout stays on
  the play bar and the box and choices are in the hidden settings. No shortcut.
  **🔀 Shuffle** (4 Dec 2026, [ADR 0025](../adr/0025-practise-today.md) and
  [ADR 0032](../adr/0032-pass-records-and-wrap-plan.md)) plays the file's saved hard bits in a shuffled order without
  stopping. The button is at the end of the hard-bits row and appears once the file has a hard bit (greyed with a tip
  until there are two, so the row is unchanged while there are none). Pressed, it picks a bit and sets its loop like
  clicking the chip, leaving Play to you; each bit then plays for **🔁 N passes each** (1 to 20, 3 by default, remembered
  per file and per person as `shufflePasses`; the field shows only while shuffling) and at the wrap after its last
  pass the next bit's loop starts, with no restart. The order is a shuffled bag of every bit (Fisher–Yates), each once
  per round, and a new round never opens with the bit just played, so a bit never repeats back to back unless it is
  the only one. The line `🔀 Name · pass 2 of 3 · 2 bits still to come` (the last bit says so) sits at the end of the
  hard-bits row, or beside the loop text on the play bar in Fewer controls. That row is hidden in Fewer controls, so
  there the line is followed by a **⏹️ Stop shuffle** button (8 Dec 2026, `playalong-shuffle-stop`; shown only while
  shuffling in Fewer controls). It calls the same `stop` as the 🔀 button, so the loop, the speed and the place stay
  as they are and the loop keeps going round the hard bit that was playing, and it logs
  `dewidebug shuffle stopped from fewer controls` with the bit, pass and loop. The speed is held: "Speed up each loop" is
  greyed with a tip and its next-pass hint hidden while shuffling, and the clean-pass gate only judges, it does not
  change the speed. A bit's best speed and its "tried" stamp work as before (the pass listener matches each pass to
  its bit by the span it played). Shuffle is session state and is never saved as on. It turns off when you choose a hard
  bit, set, move, switch off or clear the loop, press it again, or delete bits until fewer than two remain; deleting
  the bit that is playing moves on at once, and a bit saved meanwhile joins the next round. Pausing keeps the place.
  **Shuffle and 🌱 Grow the loop are exclusive**: turning one on turns the other off (logged as `dewidebug shuffle off`
  or `dewidebug grow turned off`). No shortcut. Known edge: the next bit is chosen about 0.15 s before the wrap, so the
  line and the loop text move that much early, so a pause inside that window leaves them on the next bit while the
  position is still in the last bar of the previous one (not exercised by a test).
- **Count-in and click**: 🥁 Count-in (on by default) plays clicks at the playing speed before the music starts:
  📏 A bar (after a pickup, the next full bar's beats) or, from the picker beside it, 1 to 16 beats (9 Nov 2026,
  Dewi: "one beat, one click intro"). With a 🔁 loop on, it plays again every time the loop goes back round: the
  falling notes hold at the loop's start while the clicks count you in, then the pass begins (the transport's
  `loopLead`, a held anchor at the wrap). The length is remembered per piece; unticked, the picker is greyed out.
  Click puts a metronome click on
  every beat while it plays, accented on the first. Compound time counts dotted beats (6/8 in two). With Click or
  Drums on, **🎶 Per beat** sets how many clicks or hi-hat hits fall in each beat, with the metronome's own note
  buttons (♩ one, ♫ eighths, 3 triplets, ♬ sixteenths, 32 thirty-seconds; in 6/8 ♫ is three a dotted beat, ♬ six and 32 twelve) plus **✨ Auto**
  (the default), which adds hits as you slow down so they are never more than about 0.6 s apart: one a beat at full
  speed, eighths around half speed, sixteenths slower still (Dewi, 7 Nov 2026: "so when I slow the piece down there
  is less silence between each hit"). It is remembered per file; a ticked 🎶 Half-beats from before reads as ♫. The
  click is the metronome's own sound (`metronome/click.ts`). **🥁 Drums** (off by default, remembered per file)
  plays the beat as drums instead of the click, on its own or with Click, and names the groove it plays beside the
  tick box (💃 Waltz, with the same name as the metronome's Groove menu, which is separate): the groove follows each
  bar's meter (three beats waltz, 6/8 in eighths, otherwise rock/pop; a pickup takes the next bar's, as its last beats), Per beat sets only the hat density (the
  off-beat kick and 6/8's last-eighth open hat play at every setting, each at its own place in the beat), and the
  count-in
  becomes side sticks and a hat, the first beat louder ([ADR 0022](../adr/0022-drum-beats.md); the sounds and
  patterns are the metronome's, `drums/`). Pausing during the count-in silences the clicks
  already scheduled, and a seek, speed or loop change during it keeps the music waiting for the count-in to
  end. That holds for the count-in before each loop pass as well as the first one, and during a loop's count-in the
  speed box already shows the coming pass's speed. Until 10 Nov 2026 it showed the old one, so the page set the
  player back to it, which restarted the loop on the spot: every other pass lost its count-in and sped up only every
  other time.
- **🤫 Gap click** (4 Dec 2026; named "🤫 Gap" here until the same day, now the metronome's own name for it, from one
  string in `strings.ts`): with 🔊 Click or 🥁 Drums on, a 🤫 Gap click box appears in the loop row, and ticking it shows
  🔊 N bars on and 🔇 M bars off (1–16 each, two and two to start). The clicks or drums play for N bars and are
  silent for M, over and over, while the music carries on. It counts from the first bar of the loop when one is on,
  otherwise from the bar Play started at, and a seek counts again from the bar it lands on; changing the key or the
  parts while it plays keeps its place. The count-in always sounds. Remembered per file and per person in the
  resume state (`clickGap`), separate from the metronome's own gap, with the same `gapSilent` rule. It is logged
  once each time it goes silent or sounds again (`dewidebug gap click silent from bar 3`). Nothing is added to the
  loop row while Click and Drums are both off (the row is full at 1440 px wide, and a permanent extra line broke
  the bar-edge and falling-notes layout checks, so Dewi agreed it appears only once Click is on; Drums shows it
  too, because the drums play on the same beats). Known edges: a one-bar loop never goes silent, because every
  pass restarts the count; and when 🌱 Grow the loop widens backwards the count restarts from the new first bar.
- **Hard bits** (📌): with a loop set, **Save loop as hard bit** names it (default "bars 12–16", or "bar 12 beat 3 –
  bar 16 beat 2" for a beat loop, whose beats it keeps). Saved
  hard bits are chips: click one to loop it, ✕ to forget it. Each remembers the **best speed** a whole pass
  has been played at: a pass counts only when it ran from the loop's start to its end with no jump, speed
  change or loop change inside it, so pausing near the end and speeding up does not count. It is credited to the
  hard bit that plays exactly the span the pass played, not to the loop that is on when the pass is reported (8 Dec
  2026: clicking another bit's chip just after a pass ended could raise that bit's best speed with the pass that had
  just finished). With "speed up
  each loop" it climbs pass by pass. If the saved list fails to load, the panel says so with **Try again**
  and offers no save until it has loaded, so a new hard bit cannot replace the ones it could not see. Stored per music file in
  `hard-bits.json` in the data repo. A hard bit is saved on its own: marking one sends just that bit (`PUT
…/hard-bits/<file>` is an upsert by id that never removes a bit it was not sent), ✕ sends `DELETE
…/hard-bits/<file>/<bit>`, and a best speed has its own call, so a device that loaded the list earlier cannot
  delete a bit another device added (4 Dec 2026: ✕ and marking used to send the whole list). Commits read "Mark hard bit
  'The run'", "Remove hard bit 'The run'" and "Hard bit 'The run' up to 75%".
  **A hard bit loops the bars it names** (24 Dec 2026, [ADR 0057](../adr/0057-a-stale-save-is-refused.md)). It stores its place in play
  order and its bar numbers. If the bars at that place have other numbers now, the bars it names are looked for: a certain
  place is used, and otherwise the chip becomes a `⚠️` line that names the bars and does not loop. Practise today and the
  timed session say the same in a box over the page. A `dewidebug` line records both, and the saved file is not changed.
  **Removing a music file** (the ✕ in a piece's Files list) takes its drawings, its hard bits with everyone's best
  speeds, its ✋ fingering, its 🔁 hand moves, its key change, what is written about it (description, level and checks,
  [ADR 0061](../adr/0061-folders-and-version-notes.md)) and its source link with it (ADR 0019, ADR 0050). The
  question names each of these that this file really has, and nothing else (24 Dec 2026; the same question serves PDFs
  and audio tracks). It reads them first, and the button shows ⏳ meanwhile. What could not be read is named as "any
  hard bits it has (this could not be checked just now)", never as none, and removal is still offered. It ends with
  "It stays in the GitHub history", or "This cannot be undone" where the library is on Google Drive or in the
  browser, which keep no history. If the server then refuses the
  removal (or the question could not be put at all) the row shows `❌ Could not remove “<name>”: <reason>`, the file
  stays and ✕ works again (`runRemoval` in `file-removal.ts`).
  **A best speed per hand** (4 Dec 2026): a bit remembers three bests, the right hand's, the left hand's and both
  hands together. A pass counts for the hand you chose under 👐 I play when the pass began: Right is the right hand,
  Left the left, Both both hands; Nothing, Custom, or a piece with no hand lanes counts as both (the old behaviour).
  Changing 👐 I play restarts the transport, so a pass cut across by the change is never credited. The chip reads
  `🏆 Right 100% · Left 85% · Both 60%`, showing only the parts above zero; a bit with only a hands-together best
  (or none) reads `🏆 best 60%` as before, and the text wraps. Each best is raised only when faster, and the clean-pass
  gate applies to all three alike. The save is `PUT …/hard-bits/<file>/<bit>/best` with `{ bestSpeed, hand }`, `hand`
  being `both` (the default, so an older cached page still saves a hands-together best), `right` or `left`; the
  commit reads "Hard bit 'The run' right hand up to 85%". Per person as before: the owner's hand bests sit in the bit's
  `bestHand`, another person's under `bestHandBy.<person>`, and each person is handed only their own as `bestHand`.
  Practise today keeps ranking on the hands-together best.
  **🧊 Cold first try** (9 Dec 2026, ADR [0040](../adr/0040-cold-first-try.md)): the best is a warm peak, so the
  first whole pass of each local day on a bit is also kept, per person, as that day's cold try and shown in the same
  chip beside the best: `🏆 best 80% · 🧊 cold 65%`, with ` ✅` or ` ❌` after it when Rhythm, Wait for me or
  Self-check judged the pass (clean for Rhythm is the clean-pass accuracy setting, for Self-check no ❌ pressed, for
  Wait for me no wrong key and no revealed note), `Right`/`Left` before the number for a one-hand pass, and a
  tooltip saying which day it was taken and how long ago. Only the latest is kept: the first whole pass of a later day
  replaces it, and nothing replaces it on the same day. Only a whole pass counts, so it is the same pass that can
  raise the best. A pass in a varied rhythm or tapped on any key is **skipped** (the same reason as the best speed;
  the skip is logged and the day stays open for the next pass in the written rhythm). **PDF hard spots have no cold
  try**: a spot has no passes. Practise today and its ranking do not read it. Stored beside the best (`cold`, and
  `coldBy.<person>` for a second person, each handed only their own); old files have neither field and need no
  migration. Written by `PUT …/hard-bits/<file>/<bit>/cold` with `{ day, at, speed, hand, clean? }` (the server
  keeps it only if the day is later than the one on record; a list save never writes it); the commit reads "Hard bit
  'The run' cold try 65%".
  **📈 History** (12 Dec 2026, ADR [0048](../adr/0048-tempo-history.md)): each hard bit's chip row has a **📈 History**
  button, always present so the row keeps its size, opening a popover over the page (not part of the row) with the best
  speed of each day as the BPM chart in percent, both hands together; a one-hand best is logged with its hand but not
  charted. It is drawn from the log line each raise of the best writes ([practice log](practice-log.md)), asked for again
  at each opening, with ⏳, `❌` and Retry, and a line saying nothing has been beaten yet. Two raises the same day are one
  point. Bests from before this feature are not in it.
- **🔥 Trouble spots** (4 Dec 2026, [ADR 0032](../adr/0032-pass-records-and-wrap-plan.md)): in Rhythm, Wait for me and
  Self-check the bar strip shows which bars keep going wrong. A pass counts against a bar when it has a missed or wrong note (Rhythm;
  a wrong press belongs to the bar it was pressed in), a wrong key or a wait of 2 s or more (Wait for me), or a mark
  (Self-check). Each
  **written** bar keeps a heat, `heat · 0.7 + 0.3` after a bad play and `heat · 0.7` after a good one, with the count of
  plays, so both times through a repeat share it and one pass counts once however often it plays the bar. A bar shows
  from its second play as a coral band along the foot of its cell, under the number: 4, 8 or 12 px of the 30 px cell
  at heat 0.25, 0.5 and 0.75. The canvas carries `data-hot="5:2 6:3"` (bar number:level) and the cell under the
  pointer says its level and plays in its tooltip. It updates whenever a pass closes (a loop wrap, the end of the
  piece, or a seek or Play that leaves it) and is kept in your resume state, so it follows you between devices and is
  not shared with a second person ([ADR 0013](../adr/0013-where-preferences-live.md)). **🔥 Trouble spots** in the
  Show row hides the colour (the heat keeps adding up). **🔥 Save the worst bars** in the hard-bits row takes the
  hottest bar, widens it over the bars next to it that are also shown as hot (at most 8, the hotter neighbour first),
  names it `🔥 Bars 5–8`, saves it through the same prompt and call as **Save loop as hard bit** and loops it; if a hard
  bit already covers exactly those bars it is looped instead of saved again. It is greyed, with a tip, while no bar is
  hot. **🧹 Clear trouble spots** asks first and wipes the heat for this file. Transposing and speed do not change it, and
  a file replaced under the same name keeps its old heat until cleared. Practise today does not use it yet (backlog).
- **✋ Self-check** (8 Dec 2026, [ADR 0035](../adr/0035-self-check.md)): a third judged mode, beside 🎹 Wait for me and
  🎮 Rhythm, for playing on a real guitar or piano with no keyboard connected. The music keeps moving (the app plays
  every part, as with no mode on) and **you tell it when it went wrong**: press **`;`** or the **❌ It went wrong**
  button in the panel under the controls. Silence means clean, so a pass nobody marked is a clean pass. It is exclusive
  with the other two (one `playMode` per file, per person: `selfcheck`), the computer keys are not a piano in it, and
  `;` does nothing when it is off. A pass is judged exactly as in Rhythm from the gate's side: **✅ Only after a clean
  pass** (now offered in Rhythm or Self-check, with Speed up each loop), **🌱 Grow the loop**, a hard bit's best speed and
  🔥 Trouble spots all work unchanged because Self-check emits the same pass record. Differences: any mark makes a pass
  not clean whatever the gate's percent (the accuracy is 0 or 100%), the verdict reads `⏸️ Not a clean pass: staying at
60%` / `⏪ Not a clean pass: back to 55%` rather than a score, and a pass is never graded by time. The mark counts
  against the bar you were in **0.3 s of real time before the press** (at half speed that is 0.15 s of the music), never
  before the start of the pass; several marks in one bar are one bad bar. Every bar a pass played is a play for the heat (a clean pass cools its bars), so a bar
  you mark twice in three plays heats up as it does in Rhythm. The panel shows what the pass playing now has
  (`▶️ Press Play and play on your own instrument; press ; or ❌ whenever it goes wrong`, then `❌ 1 marked this pass`) and
  the verdict of the last pass (`✅ Last pass: clean`, `❌ Last pass: 2 marked`), and carries `data-marks`, `data-last`,
  `data-last-marks` and `data-passes` for the tests. A mark made after a wrap belongs to the **new** pass (the old one
  has already settled and moved the speed), clamped to its first bar; a mark made while nothing plays is ignored and
  logged. Loop ribbons and a hard bit's best speed count its whole passes as they do with no mode, because Self-check
  never pauses the transport. Recording a take stays available.
- **🎗️ Loop ribbons** (8 Dec 2026, [ADR 0034](../adr/0034-loop-ribbons.md)): Dewi, 8 Dec 2026: _"I use the loop function
  a lot. I'd like a visual indicator of which bits/segments I have looped and how often."_ Under the bar cells the strip
  has a ribbon row, 24 px (two 11 px lanes), so the canvas is 54 px high while **🎗️ Ribbons** in the Show row is ticked
  (the default); unticked it goes back to 30 px. Each stretch you have looped is a blue ribbon from its **exact** start
  to its **exact** end, mid-bar included, at `(bar + beat ÷ beats in the bar) × 22 px` and never narrower than 6 px, with
  `×N` inside when it fits. **What counts is one whole round, start to end** (the best-speed rule): Plain and Rhythm
  count a whole loop pass from the transport; Wait for me counts a settled pass that ended at the wrap and began at the
  loop start; with Grow the loop only a pass of the whole A–B goal counts; with Shuffle each pass counts for the bit it
  played. A pass that began part way in, was cut by a seek or jump, or changed speed does not count. **Identity is the
  written bar plus beats and bar count**, so both times through a repeat share one count and the ribbon is drawn at
  every place it comes. A span whose two ends are each within a beat of an existing ribbon that is not a hard bit moves
  that ribbon to the new ends and keeps its count, so nudging an edge does not leave a trail. The count is all-time and
  never drops; the ribbon is solid when looped in the last 14 days, hollow (dashed) from 14 to 45 days, and off the strip
  after 45 days (still stored; it returns with its count when looped again); hard bits never fade. Four blues by count:
  1–4 pale, 5–14 mid, 15–39 `--sky`, 40 and up deep; a hard bit has an ink outline and the loop that is on has a sun
  border, so it never reads as the coral trouble band. Ribbons are packed greedily into the two lanes, the active loop
  first, then hard bits, then the most recently looped (ties by key); a ribbon that fits neither lane is not drawn,
  logged, and counted in `data-ribbons-hidden`. Hover for the count, today's count, when it was last looped and the
  fastest whole round; click to loop that ribbon (the occurrence you clicked, or the hard bit if it is one); right-click
  to **📌 Save as hard bit** in the shared loop menu. The hard-bit chip shows the count (`🎗️ ×23`) and the practice
  log's note reads `looped bars 12–16 ×23`, counting this session's rounds. Kept in your resume state per file and per
  person (at most 60 stretches), so it follows you between devices. The canvas carries
  `data-ribbons="key:lane:x0:x1:count:solid|hollow …"` for the tests. Not in v1: the notation strip, the falling notes'
  bar edge, the library card and the audio looper.
- **🎭 Rhythm variation** (9 Dec 2026, [ADR 0037](../adr/0037-rhythm-variations.md)): a guitar-practice technique, playing
  a fast passage in other rhythms, so the fingers cannot run on habit. A **🎭 Rhythm variation** `<select>`
  (`playalong-variation`) at the end of the hard-bits row, so no row gains a line, holds **➖ Off** (the default),
  **⏳ Long–short** and **⚡ Short–long**; it is hidden under Fewer controls with the rest of that row. When on, **every pair of
  equal notes inside a beat is re-timed**: long–short gives the first note three quarters of the pair's span and the second
  a quarter (an eighth pair becomes a dotted eighth and a sixteenth), short–long the reverse. The falling notes, the
  sound, the notation highlight and the judged modes (Rhythm, Wait for me, Self-check) all follow, because they all read
  the same re-timed performance. **Written bars never move**: the bar strip, bar numbers, loops, hard bits, ribbons and
  the Rhythm and Self-check bar verdicts stay on the written bars, because only notes inside a beat are shifted, the
  beat and bar lines are the fixed points. **Which notes pair up**: in each beat, the distinct onsets (a chord is one
  onset, grace notes are not onsets) are taken in order; two neighbouring onsets pair when the gap before each is equal
  (within 3%), the pair's span is a binary share of the beat (the whole beat, a half, a quarter or an eighth; in a
  compound beat a third, sixth or twelfth) and the pair starts on its own grid. **Everything else is left exactly as
  written**: an odd note out, unequal neighbours (a dotted eighth and a sixteenth), triplets and other tuplets, a
  pair that would straddle a beat, eighths in a compound beat. A held note (a bass under the run) or a note tied over the
  beat line keeps its end; only the notes inside a pair's span are stretched. The Rhythm variation select carries
  `data-pairs` (how many pairs were re-timed) and each decision is logged (`dewidebug rhythm variation built`, with how
  many pairs and why others were refused). **Best speed (decided by Dewi, 9 Dec 2026): a pass played with a variation on
  never raises a hard bit's best speed**, a pass that was varied at any moment counts (the flag is set the moment a
  variation is turned on, and cleared only when it is off and the music is paused); the reason is logged
  (`dewidebug rhythm variation: best not raised`). Loop ribbons still count the pass, and the clean gate and the speed-up ramp may
  still advance on it, because it is practice; the hard-bit chip carries `data-varied` and a tooltip, and a small
  `🎭 varied: no best` note sits beside the select. Kept per person and per file with the other play-along settings
  (`rhythmVariation`, absent in older saved settings means Off). No keyboard shortcut: every letter is taken (ADR 0020).
  The exports, the notation and the bar strip use the written performance. A take recorded in one rhythm and shown while
  another is chosen sits against the wrong timing, as it does after any other change to the music.
- **Practice log**: play-along time logs itself (see the practice log feature).
- **Keys**: Space or K play/pause, in the Notes and Both views, even after clicking a tick box, the slider or a
  button, or typing a speed in the % box (which takes the typed speed); holding Space plays once; `[` `]` slower/faster, `,` `.` previous/next bar, `I` / `N` loop from here / to here, `B` loop on/off, `C` fewer/more controls (also in Score view). Every shortcut is listed under ⌨️ Keys in the top bar
  ([ADR 0020](../adr/0020-one-shortcut-table.md)).
- **The count-in's beat maths lives in `metronome/count-in.ts`** (12 Dec 2026, [ADR 0042](../adr/0042-count-in-before-record-myself.md)),
  shared with the looper's Record myself: `countInFor` still finds the bar and the speed, and `PianoPlayer.countInAt`
  still plays the same clicks or drum hits at the same times. Nothing about Play-along's count-in changed.

Files: `apps/web/src/music/*` (`mscx.ts`, `musicxml.ts` and `load.ts` read files into one model;
`unroll.ts` decides the play order; `performance.ts` turns bars into seconds; `transport.ts` schedules;
`player.ts` plays samples; `falling.ts` draws; `PlayAlong.tsx`, `BarStrip.tsx`; `loop-ribbons.ts`; `rhythm-variation.ts`;
`like-a-person.ts`, `match-performance.ts` and `human-touch.ts` decide how the notes sound; `stutter.ts` notices a stutter), `tools/build-piano-samples.sh`,
`apps/web/public/piano/`, `DataRepo.addMusic`.

Tests: `apps/web/test/music-parse.test.ts` (one waltz in six encodings gives identical notes),
`midi.test.ts` (the MIDI reader), `music-play.test.ts`, `music-corpus.test.ts` (opt-in, real files and
MuseScore's repeat orders, and the Nocturne MIDI), `apps/server/test/data-repo.test.ts`,
`e2e/play-along.spec.ts`, `e2e/midi.spec.ts`, `e2e/loop-ribbons.spec.ts` and `loop-ribbons.test.ts` (ribbons),
`e2e/rhythm-variation.spec.ts` and `rhythm-variation.test.ts` (rhythm variation), `expressive-playing.test.ts` and
`like-a-person.test.ts` (how the notes sound), `player-sound.test.ts` and `stutter.test.tsx` (the buffer, the fades and the stutter line).

Known gaps: a MIDI file's hand split is decided by the app, as for guitar scores, because MIDI does not say
which hand plays what beyond its track order; MIDI has no notation, key spelling or ties, so notes that were tied
in the source arrive as one long note or as two notes, as the file wrote them; lyrics, articulations and dynamics marks are not in the notation yet; ottava
lines and swing are not played, staccato and accents are not heard, and grace-note timing is approximate; two of MuseScore's 69 repeat cases (a jump into
an ending that has its own repeats) differ.

- **🎮 Rhythm mode & always-on MIDI** (22 Nov 2026): MIDI keyboards now connect as soon as Play-along opens — even
  when Wait for me and Rhythm are off — lighting up keys you press on the on-screen piano and showing a compact MIDI bar
  when a keyboard is connected, with a device picker (when more than one keyboard is attached), a live **🦶 Sustain**
  indicator (CC64 damper pedal holds live piano voices until released), and a **🔊 Piano sound / 🔇 Piano muted**
  toggle for digital pianos with built-in speakers. **🎮 Rhythm** sits beside **🎹 Wait for me**: playback flows
  continuously without pausing, grading each note in real time as Perfect (±80 ms), Early/Late (±180 ms) or Missed,
  colouring falling blocks (green/teal for hits, faded dashed red for misses), floating grade pills above the keys,
  flashing wrong keys coral-red, and reporting live accuracy/streak plus a result card on pause or finish.
  In a loop every pass is graded afresh (4 Dec 2026): the targets rewind when playback really wraps (the player's
  `looped` gate call, sent with the `loop` event), not when the transport schedules the wrap about 150 ms earlier, and
  a loop target nobody played counts as missed as the pass ends. The wrap and the loop that ended come from the
  transport (`takeWraps`), and the transport can be given a wrap plan that chooses the next pass's speed and loop at
  each wrap ([ADR 0032](../adr/0032-pass-records-and-wrap-plan.md)); with none it ramps as before.
  **An early downbeat counts** (4 Dec 2026): a press up to 180 ms before a pass starts is judged against that pass's first
  notes, with or without a count-in (during one the key is judged although the music has not started), and graded Early
  or Perfect with its true offset, so playing the first note a little early no longer turns it into a wrong key plus a
  missed note. A key that fits a note of the pass still playing is judged there first.
  **🐇 Timing bias** (4 Dec 2026): the Rhythm result card (on pause or finish) gains a line saying whether you rush or
  drag: `🐇 You rush by about 45 ms`, `🐢 You drag by about 30 ms` or `🎯 Right on the beat`. It is the median of how
  early or late every hit (perfect, early or late; never a miss or a wrong key) was since the last reset or Start
  again, across every pass of a loop, in real milliseconds (the offset is already divided by the speed, so 50% and
  100% read alike), rounded to 5 ms, and "on the beat" when under 15 ms either way. Fewer than 8 hits show no line. When
  the notes are split **By hand** and each hand has at least 8 hits, a second line gives each hand
  (`🫱 Right hand: rush 20 ms · 🫲 Left hand: drag 35 ms`); By part never shows it, because parts are not hands. The tip
  says the figure includes any delay in your keyboard or speakers: there is no calibration. Nothing is stored.
  **👆 Any key** (4 Dec 2026, [ADR 0024](../adr/0024-wait-for-me.md)): a checkbox in the Rhythm bar, off to start with,
  remembered per file and person like the other play-along settings and shown only while Rhythm is on (so it is there in
  Fewer controls too; the label is short, the tip carries the full name). With it on, any key (any note on a MIDI
  keyboard, an on-screen key, a computer piano letter) counts: a tap takes the closest target in its window whatever its
  pitch and judges every pitch of that target with the one grade and offset, so a chord is one tap and one grade, and
  one hit for the timing bias. A tap
  with no target in its window is wrong. Two quick taps cannot both take one target: the second goes to the next target
  in reach or is wrong. A tap sounds the target's written pitches, released with the key, and a wrong tap is silent; the
  hit pills are drawn over the target's pitches, not the key pressed. Space, K and every other shortcut keep their
  meaning, loops, speed, seek and transposing work as before, and the timing bias, heat and the clean-pass gate read the
  passes unchanged. **A pass played on any key never raises a hard bit's best speed** (overall or for a hand), so bests
  still mean "I played the notes": the pass record carries `anyKey` (a pass is marked when any tap in it was judged on any
  key, or the mode was on when it ended) and `raisesBest` says no. The result card adds **👆 Timing only** while the box
  is ticked. No shortcut. Keys pressed while nothing is playing sound as themselves, as in every mode.
  **🧠 From memory** (4 Dec 2026, [ADR 0024](../adr/0024-wait-for-me.md)): a checkbox on the Wait for me line, off to
  start with, remembered per file and person (`PlayAlongPrefs.fromMemory`) and not offered in Rhythm. With it on, the
  notes you have not played yet are hidden: the falling blocks of your notes from the current target onwards, their
  names and fingering, the keys lit as they sound, the chord names from that moment on, the hands of the sides you play,
  and the "play this" key outlines while you wait. The stave is covered by a banner that keeps its height, so nothing
  moves; the PDF is **not** covered, so in Both (and Score) the Wait line adds "🧠 The PDF still shows the score:
  switch to Notes to play from memory" while the box is ticked. Notes the other part plays stay visible. A wrong key, or
  **four seconds held at one target** (time adds up across a pause), shows that target (its blocks, fingering and key
  outlines; everything from the target after it stays hidden) and means "not recalled"; playing the target, a loop wrap,
  a seek and Start again hide the next one again. The result card adds **🧠 N of M recalled from memory**, counted per target (a chord
  once): a target counts when you played it with no wrong key and it was never shown. A shown target is marked in the pass
  record, so its bar turns hot on the strip and the pass is not clean. Hidden notes cannot be picked on the falling notes.
  No shortcut. The canvas reports `data-concealed` (the notes it left undrawn) and the Wait line `data-memory` and
  `data-revealed` for the tests.
  **⏺️ Record a take** (4 Dec 2026, [ADR 0033](../adr/0033-takes-are-not-saved.md)): **⏺️ Record** and **🎧 My take**
  sit on the play bar after Rhythm, in Fewer controls too. Record arms (`aria-pressed`); while the music plays, every
  key you press (MIDI, on-screen or computer piano; arming Record also starts the computer keys) is stored as
  `{ pitch, velocity, start, end }` in song seconds, so a take does not depend on the speed it was played at. Pause,
  the end of the piece or pressing Record again stops it and disarms Record, so the next Play does not record over the
  take; the take replaces the last one: one per file, in memory
  only, lost on reload and dropped (with a log line) when the file, the transposition or the loop changes. With a loop
  only the last pass is kept (a key held over the wrap carries into it). A key pressed while paused, in a count-in or in
  Wait for me is heard but not recorded; Wait for me disables Record with a tip. The sustain pedal is ignored. **`Q`**
  toggles Record ([ADR 0020](../adr/0020-one-shortcut-table.md)). A status sits beside 🎧 My take on the play bar only while
  recording (`⏺️ Recording: 12 notes`) or when a take exists (`✅ Take: 42 notes over 0:18`); it carries `data-state`
  (`recording` or `ready`) and `data-notes`. It never adds a line to the bar, so the notes below do not jump when recording starts (the e2e pins the bar height). While a take exists its notes are drawn on the falling notes as teal
  outlined blocks with no fill, over the key that sounded, beside the written blocks (the canvas reports `data-ghosts`,
  the number drawn in the look-ahead window). **🎧 My take** (disabled until a take exists, and while recording) plays
  from where the take began at the current speed: the written parts as they are set (the lanes you play stay muted as
  Wait for me and Rhythm have them) plus the take through the piano. Space or the button stops it. During a replay
  keys are heard but not judged or recorded, Rhythm and Wait for me grade nothing, a loop repeats at a fixed speed, and
  no pass is recorded, so nothing it plays can raise a hard bit's best speed.
  **🎤 Microphone** (4 Dec 2026, [ADR 0024](../adr/0024-wait-for-me.md)): a button in the Wait for me bar, beside the MIDI
  status, so it is there in Both and Notes and in Fewer controls; there is no keyboard shortcut. It lets you play the
  piece on a real guitar or piano and have Wait for me hear it: while the music is held at a note, the note you play
  moves it on. It is **never on by itself** (turning it on is a click, and the browser asks for permission), nothing is
  saved, and it is let go at once when you turn it off, choose Rhythm or turn Wait for me off, or leave the page. In
  **Rhythm the button is disabled** with a tip (pitch detection is 60 to 120 ms late, too slow to grade in time). The
  octave does not matter: a heard A counts as whichever A the music asks for. **Any one note of a chord completes it**
  while the microphone is on (the card still counts all the chord's notes as played); a note whose name is not in the
  target counts as a wrong note. It hears one note at a time, so a strummed chord is not read. A note starts when the
  same pitch is read on two frames in a row, clearly and loudly enough, and ends after three weak frames; playing the
  same note again is noticed once the sound has faded and been struck again, so let it fade a little between repeats.
  It never sounds the piano (you hear your own instrument, and the piano sample would feed back into the microphone):
  wear headphones if the app's piano sound comes from speakers, or mute it. A status beside the button reads
  `⏳ Asking for the microphone…`, `✅ Listening · A2` (the note it hears) or `❌ Microphone unavailable: …`. The button
  is `data-testid="wait-mic"` (`aria-pressed`, `data-mic` = `off`, `asking`, `listening` or `unavailable`) and the status
  `wait-mic-status`. **Not yet tried on a real guitar**: the e2e feeds it a 110 Hz test tone, which proves the plumbing,
  not the detection or the thresholds.
