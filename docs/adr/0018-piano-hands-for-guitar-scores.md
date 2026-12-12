---
title: Piano hands for guitar scores, worked out by the app
status: accepted
date: 2026-10-30
updated: 2026-12-12
---

# 0018 · Piano hands for guitar scores: an automatic split, switchable

## Context

Dewi plays Tárrega's Gran Vals on piano from the most popular MuseScore file of it (musescore.com score
5277903). That file is the guitar layout entered as two single-staff parts, both called "Piano", in the guitar
clef. In bar 17 one part holds an octave while the other plays chords inside it: natural on guitar, but on
piano one hand has to sit inside the other. A Gemini review blamed the app's parsing; the file was read
faithfully, and there is no free piano arrangement on MuseScore (searched 30 Oct 2026), so the fix belongs in
the app and helps every guitar piece. Dewi chose (30 Oct 2026): an automatic split with a **By part / By hand**
switch; a **strike + thin tail** switch for long notes; the notation redrawn as a **grand staff** from the split,
in this batch.

## Decision

- **The app assigns hands, not the file.** `music/hands.ts` groups notes that start together (within 30 ms)
  and, at each moment, tries every cut of the new notes into lower (left) and upper (right). Each cut is costed:
  hands overlapping, counting notes still held, costs 1000 per semitone of overlap; a hand wider than an octave
  costs 40 per extra semitone; more than five notes in a hand costs 500 each; every semitone of a hand's span
  costs 1; the left hand above E4 or the right below G3 costs a little; moving a hand costs half a semitone per
  semitone; splitting notes struck together across the hands when they sit within 4 semitones of each other costs 20
  per semitone closer than 5 (31 Oct 2026: Après un rêve's C–E♭–G was split between the hands). A beam search keeps
  the 32 cheapest histories, merging histories that leave the same notes held in the same hands with the same hand
  positions (only the cheapest survives), so a held octave at the start of a bar is split to leave room for the
  chords that follow, and a chord kept together does not trap a hand a few beats later. The opt-in corpus test checks
  it against the written hands of real piano scores (Chopin 100%, songs 96–98%, Schubert 93%, Reunion 88%, Goldberg
  84%, Après un rêve 67% where Fauré relies on the pedal) and that no hand passes an octave in Gran Vals, the Bach
  fugue or the Schubert song (Goldberg 26 moments of 22,000; it was 120). On the real Gran Vals file the part layout crosses at 79 moments; the
  split crosses at none and has no moment wider than an octave (40 ms).
- **By hand is a view, not a new performance.** The player keeps the same notes, and each note is mapped to a
  lane (part or hand), so the falling notes, key colours, hide and mute follow the lane and switching does not
  restart playback. The lanes are 🫱 Right hand and 🫲 Left hand, in the usual right/left colours.
- **Its default follows the instrument, and says so.** Dewi, 31 Oct 2026: make it clear which to press. Both settings
  have a visible ✨ Auto choice that names what it picked and why, hover text on every button and a ❓ explanation
  (shared `ui/Choice.tsx`); the hand choices are named 🎼 As written and 🖐️ Split for piano. `byHand` is unset until chosen: it starts on when 🙋 I play on is
  Piano and the score has no two-handed staff of its own (a real piano score keeps its RH/LH staves), and off
  otherwise. I play on starts as Guitar when a part's name says guitar. Both, and the hands' own hide and mute
  lists, live in the play-along preferences, so they are remembered per file and will be per person.
- **🔔 Ringing tails** (a switch, off to start with) draw each note as a 0.2 s strike plus a thin tail while it
  rings, light the key only for the strike, and tell the hand split that the key is released after the strike
  (`keyUpAt`), since the pedal holds the sound. There is no pedal data in these files, so this is a reading
  choice, not a MIDI CC64 event.
- **✂️ Thin octaves** (on to start with, shown only when splitting; Dewi, 1 Nov 2026). Guitar music often doubles
  the tune an octave lower. On piano that left one hand holding an octave with the chords inside it (Gran Vals bar
  18: A3 + A4 held over C4 + E4), because the lower copy sits under the chords and the other hand cannot reach it
  from the bass. With the switch on, `thinOctaves` leaves out the lower note of an octave struck with the highest
  note of its onset, when the two end together, the tune is at or above middle C and nothing higher is still
  ringing. A left-out note is in no hand (lane `LEFT_OUT`): not split, not drawn, not played and not in the grand
  staff. So bars 18–21 become the plain waltz pattern: bass then C + E, C + E in the left hand, the tune alone in
  the right. It leaves out 55 of Gran Vals' 982 notes; bass octaves, unequal lengths and inner octaves under a
  held tune are kept. It changes what is written, so it is a switch, remembered per file.
- **The notation follows the split as a grand staff.** By hand, a MuseScore file's notation is rebuilt as one
  piano part (`music/grand-staff.ts`): each chord's notes go to the treble staff (right hand) or the bass staff
  (left hand), each source voice is packed bar by bar into the first voice on its new staff that it does not overlap in time, rests are left to the gaps (a staff with
  nothing in a bar gets a bar rest), tied notes stay in the hand that struck them, and the clefs become plain
  treble and bass, so the guitar's octave clef goes. Performance notes now carry their `source` score note, which
  is how a played note's hand reaches the written note (its first playing decides, for repeats). Highlighting
  still comes from Verovio's own timing, so it works unchanged. Exports keep the file's own layout.

- **👐 I play (4 Nov 2026) is a shortcut onto the lanes' own hide and mute, not a setting of its own.** Dewi: pick
  the hand you play and the app plays the other. 🖐️ Right mutes every lane whose role is right (still drawn, so you
  follow it) and unmutes the left, 🤚 Left the other way round, 👐 Both mutes both, 🎧 Nothing unmutes both (the old
  default, for listening). It also un-hides the two hands and leaves lanes with no hand role alone. The choice is
  read back from the lanes (`hand-choice.ts`, `handChoiceOf`), so the buttons and the 👁 and 🔊 of each hand can never
  disagree: change one of those by hand and the row says ⚙️ Custom. Because it lives in the existing `hidden`/`muted`
  and `handHidden`/`handMuted` lists, it is remembered per file with them and By part and By hand keep their own,
  and no preference was added. It shows only where some lane has a hand role (a piano score's RH and LH, or the split
  hands), and is absent for single-staff guitar parts.

## Consequences

- Any guitar piece opened for piano gets playable hands without editing the file; hands can be practised
  separately by muting or hiding one.
- The split is a heuristic: it can choose a fingering a pianist would not. Until 12 Dec 2026 nothing let you move one
  note to the other hand; [ADR 0050](0050-other-hand.md) does, as pins the beam search keeps fixed while it splits the
  notes around them.
- Drawings on the notation stay on their bars in either view, but a mark's height is measured from the top staff
  line, so a mark drawn in one view can sit at a different height relative to the notes in the other.
- The grand staff needs a MuseScore file (we hold its engraving); a MusicXML file keeps its own staves.
