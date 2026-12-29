---
title: Architecture decision records
updated: 2026-12-28
---

# ADRs

| #                                                           | Decision                                                                                   | Status             |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------ |
| [0001](0001-data-in-a-private-github-repo.md)               | Data in a private GitHub repo, via a clone on the Pi                                       | accepted           |
| [0002](0002-batched-autosave-commits.md)                    | Autosave now, commit in batches, push with backoff                                         | accepted           |
| [0003](0003-annotations-as-vector-json.md)                  | Annotations as vector JSON in PDF points                                                   | accepted           |
| [0004](0004-stack.md)                                       | pnpm workspace, strict TS, React + Vite, Hono                                              | accepted           |
| [0005](0005-ci-cd-to-the-pi.md)                             | Multi-arch GHCR image; forced-command SSH deploy                                           | accepted           |
| [0006](0006-google-gate-is-the-auth.md)                     | The Google gate is the only auth                                                           | accepted           |
| [0007](0007-native-pitch-preserving-playback.md)            | Native pitch-preserving playback for the looper                                            | accepted           |
| [0008](0008-pdfjs-legacy-build.md)                          | pdf.js legacy build, lazily loaded                                                         | accepted           |
| [0009](0009-resume-state-per-browser.md)                    | Resume state per browser (localStorage)                                                    | superseded by 0010 |
| [0010](0010-resume-state-on-the-server.md)                  | Resume state on the server, git-ignored, newest-wins merge                                 | accepted           |
| [0011](0011-import-pdf-annotations-as-drawings.md)          | A PDF's own marks become movable app drawings, once                                        | accepted           |
| [0013](0013-where-preferences-live.md)                      | Metronome settings in git; zoom, layout and sort in resume state                           | accepted           |
| [0014](0014-play-along-own-parser.md)                       | Play-along: own score and MIDI readers, MuseScore's repeat tests as oracle, sampled piano  | accepted           |
| [0015](0015-notation-with-verovio.md)                       | Notation with Verovio, fed MusicXML, following our own play order                          | accepted           |
| [0016](0016-drawing-on-the-notation-by-bar.md)              | Drawing on the notation: the PDF's tools, marks pinned to bars, one notation zoom          | accepted           |
| [0017](0017-every-ui-string-in-strings-ts-with-an-emoji.md) | Every UI string in strings.ts; visible text starts with an emoji, checked by a test        | accepted           |
| [0018](0018-piano-hands-for-guitar-scores.md)               | Piano hands for guitar scores: an automatic split, By part / By hand                       | accepted           |
| [0019](0019-people-behind-the-gate.md)                      | People: the gate's email says who; place, settings, log and bests per person               | accepted           |
| [0021](0021-fingering.md)                                   | Fingering read from the file and shown in red; a File check says what a file is for        | accepted           |
| [0022](0022-drum-beats.md)                                  | Drum beats instead of the click: pure grooves, synthesised voices, one meter rule          | accepted           |
| [0026](0026-find-a-score.md)                                | Find a score: free sources searched from New piece, File check, licence kept               | accepted           |
| [0028](0028-piece-sources-and-ratings.md)                   | Every piece can say where it came from: an editable link and a rating typed once           | accepted           |
| [0025](0025-practise-today.md)                              | Practise today: a ranked list on the Library from recorded facts, per person               | accepted           |
| [0020](0020-one-shortcut-table.md)                          | One shortcut table; Space plays whatever is on screen, M runs the metronome                | accepted           |
| [0012](0012-library-sort-facts.md)                          | Library sorts read recorded facts (edited, opened, pinned)                                 | accepted           |
| [0023](0023-chord-names.md)                                 | Chord names over the left hand: bar windows, exact templates, slash chords                 | accepted           |
| [0024](0024-wait-for-me.md)                                 | Wait for me: stop at your notes until played; MIDI, screen, computer keys, microphone      | accepted           |
| [0030](0030-drawing-saves-send-changes.md)                  | Drawing saves send what changed, applied to what the server holds                          | accepted           |
| [0029](0029-hands-over-the-keyboard.md)                     | Two see-through hands over the keyboard, driven by the fingering the notes already show    | accepted           |
| [0027](0027-drawing-on-the-falling-notes.md)                | Drawing on the falling notes: pinned to a written pitch and a bar, falling with it         | accepted           |
| [0032](0032-pass-records-and-wrap-plan.md)                  | Pass records from both judged modes, and a plan made at each loop wrap                     | accepted           |
| [0031](0031-static-hosting-and-google-drive-storage.md)     | Static hosting on GitHub Pages with browser (IndexedDB) and Google Drive storage           | accepted           |
| [0033](0033-takes-are-not-saved.md)                         | A take is kept in memory only: one per file, lost on reload                                | accepted           |
| [0034](0034-loop-ribbons.md)                                | Loop ribbons: looped stretches under the bar strip, a count per whole round                | accepted           |
| [0035](0035-self-check.md)                                  | Self-check: tap when it went wrong, a third judged mode for no-keyboard playing            | accepted           |
| [0036](0036-record-myself.md)                               | Record myself: a take from the microphone that opens in the looper, kept as a WAV track    | accepted           |
| [0037](0037-rhythm-variations.md)                           | Rhythm variations: a time-warp over the played notes inside each beat, bars stay written   | accepted           |
| [0038](0038-pdf-hard-spots.md)                              | PDF hard spots: a bookmark with a target tempo that feeds Practise today                   | accepted           |
| [0039](0039-timed-practise-session.md)                      | Timed Practise today session: chimes when time is up, waits, never jumps mid-pass          | accepted           |
| [0040](0040-cold-first-try.md)                              | Cold first try: the first whole pass of each day on a hard bit, kept beside the best       | accepted           |
| [0041](0041-one-item-at-a-time-saves.md)                    | One item at a time: a setlist entry or a loop is saved as that change, not the whole list  | accepted           |
| [0042](0042-count-in-before-record-myself.md)               | Count-in before Record myself: one bar of clicks at the metronome's tempo, then the take   | accepted           |
| [0043](0043-tuner-drone.md)                                 | Tuner drone: a string's pitch held as a soft tone, from the string buttons                 | accepted           |
| [0044](0044-tempo-ladder-for-hard-spots.md)                 | Tempo ladder: a hard spot's metronome climbs from under the best to the target             | accepted           |
| [0045](0045-warm-up-first.md)                               | Warm-up first: pieces tagged warm-up lead Practise today and the timed session             | accepted           |
| [0046](0046-interleaved-rounds.md)                          | Interleaved rounds: a timed session walks its list twice at half the time                  | accepted           |
| [0047](0047-next-time-notes.md)                             | Next-time notes: one short line per item, kept until it is next finished in a session      | accepted           |
| [0048](0048-tempo-history.md)                               | Tempo history: a log line for each new best, charted per day from the chip                 | accepted           |
| [0049](0049-turn-by-bars.md)                                | Turn by bars: the metronome's bar count turns the PDF page, bars set per page              | accepted           |
| [0050](0050-other-hand.md)                                  | Other hand: a picked note or its chord moved to the other hand, kept per piece             | accepted           |
| [0051](0051-changes-reach-main-through-pull-requests.md)    | Changes reach main through pull requests; a ruleset, the gate and pr-quality guard it      | accepted           |
| [0052](0052-coderabbit-reviews-every-pull-request.md)       | An agent reviews every pull request, by the rules all of Dewi's repositories share         | accepted           |
| [0053](0053-build-hash-colour-coded-in-the-header.md)       | The header names the build: its short hash colour-coded per character, readable in a photo | accepted           |
| [0055](0055-distraction-free-mode.md)                       | Distraction-free: the existing controls float over the music and hide; Esc leaves          | accepted           |
| [0056](0056-guitar-fretboard.md)                            | Guitar fretboard: the file's positions in red, the app's own in grey, the capo as hinted   | accepted           |
| [0057](0057-a-stale-save-is-refused.md)                     | A stale save is refused and the person chooses; a hard bit is checked by its bar numbers   | accepted           |
| [0058](0058-english-and-taiwanese-mandarin.md)              | English and Taiwanese Mandarin, switched live in the header and kept for each person       | accepted           |
| [0059](0059-phone-tablet-and-laptop-are-one-app.md)         | Phone, tablet and laptop are one app: one layout rule, a tools sheet, one rule who draws   | accepted           |
| [0060](0060-installed-app-and-service-worker.md)            | The installed app: a service worker keeps the app's own files, never a sign-in page        | accepted           |
| [0061](0061-folders-and-version-notes.md)                   | Folders are a text on a piece, versions carry notes and checks, GitHub commits are pulled  | accepted           |
| [0062](0062-the-app-plays-every-version-live.md)            | The app plays every version itself, like a person; asks which one; says the key in words   | accepted           |
| [0063](0063-recording-a-problem.md)                         | A recording of a sound problem goes from the phone to the agent, with no sound in it       | accepted           |

Format: `NNNN-title.md` with frontmatter (`status`, `date`, `updated`). Change a decision by updating
its ADR; reverse one by marking it `superseded by NNNN` and writing the new one, in the same commit as
the code.
