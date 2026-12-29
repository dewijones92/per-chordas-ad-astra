---
title: Architecture
updated: 2026-12-29
---

# Architecture

```
Pi mode (default):
browser (React SPA) ──/api──▶ nginx_dewi (Google gate) ──▶ app container (Hono)
                                                              │ DataRepo → CoreRepo (NodeFileStore)
                                                              │ SyncEngine: git add/commit/push
                                                              ▼
                                         /var/lib/per-chordas-ad-astra/data (clone)
                                                              │ deploy key, ssh
                                                              ▼
                                         github.com/dewijones92/per-chordas-ad-astra-data (private)

Static mode (GitHub Pages, ADR 0031):
browser (React SPA) ──▶ CoreRepo ──▶ IndexedDbFileStore (default)
                                └──▶ GoogleDriveFileStore (Drive REST v3, Per Chordas Ad Astra/)
                                          ▲ hourly pass, renewed quietly from a sealed key by
                                          apps/drive-auth (Cloudflare Worker, stores nothing; decision 11)
```

## Where each fact lives (DRY)

| Fact                                                         | Only place                                                                      |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Shape of every data file and API body                        | `packages/shared/src/schemas.ts`                                                |
| Sync status shape                                            | `packages/shared/src/sync.ts`                                                   |
| Slug and file-name rules                                     | `packages/shared/src/slug.ts`                                                   |
| Upload size caps                                             | `packages/shared/src/schemas.ts` (`MAX_SCORE_BYTES`, `MAX_TRACK_BYTES`)         |
| Server configuration and defaults                            | `apps/server/src/config.ts`                                                     |
| Node major version                                           | `.nvmrc` (preflight checks the Dockerfile)                                      |
| Test PDFs and tones                                          | `packages/fixtures`                                                             |
| Test scores (MuseScore 2/3/4, MusicXML)                      | `packages/fixtures/src/music.ts` (one spec, every encoding)                     |
| Test MIDI files                                              | `packages/fixtures/src/midi.ts` (`makeMidi`, an independent writer of the spec) |
| Score model (measures, notes, repeats)                       | `apps/web/src/music/model.ts`                                                   |
| Guitar tunings (tuner and fretboard)                         | `apps/web/src/tuner/notes.ts`                                                   |
| Play-along prefs, speed limits, views                        | `packages/shared/src/prefs.ts`                                                  |
| Count-in beat maths (Play-along and Record myself)           | `apps/web/src/metronome/count-in.ts` (ADR 0042)                                 |
| Loop ribbons: span key, count shape, per-span merge          | `packages/shared/src/looped.ts` (ADR 0034)                                      |
| Practise-today warm-up tag rule (ADR 0045)                   | `packages/shared/src/today.ts` (`isWarmUp`)                                     |
| Which piece a Practise-today item key belongs to             | `packages/shared/src/resume.ts` (`todayKeyIsPiece`, ADR 0047)                   |
| Where a piece came from: site names, link and number parsing | `packages/shared/src/source.ts` (ADR 0028)                                      |
| Piano samples and their licence                              | `apps/web/public/piano/manifest.json` (built by `tools/build-piano-samples.sh`) |
| How loud each piano sample is, and the room                  | `apps/web/public/piano/levels.json` and `room.wav` (ADR 0062)                   |
| What a performance file holds                                | `packages/shared/src/performance-file.ts` (ADR 0062)                            |
| Annotation tool sizes, colours, keys                         | `apps/web/src/annotate/tools.ts`                                                |
| Design tokens                                                | `apps/web/src/styles/global.css` `:root`                                        |
| Every word on screen, English and Mandarin                   | `apps/web/src/strings/` (read through `apps/web/src/strings.ts`, ADR 0058)      |
| The languages there are                                      | `packages/shared/src/prefs.ts` (`Language`)                                     |
| Phone, tablet or laptop, and the widths that decide it       | `apps/web/src/ui/layout.ts` (ADR 0059)                                          |
| Who draws: mouse, pen or finger                              | `apps/web/src/annotate/who-draws.ts` (ADR 0059)                                 |
| What the service worker answers and keeps                    | `apps/web/src/pwa/worker-rules.ts` (ADR 0060)                                   |
| The star of the app, in the header and in every icon         | `apps/web/public/favicon.svg` (icons built by `tools/build-icons.mjs`)          |
| The folder tree, worked out from the pieces (ADR 0061)       | `packages/shared/src/folders.ts`                                                |
| The key a version is in, and the words for it (ADR 0062)     | `apps/web/src/music/key-story.ts`                                               |
| Which check of a version is shown first (ADR 0061)           | `apps/web/src/piece/version-checks.ts`                                          |
| Shape and limits of a recorded sound problem (ADR 0063)      | `packages/shared/src/problem-report.ts`                                         |
| What is taken out of a log line before it is sent (ADR 0063) | `packages/shared/src/problem-text.ts`                                           |
| Which sounds are open, and which players sound               | `apps/web/src/sound/open-sounds.ts`                                             |

