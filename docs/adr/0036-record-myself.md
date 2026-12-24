---
title: Record myself, a take from the microphone that opens in the looper
status: accepted
date: 2026-12-09
updated: 2026-12-24
---

# 0036 · Record myself, a take from the microphone that opens in the looper

## Context

Dewi plays an acoustic guitar and wants to hear himself back: record a stretch, play it slowed down, loop one bar of
it. The looper already does playback, slow-down (ADR 0007) and A-B loops for a backing track, so the missing part is
getting a recording into it. This is not Play-along's MIDI take (ADR 0033, "⏺️ Record" and "🎧 My take"), which records
key presses; this records sound.

## Decision

1. **A "Record myself" control in the looper's side panel.** It sits under the loop controls, so nothing appears or
   vanishes above the score. It shows what is happening (starting, recording with the elapsed time and a clear stop,
   preparing) and ends in a visible result: the recording ready, or a ❌ with the reason (microphone refused or
   missing, nothing heard, the browser cannot record).
2. **It opens in the looper as another source.** When recording stops the take becomes the looper's audio, with the
   waveform, seeking, speed and an A-B loop. A piece with backing tracks gets a source selector (tracks and "Your
   recording"); a piece with none shows the controls in place of the empty message.
3. **In memory until kept.** An unkept recording is a Blob behind an object URL for the page session. "Keep as a track"
   uploads it through the ordinary track upload (`api.uploadTrack`), after which it is an ordinary track (loops can be
   saved on it, it lists everywhere tracks list). Leaving the piece or reloading discards an unkept recording; a tooltip
   on the recording says so and there is no confirmation dialog, **with one exception (11 Dec 2026, Dewi: "sensible
   decisions"): a timed Practise today session's Next asks first** (`window.confirm`,
   `strings.session.unkeptTakeConfirm`) when a take is recording, being prepared, or finished and not kept, and stays on
   the item if the answer is no. The reason is where Next is pressed: on a card away from the recorder, where nothing
   says a take is about to go, and a take is the one thing that Next loses for good (a piece's other work is saved).
   The recorder tells the session through the session bridge (`unkeptTake`, the same app-level channel Play-along uses),
   so nothing is drilled through the app. Next on the last item and End open no page, so the take stays in the looper
   and there is nothing to ask (checked again 24 Dec 2026). Leaving the piece any other way (the back link, a typed
   address, a reload) keeps the behaviour above, with no dialog.

   **Keeping carries the take's place over (11 Dec 2026).** Keeping used to clear the A-B loop marked on the take and
   open the new track at the start, so the stretch being practised was lost at the moment it was kept. When the take is
   the source on screen, the new track now opens with the same loop, at the playhead the take had, and the loop is
   saved on the new track through the per-loop route (ADR 0041), named `Loop 1` at the speed the looper was at. If
   no loop was marked only the playhead is carried; if the take was not the source on screen (another source was
   chosen while it uploaded) the new track opens as before, at the start with no loop. A failed save of that loop shows
   the looper's usual `❌` line and the loop is still set, only unsaved. This is an interpretation of "carry the loop
   and position over"; saving the loop is the part that was not asked for by name.

4. **One at a time.** Recording is refused while one is running; a new recording replaces an unkept one only once it has
   finished successfully, so a refused microphone loses nothing.
5. **Saved as WAV, not as the browser's format.** `MediaRecorder` writes WebM or MP4 with no duration or seek index
   (WebM reports an infinite duration), which breaks the looper's waveform, seeking and loops, and the server's track
   types are MP3, M4A, OGG, WAV and FLAC. The recording is decoded with the Web Audio API and written as 16-bit mono
   PCM at 32 kHz (`recording-audio.ts`), a type the server, the file-name rules and byte-range serving already accept, so
   no server or shared change was needed. The cost is size in the data repo: about 64 KB a second, so a ten-minute take
   is about 38 MB. Recording therefore stops itself at 13 minutes and says so, so that a kept take is never refused
   for the 50 MB track limit. The limit is judged by one function (`isOverRecordingLimit`) from two places: the 250 ms
   timer that drives the visible countdown, and every chunk the recorder delivers (`start(1000)`, a chunk a second even
   in a background tab, where Chrome can throttle the timer to once a minute and a recording would run past the limit
   that exists so a kept take is never refused; 11 Dec 2026). Adding WebM as a track type would need the server's type lists, the file-name rule and the
   content types extended, and a duration fix-up for the seek index; not done.
6. **The file is named by the time.** `My recording 2026-12-09 14-05.wav`, stored as `my-recording-2026-12-09-14-05.wav`
   by the usual file-name rules (a clash gets the usual `-2`). The track's name is the name without its extension.
7. **The microphone is the tuner's.** The request, its raw constraints (echo cancellation, noise suppression and
   automatic gain off) and the guard that releases a microphone which opens after it was closed moved from
   `tuner/pitch-stream.ts` into `tuner/microphone.ts`, used by both. The tuner's behaviour and log lines are unchanged.
8. **Button only, no shortcut.** The letters the shortcut table (ADR 0020) leaves unbound are the computer-keyboard
   piano, the drawing tools and the finger keys, and a recording started by a stray key press would open the
   microphone, so the control is a button. A key can be added to the table later if Dewi wants one.
9. **Nothing per person.** An unkept recording is not stored anywhere shared, and a kept one is an ordinary piece file.

## Consequences

- Loops cannot be saved on an unkept recording, since `loops.json` is keyed by track; the Save loop button is disabled
  with a tooltip saying to keep it first. The loop window itself works, and each source keeps its own: switching to a
  track and back clears the recording's loop, not the track's. Keeping the recording moves its loop to the new track
  and saves it there (decision 3).
- The browser's own recorder decides the codec it records in. The WAV conversion needs `decodeAudioData` to accept it,
  which every browser that has `MediaRecorder` does.
- Decoded audio is held in memory while converting: a 13 minute take is about 100 MB of 48 kHz floats for a moment.

## Update, 12 Dec 2026: a bar of clicks comes first

Decision 1's states gained a first one: pressing Record counts one bar in at the metronome's tempo (`counting`, the button
reading `🥁 n…` and cancelling), and the microphone opens when the bar is over. See
[ADR 0042](0042-count-in-before-record-myself.md). Decision 3's "unkept take" does not include a count-in: nothing has
been recorded yet.
