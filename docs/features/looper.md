---
title: Slow-down looper
status: shipped
updated: 2026-12-24
---

# Slow-down looper

- Upload backing tracks (MP3, M4A, OGG, WAV, FLAC; up to 50 MB) per piece. The file's first bytes must be what its
  name says (`ID3` or an MPEG frame sync for MP3, `ftyp` at byte 4 for M4A, `OggS`, `RIFF…WAVE`, `fLaC`), as scores and
  music files are checked, so a web page or an empty file called `.mp3` is refused with
  `That .mp3 file is not an MP3 audio file` (422) and nothing is stored (11 Dec 2026). An MP3 that starts with junk or
  padding before its first frame is refused too; re-save it from an audio editor.
- **A track that cannot be used says so** (11 Dec 2026): a track the server cannot send, a file the browser cannot
  decode, an error from the audio element and a `play()` the browser refuses each show a red `❌` line under the
  controls (`looper-track-error`) with the reason, instead of a waveform that says it is loading for ever or a Play
  button that does nothing. The waveform's loading hint goes away when the decode failed. A play that works clears a
  refused-play message; changing source clears them all.
- Speeds 50–125% with pitch preserved by the browser ([ADR 0007](../adr/0007-native-pitch-preserving-playback.md)).
- A waveform (decoded once, 480 peaks): click to seek, drag to select a loop. Or press **A** then **B**
  while playing. Loops wrap on the next animation frame. **🔁 Loop** (the same switch as Play-along's) turns
  looping off and on without losing the loop; it is remembered with the looper's place, and setting or
  choosing a loop switches it back on.
- Save loops by name with their speed into `loops.json`, **one loop at a time**: `POST /api/pieces/:id/loops/:track`
  (body one loop) adds it, or replaces the loop with the same id, and `DELETE /api/pieces/:id/loops/:track/:loop`
  removes it, so a save can never wipe another track's loops or another device's loops on the same track (11 Dec
  2026, ADR [0041](../adr/0041-one-item-at-a-time-saves.md); it was one whole track list before). A loop that does not
  end after it starts, or is on a track the piece does not have, is refused (422). Save is disabled until the saved
  loops have loaded. Removing a track removes its loops, and the question before it says how
  many (24 Dec 2026).
- A loop that ends at the very end of the track keeps looping (the `ended` event wraps it).
- The server serves byte ranges, so seeking works.

## Record myself (9 Dec 2026, [ADR 0036](../adr/0036-record-myself.md))

- **🎙️ Record myself** in the looper's side panel records from the microphone (the tuner's microphone access, raw
  constraints). While it runs the panel shows the elapsed time and a stop button; a refused or missing microphone, a
  browser that cannot record, or a take with nothing in it shows a ❌ with the reason.
- **A one-bar count-in comes first** (12 Dec 2026, [ADR 0042](../adr/0042-count-in-before-record-myself.md)): pressing
  Record plays one bar of clicks at the metronome's tempo and beats per bar (the accent, then beat clicks; a one-beat bar
  counts two), the Record button reads `🥁 1…`, `🥁 2…` and so on, and the microphone opens when the bar is over, so
  there is no click in the take. Pressing the button during the count-in cancels it and records nothing; leaving the
  piece cancels it too; audio that cannot play shows a ❌ and records nothing. The beat maths is shared with Play-along
  (`metronome/count-in.ts`) and the clicks come from the app-wide metronome engine. There is no switch to skip it.
- When stopped, the take opens in the looper as **Your recording**: waveform, seeking, 50–125% speed with pitch kept, and
  an A-B loop all work on it. With backing tracks on the piece a source selector switches between them and the take;
  with none, the controls replace the empty message. Each source keeps its own loop.
- It lives in memory only (a Blob behind an object URL). **Keep as a track** uploads it through the ordinary track
  upload as `My recording <date> <time>.wav`, after which it is a normal track. Leaving the piece, reloading, **Discard**
  or a new recording throws an unkept take away; the recording's tooltip says so. One recording at a time.
- **A timed Practise today session's Next asks first** (11 Dec 2026, ADR 0036 decision 3, ADR 0039 decision 13) when a
  take is recording or has not been kept, and stays on the item on no. Leaving the piece any other way still throws the
  take away with no dialog.
- Saved loops need a track, so **Save loop** is disabled for an unkept take until it is kept. **Keep as a track** carries
  the take's A-B loop and playhead over (11 Dec 2026): the new track opens with that loop, where the take was, and the
  loop is saved on it as `Loop 1` at the current speed; with no loop marked only the playhead moves.
- The take is converted to 16-bit mono 32 kHz WAV before playback (the browser's WebM has no duration or seek index),
  so a kept take is about 64 KB a second and recording stops by itself at 13 minutes (the 50 MB track limit). A
  background tab throttles the timer that shows the countdown (Chrome can run it once a minute), so the limit is also
  checked on every recorded chunk, which the recorder delivers every second even in a background tab; one function
  decides "over the limit" for both (11 Dec 2026).
- No keyboard shortcut: a button only.
- Not the same as Play-along's **⏺️ Record** / **🎧 My take**, which records key presses (ADR 0033).

Files: `apps/web/src/looper/*` (`RecordingControls.tsx`, `use-recorder.ts`, `mic-recording.ts`, `recording-audio.ts`),
`apps/web/src/tuner/microphone.ts` (shared microphone access), `apps/web/src/metronome/count-in.ts` (the count-in maths,
shared with Play-along) and `engine.ts` (`countIn`), `apps/server/src/http/serve-file.ts`.
Tests: `test/looper.test.ts`, `test/recording-audio.test.ts`, `test/use-recorder.test.tsx`, `test/recording-controls.test.tsx`, `test/count-in.test.ts`, `test/mic-recording.test.ts`, `test/microphone.test.ts`,
`apps/server/test/http.test.ts`, `e2e/practice.spec.ts`, `e2e/record-myself.spec.ts`.
