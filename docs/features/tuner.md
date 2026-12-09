---
title: Tuner
status: shipped
updated: 2026-12-09
---

# Tuner

- The microphone, with echo cancellation, noise suppression and auto gain off, feeds an AnalyserNode
  (4096 samples) and pitchy's McLeod pitch method. Readings below clarity 0.9 are ignored, and the
  median of the last five steadies the needle.
- It waits for two full analyser windows after starting: the first frames contain silence and read
  ~6 cents off.
- Shows note, octave, cents and Hz, plus the nearest string of the chosen tuning (Standard, Drop D, half
  step down, DADGAD, Open G, Open D) and an adjustable A4.
- The microphone, the analyser, pitchy, the warm-up and the guard that releases a microphone that opens
  after the tuner was stopped live in one place, `tuner/pitch-stream.ts`, and are shared with the
  Microphone source in Wait for me (4 Dec 2026, [ADR 0024](../adr/0024-wait-for-me.md)). The tuner keeps
  its own smoothing and its double-click guard on top of it, and its behaviour is unchanged apart from two
  small points: a microphone request that is refused after the tuner was stopped no longer shows an
  error, and a browser with no microphone support shows the unavailable message instead of throwing.
- Since 9 Dec 2026 ([ADR 0036](../adr/0036-record-myself.md)) the microphone request itself (the raw constraints and
  the release-if-closed guard) is `tuner/microphone.ts`, which `pitch-stream.ts` and the looper's Record myself both use.

Files: `apps/web/src/tuner/*` (`microphone.ts` is the shared microphone access, `pitch-stream.ts` the shared pitch
pipeline, `use-tuner.ts` the tuner hook).
Tests: `test/tuner.test.ts`, `test/use-tuner.test.ts`, `test/pitch-stream.test.ts`, `test/microphone.test.ts`,
`e2e/tools.spec.ts` (fake mic playing 110 Hz).
