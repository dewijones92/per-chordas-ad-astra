---
title: Tuner drone, a string's pitch held as a soft tone
status: accepted
date: 2026-12-12
updated: 2026-12-12
---

# 0043 · Tuner drone

## Context

The tuner listens and shows how far a played string is from its note. Tuning by ear, or tuning with a guitar that is too
quiet for the microphone, needs the opposite: the note to match. Dewi asked for the string buttons to hold their pitch.
This was decided by Claude under Dewi's standing instruction (12 Dec 2026) to use sensible defaults; each choice below
is Claude's, not Dewi's.

## Decision

1. **The string buttons are the drone buttons.** Each string of the chosen tuning (the `<span>` chips under the
   tuner, now `<button type="button" data-testid="tuner-string" data-note>`) holds that string's pitch as a soft
   triangle tone (the same waveform as the metronome's click) while it is pressed, shown with `aria-pressed`. Tapping it
   again lets go. Tapping another string switches: the old tone fades out as the new one fades in. Nothing else starts
   or stops a drone, and no shortcut was added (ADR 0020; the keys stay with the metronome).
2. **The pitch is the tuner's own.** `droneHz(tuning, index, a4)` in `tuner/notes.ts` is `midiToHz` of that string in the
   chosen tuning at the A4 reference in the A4 box. While the reference is outside the 400 to 480 the box allows
   (`A4_MIN`, `A4_MAX`, now also the box's limits) there is no pitch, so a half-typed value neither sounds a wrong
   note nor starts one; a tap then does nothing, and a drone that is sounding is silenced and comes back when the
   box holds a valid value again. Changing the A4 box while a drone sounds retunes it; changing the tuning lets go.
3. **The tone comes from the app-wide audio context.** `MetronomeEngine.setDrone(hz | null)` plays it on the context the
   metronome, count-in and chime use, through `tuner/drone.ts` (`startDrone`), at the engine's volume times a soft level
   (0.18). The engine keeps one drone, and a request counter so a start that was overtaken by a later tap or a release
   while the context was unlocking never sounds. `MetronomeProvider` exposes it as `setDrone`; a running metronome is
   untouched.
4. **It never clicks.** The tone fades in over 80 ms from silence and fades out over 80 ms, the oscillator being stopped
   only after the fade, so neither a start nor a stop (nor a switch) is heard as a click.
5. **It stops when it should.** Leaving the tuner page (the panel unmounting) stops it, so a drone is never left
   sounding on a page with no button for it.
6. **Starting a drone stops the tuner listening.** The drone would be heard by the microphone and read as a note. Only
   the start does this: the tuner is not restarted by letting go, because starting to listen asks for the microphone
   and is the person's to do. Starting to listen while a drone sounds is not stopped (see below).
7. **A failure to sound is logged, not shown.** If the audio context cannot start, `dewidebug drone could not change` is
   logged and the button still shows pressed; there is no ✅ or ❌ line for a button that has no work to wait for.

## Consequences

- With a drone sounding and the tuner listening again the microphone hears the drone and the needle follows it. That
  is the person's choice to make; stopping the drone is one tap, and the tuner's guard is left alone.
- The strings are tap targets now: the hit highlight (`hit`, `ok`) from a played string still shows on the same
  buttons, and a pressed string takes a sun-yellow fill with the sticker shadow.
- The metronome engine now imports `tuner/drone.ts`, the way it imports the drums' voices.