## Server

- `config.ts`: zod-validated environment.
- `store/git.ts`: `execFile` wrapper (no shell), SSH key and pinned known_hosts through `GIT_SSH_COMMAND`; 120 s per
  command, 15 minutes for a push.
- `store/sync-engine.ts`: one serial queue of git operations; phases `clean → dirty → committing →
pushing → clean | push-failed`. It also asks GitHub for commits made elsewhere, on a timer and when the library is
  opened, and only when nothing is waiting here (ADR 0061).
- `store/data-repo.ts` (a thin wrapper over `CoreRepo` in `packages/shared`): domain operations with per-key locks, each
  taking the repo gate's write once and never nested (a second write inside the first deadlocks against a waiting
  commit); each mutation calls `markDirty(description)`. A save of notes, tags, the target tempo or the setlists names the
  version it started from (`packages/shared/src/versions.ts`) and is refused with `409` inside that lock when the stored
  one is newer (ADR 0057).
- `find/`: Find a score (ADR 0026). `mutopia.ts` and `commons.ts` normalise each site's answer (pure), `polite-fetch.ts` is
  the only code that fetches (origin list, spacing, size caps), `service.ts` searches, previews and imports through
  `DataRepo`, `ttl-cache.ts` remembers answers; `create.ts` wires the origins from `FIND_*` settings.
- `reports/report-sink.ts`: hands a recording of a sound problem to Totum's report box on the Pi (ADR 0063).
- `app.ts`: `/healthz` (open), trusted-network guard, `/api/*`, SPA with immutable hashed assets. `http/serve-file.ts`
  serves uploaded files with byte ranges, `nosniff` and a CSP `sandbox` (ADR 0006).

## Web

- `api/client.ts`: fetch wrapper that parses every response with the shared schemas, and tracks saves
  for the status pill.
- `strings.ts` holds the words in use as live bindings and swaps them on `setLanguage`; `App` subscribes and renders again without
  mounting anything. Text that outlives a render is a `Said` (`ui/said.ts`), and messages that come in English go through
  `units.message` or a strings function, which translate them in Mandarin only (ADR 0058).
- `ui/layout.ts` decides phone, tablet or laptop and puts it on `<html data-layout>`; stylesheets and `useLayout()` read it. On a small
  screen `PiecePage` puts the same parts in other slots: the side panel is a sheet (`piece/use-tools-sheet.ts`) and
  `PlayAlong` sends its play button to the bar at the bottom (ADR 0059).
- `pwa/`: `sw.ts` (wiring only) starts `app-worker.ts`, whose rules are in `worker-rules.ts` (pure); `register.ts`, `new-version.ts` and
  `install-app.ts` are the page's side. `sw.ts` shares no module with the page; the build stops if it does (ADR 0060).
- `sound/open-sounds.ts` opens every `AudioContext` and knows every player that sounds. `problem/` measures them while a sound problem is
  recorded, keeps the console's last lines, and keeps a report until it is sent (ADR 0063).
- `library/`: `folder-route.ts` turns a folder into an address and back, `Folders.tsx` draws the folder cards and the way back
  (ADR 0061).
- `piece/ChooseVersion.tsx`: the question at `/piece/:id/versions`, with a way to carry on and `KeySwitch.tsx`. It and the piece's own
  Play-along section show the same `VersionCards.tsx`: a card for each music file, with its edit form (`VersionForm.tsx`), its key
  (`music/KeyLine.tsx`) and 🎧 Listen (`VersionListen.tsx`, ADR 0062).
- `library/FindScore.tsx`: the 🔍 Find a score panel in the New piece dialog; `find-view.ts` holds its pure text.
- `piece/ladder.ts` (pure) builds a hard spot's tempo-ladder settings on the speed trainer; `piece/SpotLadder.tsx`
  is its control and `MetronomeProvider` runs it as an unsaved override (ADR 0044).
- `piece/SourceLine.tsx`: the 🔗 source link, rating and its edit form in the piece header (ADR 0028).
- `score/`: `pdf.ts` (lazy legacy pdf.js), `ScoreViewer` (layouts, page turning, text editor),
  `PageView` (lazy canvas render per page plus the annotation layer), `turn.ts` (pure),
  `pdf-marks.ts` (converts a PDF's own annotations into drawings, ADR 0011).
- `annotate/`: `AnnotationLayer` (pointer input → items), `history.ts` (pure reducer, coalesced
  groups), `geometry.ts` (hit-testing, paths), `use-annotations.ts` (load and autosave),
  `use-pdf-marks.ts` (one-time import of a PDF's marks on first open).
- `metronome/`: `scheduler.ts` (pure), `engine.ts` (Web Audio), `MetronomeProvider` (app-wide), `count-in.ts` (pure
  count-in maths shared by Play-along and Record myself; the engine plays a count-in on the app-wide audio context).
- `drums/`: `grooves.ts` (pure patterns and the tick-to-hits function), `voices.ts` (synthesised drum sounds); used by the
  metronome and the play-along (ADR 0022).
- `music/`: Play-along (ADR 0014). `load.ts` unzips and picks the reader (`MThd` means MIDI); `mscx.ts` (MuseScore 2–4),
  `musicxml.ts` and `midi.ts` (Standard MIDI Files) fill one `ScoreModel`; `unroll.ts` decides the bar order; `performance.ts` turns it into
  notes in seconds; `transport.ts` (pure) schedules against the audio clock; `player.ts` plays the
  Salamander samples; `falling.ts` draws the notes and keyboard; `PlayAlong.tsx` and `BarStrip.tsx` are
  the panel. The piano (ADR 0062): `piano-samples.ts` loads it, `piano-graph.ts` sounds one key, `sound-desk.ts` sets level and limiter,
  `strikes.ts` (pure) decides lengths and which note gives way. `like-a-person.ts` chooses how the notes are played: `match-performance.ts`
  pairs them with a performance file, `human-touch.ts` works it out, and neither changes a written time. `listen.ts` plays a version for its
  card, and `one-at-a-time.ts` is the one place that knows what is sounding, so the play-along and the looper can stop it. Loop ribbons (ADR 0034): `loop-ribbons.ts` (pure: written identity, crediting a round, lane packing, hit
  tests) feeds the ribbon row `BarStrip.tsx` draws under the bar cells. Rhythm variations (ADR 0037):
  `rhythm-variation.ts` (pure, cached per performance) re-times pairs of equal notes inside a beat and returns a
  performance sharing the written bars, clicks and length; `PlayAlong.tsx` feeds it to everything that reads notes and
  `PianoPlayer.setNotes` swaps it into the running transport. Wait for me (ADR 0024): `wait-for-me.ts` (pure targets and session), `key-input.ts` (the one seam),
  `midi-input.ts`, `computer-keys.ts`/`computer-key-input.ts`, `use-wait-for-me.ts`, `WaitForMePanel.tsx`;
  `transport.ts` can hold at a limit and `player.ts` takes a gate and plays live keys. Notation (ADR 0015): `to-musicxml.ts` converts MuseScore to MusicXML, `notation.worker.ts`
  runs Verovio, `Notation.tsx` shows it and colours what is playing; `keys.ts` `intervalFor` keeps
  Verovio's key the same as ours.
  Fretboard (ADR 0056): `fretboard.ts` (pure) finds a string and fret for every note once per piece and key, `frame-feed.ts` passes
  on the notes `falling.ts` has just lit, and `Fretboard.tsx` draws them with `fretboard-draw.ts`.
  Hard bits (ADR 0057): `place-hard-bits.ts` (pure) checks a saved bit's place against the bar numbers it names.
  Drawing on the falling notes (ADR 0027): `falling-marks.ts` (pure) turns a mark's written pitch and bar fraction into
  screen places and back, `FallingMarks.tsx` hosts the shared `AnnotationLayer` over the canvas; saved apart from the
  stave's drawings as `annotations/<file>.falling.json`.
- `tuner/`, `looper/`, `practice/`, `library/`, `sync/`. `tuner/drone.ts` is the tuner drone's voice (ADR 0043),
  played by `MetronomeEngine.setDrone` on the app-wide audio context; `tuner/microphone.ts` is the one place a microphone is
  opened (tuner, Wait for me and the looper's Record myself, ADR 0036); `looper/recording-audio.ts` (pure) turns a
  recording into a WAV, `looper/mic-recording.ts` wraps `MediaRecorder`, `looper/use-recorder.ts` is the state machine.
