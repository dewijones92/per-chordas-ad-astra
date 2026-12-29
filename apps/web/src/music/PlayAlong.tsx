import {
  applyNoteEdits,
  bestFor,
  bitKey as bestKeyOf,
  coldFor,
  CLEAN_ACCURACY_STEP,
  CLEAN_MAX_ACCURACY,
  CLEAN_MAX_RUNS,
  CLEAN_MIN_ACCURACY,
  CLEAN_MIN_RUNS,
  CLEAN_MISSES,
  GROW_BYS,
  GROW_DIRS,
  clampLookAhead,
  MAX_TRANSPOSE,
  INSTRUMENTS,
  PLAY_ALONG_MAX_SPEED,
  PLAY_ALONG_MIN_SPEED,
  PLAY_ALONG_SPEED_STEP,
  PLAY_STYLES,
  RAMP_MAX_STEP,
  RAMP_MIN_STEP,
  RAMP_MODES,
  RHYTHM_VARIATIONS,
  RhythmVariation,
  newId,
  perBeatOf,
  playModeOf,
  countInOf,
  COUNT_IN_MAX_BEATS,
  GAP_MAX_BARS,
  GAP_MIN_BARS,
  roundSpeed,
  SHUFFLE_MAX_PASSES,
  SHUFFLE_MIN_PASSES,
  SOLE_USER,
  speedPercent,
  speedPercentExact,
  stepSpeed,
  stepLookAhead,
  withBest,
  withCold,
  type FingerText,
  type HardBit,
  type HardBitHand,
  type LoopRange,
  type LoopedSpans,
  type MusicRef,
  type NewPracticeSession,
  type PieceKey,
  type PlayAlongPrefs,
  type TroubleBars,
} from '@pcaa/shared';
import { createPortal } from 'react-dom';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { api } from '../api/client.ts';
import { NoteOverlaySaves } from './note-overlay-saves.ts';
import { DrawingStatus, DrawingStatusSlot } from '../annotate/DrawingStatus.tsx';
import { Toolbar } from '../annotate/Toolbar.tsx';
import { DistractionFreeNotice } from '../ui/DistractionFree.tsx';
import { fingerKeyOf, shortcutOf } from '../ui/shortcuts.ts';
import { useAnnotations } from '../annotate/use-annotations.ts';
import {
  claimDrawing,
  releaseScore,
  useDrawing,
  type DrawingSurface,
} from '../annotate/use-drawing.ts';
import { defaultToolState, type ToolState } from '../annotate/tools.ts';
import { pinchedLookAhead } from '../score/pinch.ts';
import { usePinch } from '../score/use-pinch.ts';
import { useRememberedZoom } from '../score/use-remembered-zoom.ts';
import { useWheelZoom } from '../score/use-wheel-zoom.ts';
import { wheelLookAhead } from '../score/zoom.ts';
import { ZoomControl } from '../score/ZoomControl.tsx';
import { units as english } from '../strings/en.ts';
import { strings, tips, units } from '../strings.ts';
import type { Units } from '../strings/shape.ts';
import { said, type Said } from '../ui/said.ts';
import { Choice } from '../ui/Choice.tsx';
import { CountInput } from '../ui/CountInput.tsx';
import { useHelp } from '../ui/Help.tsx';
import { useLayout, useSmallScreen } from '../ui/layout.ts';
import { useLongPress } from '../ui/long-press.ts';
import { LoopSwitch } from '../ui/LoopSwitch.tsx';
import { PercentInput } from '../ui/PercentInput.tsx';
import {
  rememberBitTried,
  rememberLooped,
  rememberPlayAlong,
  rememberTrouble,
  savedLooped,
  savedPlayAlong,
  savedTrouble,
  scoreKey,
} from '../resume/resume.ts';
import { useStayAwake } from '../ui/stay-awake.ts';
import { useAsync } from '../ui/use-async.ts';
import { useSessionBridge, type PlayAlongHandle } from '../practice/session-bridge.ts';
import { staffColours } from './colours.ts';
import {
  barEdgeAt,
  drawFalling,
  edgeTimeAt,
  geometry,
  keyAt,
  keyTargets,
  keyUpAt,
  noteAt,
  type FallingView,
} from './falling.ts';
import { writtenKeyOf } from './key-story.ts';
import { KeyLine } from './KeyLine.tsx';
import { capoFor, fitRange, keyName, noteName, signedSemitones, transposeFifths } from './keys.ts';
import { BarStrip, CELL_WIDTH } from './BarStrip.tsx';
import { growProgress, isWhole } from './grow-loop.ts';
import { useGrowLoop } from './use-grow-loop.ts';
import { useShuffleRun } from './use-shuffle-run.ts';
import { LostHardBitNotice, LostHardBits } from './LostHardBits.tsx';
import { placeHardBits, reportPlaces } from './place-hard-bits.ts';
import { LoopContextMenu } from './LoopContextMenu.tsx';
import {
  beatPoint,
  beatsIn,
  findLoopBySpan,
  loopBetween,
  loopEnds,
  loopFromPoint,
  loopFromSeconds,
  loopOf,
  loopSpan,
  loopToPoint,
  lastBeatBefore,
  sameLoop,
  type BeatPoint,
} from './loop-range.ts';
import { creditSpan, layoutRibbons, rangeKey, type DrawnRibbon } from './loop-ribbons.ts';
import { NoteValues } from '../ui/NoteValues.tsx';
import { FallingMarks, type FallingMarksState } from './FallingMarks.tsx';
import { FrameFeed, type Frame } from './frame-feed.ts';
import { Fretboard } from './Fretboard.tsx';
import { suggestBySide, type HandSide } from './suggest-fingering.ts';
import { chordLabels, type ChordLabel } from './chords.ts';
import { applyHandChoice, HAND_CHOICES, handChoiceOf, hasHands } from './hand-choice.ts';
import { handColourOf, handLayers } from './hand-timelines.ts';
import { TempoHistory } from '../practice/TempoHistory.tsx';
import { bestChip, bestHandOf, coldChip, coldTip } from './hard-bit-best.ts';
import { coldTryOf, coldVerdict, passCleanFor } from './cold-try.ts';
import { checkFile } from './file-check.ts';
import { FileCheckLine } from './FileCheckLine.tsx';
import { ResizeHandle } from './ResizeHandle.tsx';
import { stopListening, whenListeningStarts } from './one-at-a-time.ts';
import { instrumentFor, noteKey, type ScoreNote } from './model.ts';
import {
  assignHands,
  handLanes,
  LEFT_OUT,
  partLanes,
  sideOfNote,
  thinOctaves,
  type Hand,
  type Lanes,
} from './hands.ts';
import {
  handEdits,
  noteEdits,
  pickedHands,
  pinsFor,
  type HandAction,
  type HandOverrides,
  type HandScope,
} from './hand-moves.ts';
import { HandMoveBar, type HandSaveStatus } from './HandMoveBar.tsx';
import { grandStaff, scoreHands } from './grand-staff.ts';
import { DRAW_MIN_ZOOM, Notation } from './Notation.tsx';
import { NO_FINGERS, staveSourceXml, withUserFingers } from './stave-fingers.ts';
import { toMusicXml } from './to-musicxml.ts';
import { download, exportName, performanceToMidi, transposeMusicXml } from './export.ts';
import { barAt, type Performance, type PerfNote } from './performance.ts';
import { interpret, type PlayedBy } from './like-a-person.ts';
import { readPerformance, readPlayedNotes } from './read-performance.ts';
import { PianoPlayer, type PlayerEvent } from './player.ts';
import { varyRhythm } from './rhythm-variation.ts';
import { TakeRecorder, type Take, type TakeNote } from './take.ts';
import {
  accuracyPercent,
  CleanGate,
  verdictText,
  type CleanDecision,
  type CleanSettings,
} from './clean-gate.ts';
import { barBadness, nextHeat, raisesBest, worstRun, type PassRecord } from './pass-record.ts';
import type { HitPop, NoteGrade } from './rhythm-session.ts';
import { useWaitForMe } from './use-wait-for-me.ts';
import { concealedFrom, playerSides } from './wait-for-me.ts';
import { MidiStatusBar, WaitForMeBar, WaitResult } from './WaitForMePanel.tsx';
import { PointerKeys } from './pointer-keys.ts';
import type { PlayAlongPractice } from './practice-session.ts';
import {
  clampSpeed,
  rampAtTarget,
  rampNextPercent,
  sameLoopSpan,
  type Loop,
  type Ramp,
  type WrapDecision,
} from './transport.ts';
import './music.css';

const CLICK_SLOP = 4;
const NO_HAND_OVERRIDES: HandOverrides = {};

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
}

function activeLoop(prefs: PlayAlongPrefs): PlayAlongPrefs['loop'] {
  return prefs.loopOn ? prefs.loop : null;
}

function loopRangeText(
  perf: Performance | undefined,
  loop: LoopRange | null,
  words: Pick<Units, 'loopBars' | 'loopBeats'>,
): string | null {
  const ends = perf && loop ? loopEnds(perf, loop) : null;
  if (!ends) return null;
  return ends.whole
    ? words.loopBars(ends.fromBar, ends.toBar)
    : words.loopBeats(ends.fromBar, ends.fromBeat, ends.toBar, ends.toBeat);
}

function loopLabelText(perf: Performance, loop: LoopRange | null): string {
  const ends = loop ? loopEnds(perf, loop) : null;
  if (!ends) return strings.playAlong.loopOff;
  return ends.whole
    ? strings.playAlong.loopBars(String(ends.fromBar), String(ends.toBar))
    : strings.playAlong.loopBeats(ends.fromBar, ends.fromBeat, ends.toBar, ends.toBeat);
}

function playedByLine(played: PlayedBy): string {
  const { playedBy } = strings.playAlong;
  if (played.by === 'performance') return playedBy.performance(played.matched, played.notes);
  if (played.by === 'app') return playedBy.app(played.swell, played.pedal);
  return playedBy[played.by];
}

function usePerformance(pieceId: string, file: string, performance: string | undefined) {
  const wanted = `music:${pieceId}/${file}:${performance ?? ''}`;
  return useAsync(async () => {
    const [read, pressed] = await Promise.all([
      readPerformance(pieceId, file),
      performance === undefined ? null : readPlayedNotes(pieceId, performance),
    ]);
    return { ...read, pressed };
  }, wanted);
}

function FallingCanvas({
  perf,
  player,
  playing,
  transpose,
  prefs,
  colours,
  lanes,
  hiddenLanes,
  mutedLanes,
  onScrub,
  onLookAhead,
  userFingers,
  suggested,
  chords,
  handsOn,
  fingerGuess,
  selectedNote,
  onPick,
  pickedLabel,
  pickedControls,
  expected,
  played,
  noteHits,
  concealed,
  concealFrom,
  concealedSides,
  sustained,
  rhythmActive,
  advanceRhythm,
  activePops,
  ghosts,
  onKeyDown,
  onKeyUp,
  overlay,
  marks,
  onLoop,
  onSeekBar,
  onEdgeContextMenu,
  onFrame,
}: {
  perf: Performance;
  player: PianoPlayer | null;
  playing: boolean;
  transpose: number;
  prefs: PlayAlongPrefs;
  colours: ReturnType<typeof staffColours>;
  lanes: Lanes;
  hiddenLanes: readonly number[];
  mutedLanes: readonly number[];
  onScrub: (seconds: number) => void;
  onLookAhead: Dispatch<SetStateAction<number>>;
  userFingers: ReadonlyMap<string, string>;
  suggested: ReadonlyMap<PerfNote, number> | null;
  chords: readonly ChordLabel[] | null;
  handsOn: boolean;
  fingerGuess: ReadonlyMap<PerfNote, number> | null;
  selectedNote: string | null;
  onPick: (note: PerfNote | null) => void;
  pickedLabel: string | null;
  pickedControls: ReactNode;
  expected: ReadonlySet<number>;
  played: ReadonlySet<number>;
  noteHits: ReadonlyMap<PerfNote, NoteGrade>;
  concealed: ((note: PerfNote) => boolean) | null;
  concealFrom: number | null;
  concealedSides: ReadonlySet<HandSide> | null;
  sustained: boolean;
  rhythmActive: boolean;
  advanceRhythm: (position: number, nowMs: number) => void;
  activePops: (nowMs: number) => HitPop[];
  ghosts: readonly TakeNote[] | null;
  onKeyDown: ((pitch: number) => void) | null;
  onKeyUp: (pitch: number) => void;
  overlay: ReactNode;
  marks: FallingMarksState;
  onLoop: (range: LoopRange) => void;
  onSeekBar: (index: number) => void;
  onEdgeContextMenu: (beat: BeatPoint, x: number, y: number) => void;
  onFrame: (frame: Frame) => void;
}) {
  const lastView = useRef<FallingView | null>(null);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const canvasRef = useCallback((el: HTMLCanvasElement | null) => {
    canvas.current = el;
    setCanvasEl(el);
  }, []);
  useWheelZoom(canvasEl, onLookAhead, 'falling notes look-ahead', wheelLookAhead);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const range = useMemo(
    () => fitRange(perf.lowest + transpose, perf.highest + transpose, prefs.full),
    [perf, transpose, prefs.full],
  );
  const [edgeDraft, setEdgeDraft] = useState<LoopRange | null>(null);
  const shownLoop = edgeDraft ?? activeLoop(prefs);
  const loop = useMemo(() => loopSpan(perf, shownLoop), [perf, shownLoop]);
  const hidden = useMemo(() => new Set([...hiddenLanes, LEFT_OUT]), [hiddenLanes]);
  const names = useMemo(
    () => (prefs.names ? { flats: transposeFifths(perf.keyFifths, transpose) < 0 } : null),
    [prefs.names, perf.keyFifths, transpose],
  );
  const muted = useMemo(() => new Set(mutedLanes), [mutedLanes]);
  const handLayerList = useMemo(() => {
    if (!handsOn) return [];
    const layers = handLayers({
      notes: perf.notes,
      hidden,
      laneOf: lanes.laneOf,
      sideOf: (n) => sideOfNote(lanes, n),
      userFingers,
      suggested: fingerGuess,
      transpose,
      range,
      tails: prefs.tails,
      colourOf: (side) => handColourOf(side, lanes.lanes, colours),
    });
    return concealedSides ? layers.filter((layer) => !concealedSides.has(layer.side)) : layers;
  }, [
    handsOn,
    perf,
    hidden,
    lanes,
    userFingers,
    fingerGuess,
    transpose,
    range,
    prefs.tails,
    colours,
    concealedSides,
  ]);

  useEffect(() => {
    const el = canvas.current?.parentElement;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setSize({
        width: Math.floor(entry.contentRect.width),
        height: Math.floor(entry.contentRect.height),
      });
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el || size.width === 0 || size.height === 0) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = Math.floor(size.width * ratio);
    el.height = Math.floor(size.height * ratio);
    const ctx = el.getContext('2d');
    if (!ctx) return;
    let frame = 0;
    el.dataset['keys'] = keyTargets({
      width: size.width,
      height: size.height,
      range,
      lookAhead: prefs.lookAhead,
    });
    const draw = () => {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const position = player?.position() ?? prefs.position;
      const nowMs = window.performance.now();
      if (playing && rhythmActive) advanceRhythm(position, nowMs);
      const hitPops = rhythmActive ? activePops(nowMs) : [];
      const view: FallingView = {
        perf,
        position,
        transpose,
        range,
        hidden,
        muted,
        colours,
        laneOf: lanes.laneOf,
        tails: prefs.tails,
        loop,
        names,
        lookAhead: prefs.lookAhead,
        userFingers,
        ...(suggested ? { suggested } : {}),
        ...(chords ? { chords } : {}),
        hands: handLayerList,
        selected: selectedNote,
        expected,
        played,
        noteHits,
        ...(concealed ? { concealed, concealFrom } : {}),
        hitPops,
        popLabels: units.rhythmPop,
        popNowMs: nowMs,
        sustained,
        rhythmActive,
        ...(ghosts ? { ghosts } : {}),
        width: size.width,
        height: size.height,
      };
      lastView.current = view;
      const drawn = drawFalling(ctx, view);
      onFrame({ position, lit: drawn.lit });
      el.dataset['selected'] = String(drawn.selected);
      el.dataset['suggested'] = String(drawn.suggested);
      el.dataset['chords'] = drawn.chords.join(' ');
      el.dataset['blocks'] = playing
        ? ''
        : drawn.blocks.map((b) => `${String(b.pitch)}:${String(b.x)}:${String(b.y)}`).join(' ');
      el.dataset['hands'] = playing
        ? ''
        : JSON.stringify(
            drawn.hands.map((h) => ({
              side: h.side,
              tips: Array.from(h.x, (x, f) => ({
                finger: f + 1,
                x: Math.round(x),
                down: (h.pose.dip[f] ?? 0) > 0.5,
              })),
            })),
          );
      el.dataset['bars'] = drawn.bars.map((b) => `${String(b.index)}:${String(b.y)}`).join(' ');
      el.dataset['position'] = position.toFixed(3);
      el.dataset['clock'] = (player?.audioTime() ?? 0).toFixed(3);
      el.dataset['fingers'] = String(drawn.fingers);
      el.dataset['joins'] = String(drawn.joins);
      el.dataset['hits'] = String(drawn.hits);
      el.dataset['missed'] = String(drawn.missed);
      el.dataset['pops'] = String(drawn.pops);
      el.dataset['concealed'] = String(drawn.concealed);
      el.dataset['ghosts'] = String(drawn.ghosts);
      el.dataset['sustain'] = String(sustained);
      el.dataset['expected'] = [...expected].join(' ');
      el.dataset['played'] = [...played].join(' ');
      el.dataset['pressed'] = [...drawn.pressed]
        .map(([pitch, fill]) => `${String(pitch)}:${fill}`)
        .join(' ');
      if (playing || hitPops.length > 0) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [
    perf,
    player,
    playing,
    transpose,
    range,
    hidden,
    muted,
    colours,
    lanes,
    prefs.tails,
    loop,
    names,
    size,
    prefs.position,
    prefs.lookAhead,
    userFingers,
    suggested,
    chords,
    handLayerList,
    selectedNote,
    expected,
    played,
    noteHits,
    concealed,
    concealFrom,
    sustained,
    rhythmActive,
    advanceRhythm,
    activePops,
    ghosts,
    onFrame,
  ]);

  const drag = useRef<{ x: number; y: number; position: number; moved: boolean } | null>(null);
  const edgeDrag = useRef<{
    bar: number;
    anchor: BeatPoint;
    to: BeatPoint;
    y: number;
    moved: boolean;
  } | null>(null);
  const edgeBar = (e: { clientX: number; clientY: number; currentTarget: HTMLElement }) => {
    const view = lastView.current;
    if (!view) return null;
    const box = e.currentTarget.getBoundingClientRect();
    return barEdgeAt(view, e.clientX - box.left, e.clientY - box.top);
  };
  const edgeBeatAt = (e: { clientY: number; currentTarget: HTMLElement }) => {
    const view = lastView.current;
    if (!view) return null;
    const box = e.currentTarget.getBoundingClientRect();
    return beatPoint(perf, edgeTimeAt(view, e.clientY - box.top));
  };
  const [keysHeld] = useState(() => new PointerKeys());
  const keyUnder = (e: { clientX: number; clientY: number; currentTarget: HTMLElement }) => {
    const view = lastView.current;
    if (!view) return null;
    const box = e.currentTarget.getBoundingClientRect();
    return keyAt(view, e.clientX - box.left, e.clientY - box.top);
  };
  const letGo = useEffectEvent((pitch: number) => {
    onKeyUp(pitch);
  });
  useEffect(
    () => () => {
      keysHeld.releaseAll((pitch) => {
        letGo(pitch);
      });
    },
    [keysHeld],
  );
  const openEdgeMenu = (x: number, y: number): boolean => {
    if (!canvasEl) return false;
    const at = { clientX: x, clientY: y, currentTarget: canvasEl };
    const bar = edgeBar(at);
    const beat = bar === null ? null : edgeBeatAt(at);
    if (bar === null || !beat) return false;
    console.info('dewidebug bar edge context menu', {
      bar,
      beat,
      x: Math.round(x),
      y: Math.round(y),
    });
    onEdgeContextMenu(beat, x, y);
    return true;
  };
  const longPress = useLongPress(openEdgeMenu);
  const lookAheadAtPinch = useRef(prefs.lookAhead);
  const stopDragging = () => {
    drag.current = null;
    edgeDrag.current = null;
    setEdgeDraft(null);
    longPress.cancel();
  };
  usePinch(stage, 'falling notes look-ahead', {
    begin(_middle, fingers) {
      if (!canvasEl) return false;
      const onKeys = fingers.some(
        (at) => keyUnder({ clientX: at.x, clientY: at.y, currentTarget: canvasEl }) !== null,
      );
      if (onKeys) return false;
      stopDragging();
      lookAheadAtPinch.current = prefs.lookAhead;
      return true;
    },
    move(_middle, ratio) {
      onLookAhead(pinchedLookAhead(lookAheadAtPinch.current, ratio));
    },
    end(_middle, ratio) {
      onLookAhead(pinchedLookAhead(lookAheadAtPinch.current, ratio));
    },
  });
  const positionNow = useCallback(
    () => player?.position() ?? prefs.position,
    [player, prefs.position],
  );
  const pxPerSecond = geometry({
    width: size.width,
    height: size.height,
    range,
    lookAhead: prefs.lookAhead,
  }).pxPerSecond;

  return (
    <div className="playalong-stage" ref={setStage}>
      {overlay}
      {pickedLabel && (
        <span className="finger-picked" data-testid="finger-picked">
          {strings.playAlong.fingerFor(pickedLabel)}
        </span>
      )}
      {pickedControls}
      <canvas
        ref={canvasRef}
        className="playalong-canvas"
        data-testid="playalong-canvas"
        data-look-ahead={prefs.lookAhead}
        style={{ width: `${String(size.width)}px`, height: `${String(size.height)}px` }}
        onWheel={(e) => {
          const position = player?.position() ?? prefs.position;
          onScrub(position - e.deltaY / Math.max(1, pxPerSecond));
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const bar = edgeBar(e);
          const beat = bar === null ? null : edgeBeatAt(e);
          if (e.isPrimary && bar !== null && beat) {
            longPress.press(e);
            console.info('dewidebug bar edge pressed', { bar, beat });
            edgeDrag.current = { bar, anchor: beat, to: beat, y: e.clientY, moved: false };
            return;
          }
          const key = onKeyDown ? keyUnder(e) : null;
          if (key !== null && onKeyDown) {
            console.info('dewidebug on-screen key down', { pitch: key, pointer: e.pointerId });
            keysHeld.press(e.pointerId, key, onKeyDown);
            return;
          }
          if (!e.isPrimary) return;
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            position: player?.position() ?? prefs.position,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          longPress.move(e);
          if (keysHeld.holds(e.pointerId) && onKeyDown) {
            const key = keyUnder(e);
            if (key !== null) keysHeld.slide(e.pointerId, key, onKeyDown, onKeyUp);
            return;
          }
          if (!e.isPrimary) return;
          const edge = edgeDrag.current;
          if (edge) {
            if (!edge.moved && Math.abs(e.clientY - edge.y) < CLICK_SLOP) return;
            const to = edgeBeatAt(e) ?? edge.to;
            if (edge.moved && to.bar === edge.to.bar && to.beat === edge.to.beat) return;
            edge.moved = true;
            edge.to = to;
            setEdgeDraft(loopBetween(perf, edge.anchor, to));
            return;
          }
          if (e.buttons === 0) {
            const over = edgeBar(e) !== null;
            e.currentTarget.style.cursor = over ? 'ns-resize' : '';
            e.currentTarget.title = over ? tips.playAlong.barEdge : '';
          }
          const d = drag.current;
          if (!d) return;
          if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < CLICK_SLOP) return;
          d.moved = true;
          onScrub(d.position + (e.clientY - d.y) / Math.max(1, pxPerSecond));
        }}
        onPointerCancel={(e) => {
          keysHeld.release(e.pointerId, onKeyUp);
          if (e.isPrimary) stopDragging();
        }}
        onPointerUp={(e) => {
          if (keysHeld.holds(e.pointerId)) {
            keysHeld.release(e.pointerId, onKeyUp);
            return;
          }
          if (!e.isPrimary) return;
          if (longPress.release()) {
            stopDragging();
            return;
          }
          const edge = edgeDrag.current;
          if (edge) {
            edgeDrag.current = null;
            setEdgeDraft(null);
            if (edge.moved) onLoop(loopBetween(perf, edge.anchor, edge.to));
            else onSeekBar(edge.bar);
            return;
          }
          const d = drag.current;
          drag.current = null;
          if (!d || d.moved || !lastView.current) return;
          const box = e.currentTarget.getBoundingClientRect();
          const hit = noteAt(lastView.current, e.clientX - box.left, e.clientY - box.top);
          console.info('dewidebug falling note picked', {
            x: Math.round(e.clientX - box.left),
            y: Math.round(e.clientY - box.top),
            pitch: hit?.pitch ?? null,
            bar: hit?.bar ?? null,
          });
          onPick(hit);
        }}
        onContextMenu={(e) => {
          const alreadyOpen = !longPress.opensMenu();
          if (alreadyOpen || openEdgeMenu(e.clientX, e.clientY)) e.preventDefault();
        }}
      />
      <FallingMarks
        perf={perf}
        transpose={transpose}
        range={range}
        width={size.width}
        height={size.height}
        lookAhead={prefs.lookAhead}
        position={positionNow}
        playing={playing}
        marks={marks}
        onScrub={onScrub}
        onLookAhead={onLookAhead}
      />
    </div>
  );
}

export function PlayAlong({
  pieceId,
  music,
  onTranspose,
  practice,
  onPracticeFlushed,
  openBit = null,
  onBitOpened,
  controlsSlot = null,
  essentialsSlot = null,
  onCompactChange,
  onStutter,
  scoreBeside = false,
  distractionFree = false,
  originalKey,
}: {
  pieceId: string;
  music: MusicRef;
  onTranspose: (semitones: number) => void;
  practice: PlayAlongPractice;
  onPracticeFlushed?: (session: NewPracticeSession) => void;
  openBit?: string | null;
  onBitOpened?: () => void;
  controlsSlot?: HTMLElement | null;
  essentialsSlot?: HTMLElement | null;
  onCompactChange?: (compact: boolean) => void;
  onStutter?: (times: number) => void;
  scoreBeside?: boolean;
  distractionFree?: boolean;
  originalKey?: PieceKey | undefined;
}) {
  const loaded = usePerformance(pieceId, music.file, music.performance);
  const scorePerf = loaded.data?.perf;
  const key = scoreKey(pieceId, music.file);
  const sessionBridge = useSessionBridge();
  const [prefs, setPrefs] = useState<PlayAlongPrefs>(() => savedPlayAlong(key));
  const interpreted = useMemo(
    () =>
      loaded.data
        ? interpret(loaded.data.score, loaded.data.perf, loaded.data.pressed, prefs.playStyle)
        : null,
    [loaded.data, prefs.playStyle],
  );
  const basePerf = interpreted?.perf;
  const variation = useMemo(
    () => (basePerf ? varyRhythm(basePerf, prefs.rhythmVariation) : null),
    [basePerf, prefs.rhythmVariation],
  );
  const perf = variation?.perf;
  const [trouble, setTrouble] = useState<TroubleBars>(() => savedTrouble(key));
  const heatPass = useCallback(
    (pass: PassRecord) => {
      if (!perf) return;
      const verdicts = barBadness(
        pass,
        (seconds) => perf.bars[barAt(perf, seconds)]?.measure ?? null,
      );
      if (verdicts.size === 0) {
        console.info('dewidebug heat update skipped: no bar was judged in the pass', {
          index: pass.index,
          ended: pass.ended,
          judged: pass.judgements.length,
        });
        return;
      }
      const before = savedTrouble(key);
      const after: TroubleBars = { ...before };
      const why: string[] = [];
      for (const [measure, reasons] of verdicts) {
        if (reasons.length > 0) why.push(`${String(measure)}:${reasons.join('+')}`);
        after[String(measure)] = nextHeat(before[String(measure)], reasons.length > 0);
      }
      rememberTrouble(key, after);
      setTrouble(after);
      console.info('dewidebug heat update', {
        index: pass.index,
        ended: pass.ended,
        bars: verdicts.size,
        bad: why.length,
        why: why.join(' '),
      });
    },
    [perf, key],
  );
  const [playing, setPlaying] = useState(false);
  useStayAwake('busy', playing);
  const [frames] = useState(() => new FrameFeed());
  const [armed, setArmed] = useState(false);
  const [recorder] = useState(() => new TakeRecorder());
  const [taken, setTaken] = useState<{ take: Take; key: string } | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [notesSoFar, setNotesSoFar] = useState(0);
  const [samples, setSamples] = useState<Said | null>(null);
  const [barIndex, setBarIndex] = useState(0);
  const [drawMode, setDrawMode] = useState(false);
  const suggestHelp = useHelp(
    tips.playAlong.suggestName,
    'playalong-suggest',
    strings.playAlong.suggestHelp,
  );
  const [notationZoom, setNotationZoom] = useRememberedZoom(key);
  const sharedTools = useState<ToolState>(defaultToolState);
  const [drawSurface, chooseDrawSurface] = useState<Exclude<DrawingSurface, 'score'>>('notation');
  const notationMarks = useAnnotations(pieceId, music.file);
  const fallingMarks = useAnnotations(pieceId, music.file, 'falling');
  const drawing = useDrawing(
    'notation',
    notationMarks.history,
    notationMarks.dispatch,
    drawMode,
    sharedTools,
  );
  const fallingDrawing = useDrawing(
    'falling',
    fallingMarks.history,
    fallingMarks.dispatch,
    drawMode,
    sharedTools,
  );
  const updatePrefs = useCallback(
    (update: (p: PlayAlongPrefs) => PlayAlongPrefs) => {
      setPrefs((current) => {
        const next = update(current);
        rememberPlayAlong(key, next);
        return next;
      });
    },
    [key],
  );
  const { store: shuffle, snapshot: shuffleSnapshot } = useShuffleRun();
  const shuffling = shuffleSnapshot.on;
  const hardBits = useAsync(() => api.getHardBits(pieceId), `hard-bits:${pieceId}`);
  const bitsLoaded = hardBits.data !== undefined;
  const placedBits = useMemo(
    () => placeHardBits(perf?.bars, hardBits.data?.files[music.file] ?? []),
    [perf, hardBits.data, music.file],
  );
  const { bits, lost: lostBits } = placedBits;
  useEffect(() => {
    reportPlaces(music.file, perf?.bars, placedBits);
  }, [placedBits, perf, music.file]);
  const [lostOpened, setLostOpened] = useState<HardBit | null>(null);
  const { setData: setHardBitsData, reload: reloadHardBits } = hardBits;
  const [bitWriteFailure, setBitWriteFailure] = useState<string | null>(null);
  const bitWriteFailed = useCallback(
    (what: string, error: unknown) => {
      const why = error instanceof Error ? error.message : String(error);
      console.warn('dewidebug hard bit write failed; reloading', { what, why });
      setBitWriteFailure(why);
      reloadHardBits();
    },
    [reloadHardBits],
  );
  const bitWriteSucceeded = useCallback(() => {
    setBitWriteFailure(null);
  }, []);
  const [looped, setLooped] = useState<LoopedSpans>(() => savedLooped(key));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pinnedKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!perf) return keys;
    for (const b of bits) {
      const bitKey = rangeKey(perf.bars, loopOf(b));
      if (bitKey) keys.add(bitKey);
    }
    return keys;
  }, [perf, bits]);
  const creditLoop = useCallback(
    (range: LoopRange, speed: number, via: string) => {
      if (!perf) return;
      const at = Date.now();
      const credit = creditSpan(savedLooped(key), perf.bars, range, speed, at, pinnedKeys);
      if (!credit) {
        console.info('dewidebug ribbon not counted: the range is not on the score', { range, via });
        return;
      }
      rememberLooped(
        key,
        credit.spans,
        credit.movedFrom === null ? credit.dropped : [credit.movedFrom, ...credit.dropped],
      );
      setLooped(credit.spans);
      setNowMs(at);
      const label = loopRangeText(perf, range, english);
      if (label) practice.notePass(label);
      console.info('dewidebug ribbon counted', {
        via,
        key: credit.key,
        outcome: credit.outcome,
        passes: credit.passes,
        movedFrom: credit.movedFrom,
        dropped: credit.dropped.length,
        speed,
        spans: Object.keys(credit.spans).length,
      });
    },
    [perf, key, pinnedKeys, practice],
  );
  const creditRef = useRef(creditLoop);
  useEffect(() => {
    creditRef.current = creditLoop;
  }, [creditLoop]);
  const ribbonsOn = prefs.ribbons;
  const ribbonLoop = prefs.loop;
  const ribbonLoopOn = prefs.loopOn;
  const ribbonLayout = useMemo(() => {
    if (!perf || !ribbonsOn) return null;
    return layoutRibbons({
      bars: perf.bars,
      spans: looped,
      pinned: pinnedKeys,
      active: ribbonLoopOn ? ribbonLoop : null,
      nowMs,
      cellWidth: CELL_WIDTH,
    });
  }, [perf, ribbonsOn, looped, pinnedKeys, ribbonLoop, ribbonLoopOn, nowMs]);
  useEffect(() => {
    if (!ribbonLayout) {
      console.info('dewidebug ribbons not drawn', {
        on: ribbonsOn,
        scoreLoaded: perf !== undefined,
      });
      return;
    }
    console.info('dewidebug ribbons laid out', {
      stored: Object.keys(looped).length,
      drawn: ribbonLayout.drawn.length,
      hiddenForRoom: ribbonLayout.hidden,
      retired: ribbonLayout.retired,
      notOnThisScore: ribbonLayout.missing,
    });
  }, [ribbonLayout, ribbonsOn, perf, looped]);
  const addBit = useCallback(
    (bit: HardBit) => {
      if (!bitsLoaded) {
        console.warn('dewidebug hard bit not added: the saved list has not loaded', {
          file: music.file,
          bit: bit.id,
        });
        return;
      }
      setHardBitsData((data) => ({
        files: { ...(data?.files ?? {}), [music.file]: [...(data?.files[music.file] ?? []), bit] },
      }));
      api.putHardBits(pieceId, music.file, [bit]).then(bitWriteSucceeded, (error: unknown) => {
        bitWriteFailed(`add ${bit.id}`, error);
      });
    },
    [bitsLoaded, pieceId, music.file, setHardBitsData, bitWriteFailed, bitWriteSucceeded],
  );
  const removeBit = useCallback(
    (bitId: string) => {
      if (!bitsLoaded) {
        console.warn('dewidebug hard bit not removed: the saved list has not loaded', {
          file: music.file,
          bit: bitId,
        });
        return;
      }
      const remaining = bits.filter((b) => b.id !== bitId);
      shuffle.sync(remaining.map((b) => b.id));
      const shuffled = shuffle.getSnapshot();
      const shuffledBit = shuffled.on ? remaining.find((b) => b.id === shuffled.bit) : undefined;
      if (shuffledBit) {
        const loop = loopOf(shuffledBit);
        updatePrefs((p) =>
          p.loopOn && p.loop !== null && sameLoop(p.loop, loop) ? p : { ...p, loop, loopOn: true },
        );
      }
      setHardBitsData((data) => ({
        files: {
          ...(data?.files ?? {}),
          [music.file]: (data?.files[music.file] ?? []).filter((b) => b.id !== bitId),
        },
      }));
      api.removeHardBit(pieceId, music.file, bitId).then(bitWriteSucceeded, (error: unknown) => {
        bitWriteFailed(`remove ${bitId}`, error);
      });
    },
    [
      bitsLoaded,
      bits,
      shuffle,
      updatePrefs,
      pieceId,
      music.file,
      setHardBitsData,
      bitWriteFailed,
      bitWriteSucceeded,
    ],
  );
  const forgetBit = (b: HardBit) => {
    if (!window.confirm(strings.playAlong.forgetConfirm(b.name))) return;
    removeBit(b.id);
  };
  const readout = useRef<HTMLSpanElement>(null);
  const small = useSmallScreen();
  const onPhone = useLayout() === 'phone';
  const [settingsHere, setSettingsHere] = useState(false);
  const [heightHere, setHeightHere] = useState<number | null>(null);
  const folded = small || prefs.compact || distractionFree;
  const barDocked = folded && controlsSlot !== null;
  useEffect(() => {
    onCompactChange?.(barDocked);
    return () => onCompactChange?.(false);
  }, [barDocked, onCompactChange]);
  const transpose = music.transpose;
  const notatable = loaded.data?.score.format !== 'midi';
  const perBeat = perBeatOf(prefs);
  const countIn = countInOf(prefs);
  const groove = useMemo(() => {
    const bar = perf?.bars[barIndex];
    if (!perf || !bar) return null;
    return perf.clicks.find((c) => c.start >= bar.start - 1e-6)?.groove ?? null;
  }, [perf, barIndex]);
  const sourceXml = useMemo(() => {
    const data = loaded.data;
    return data ? staveSourceXml(data.score, data.text, NO_FINGERS) : null;
  }, [loaded.data]);

  const setLookAhead = useCallback(
    (action: SetStateAction<number>) => {
      updatePrefs((p) => {
        const to =
          Math.round(
            clampLookAhead(typeof action === 'function' ? action(p.lookAhead) : action) * 10,
          ) / 10;
        return to === p.lookAhead ? p : { ...p, lookAhead: to };
      });
    },
    [updatePrefs],
  );
  const fingering = useAsync(() => api.getFingering(pieceId), `fingering:${pieceId}`);
  const { setData: setFingeringData, reload: reloadFingering } = fingering;
  const fingeringLoaded = fingering.data !== undefined;
  const fingerSaves = useRef(new NoteOverlaySaves<FingerText>());
  const fileFingers = fingering.data?.files[music.file];
  const userFingers = useMemo(() => new Map(Object.entries(fileFingers ?? {})), [fileFingers]);
  const handMoves = useAsync(() => api.getHands(pieceId), `hands:${pieceId}`);
  const { setData: setHandMovesData, reload: reloadHandMoves } = handMoves;
  const handMovesLoaded = handMoves.data !== undefined;
  const handSaves = useRef(new NoteOverlaySaves<Hand>());
  const latestHandSave = useRef(0);
  const handOverrides = handMoves.data?.files[music.file];
  const pins = useMemo(() => pinsFor(perf?.notes ?? [], handOverrides), [perf, handOverrides]);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const checkedScore = loaded.data?.score;
  const fileCheck = useMemo(() => (checkedScore ? checkFile(checkedScore) : null), [checkedScore]);
  const notationHeight = dragHeight ?? (small ? heightHere : prefs.notationHeight);

  const byHand =
    prefs.byHand ??
    (perf !== undefined &&
      (prefs.playOn ?? instrumentFor(perf.staves)) === 'piano' &&
      !perf.staves.some((s) => s.role === 'left'));
  const tails = prefs.tails;
  const thin = prefs.thinOctaves;
  const leftOut = useMemo(
    () => (perf && byHand && thin ? thinOctaves(perf.notes) : null),
    [perf, byHand, thin],
  );
  const hands = useMemo(
    () =>
      perf && byHand
        ? assignHands(
            leftOut ? perf.notes.filter((n) => !leftOut.has(n)) : perf.notes,
            tails ? (n) => keyUpAt(n, true) : undefined,
            pins,
          )
        : null,
    [perf, byHand, tails, leftOut, pins],
  );
  const lanes = useMemo(
    () =>
      hands
        ? handLanes(hands, strings.playAlong.handNames, tips.playAlong.handNames)
        : perf
          ? partLanes(perf, pins)
          : null,
    [hands, perf, pins],
  );
  const colours = useMemo(() => (lanes ? staffColours(lanes.lanes) : []), [lanes]);
  const suggestOn = prefs.suggest;
  const playable = useMemo(
    () => (perf ? (leftOut ? perf.notes.filter((n) => !leftOut.has(n)) : perf.notes) : null),
    [perf, leftOut],
  );
  const pianoPlay = perf !== undefined && (prefs.playOn ?? instrumentFor(perf.staves)) === 'piano';
  const handsOn = pianoPlay && prefs.hands;
  const fingerGuess = useMemo(() => {
    if (!playable || !lanes || !(suggestOn || handsOn)) return null;
    return suggestBySide(playable, (n) => sideOfNote(lanes, n));
  }, [playable, lanes, suggestOn, handsOn]);
  const suggested = suggestOn ? fingerGuess : null;
  const chordsOn = prefs.chords;
  const chords = useMemo(() => {
    if (!perf || !playable || !lanes || !chordsOn) return null;
    return chordLabels(
      playable.filter((n) => sideOfNote(lanes, n) === 'left'),
      perf.bars,
      transpose,
      transposeFifths(perf.keyFifths, transpose) < 0,
    );
  }, [perf, playable, lanes, chordsOn, transpose]);
  const grandXml = useMemo(() => {
    const score = loaded.data?.score;
    if (!hands || !score?.notation || !prefs.notation) return null;
    const fingered = withUserFingers(score, userFingers);
    const grand = grandStaff(fingered, scoreHands(score.notes, hands, leftOut ?? undefined));
    return grand.notation ? toMusicXml(grand, grand.notation) : null;
  }, [loaded.data, hands, leftOut, prefs.notation, userFingers]);
  const fingeredSourceXml = useMemo(() => {
    const data = loaded.data;
    if (!data || userFingers.size === 0) return sourceXml;
    return staveSourceXml(data.score, data.text, userFingers);
  }, [loaded.data, sourceXml, userFingers]);
  const notationXml = prefs.notation ? (grandXml ?? fingeredSourceXml) : null;
  const notationXmlKey = `${music.file}:${grandXml ? 'hands' : 'file'}`;
  const activeSurface = notationXml ? drawSurface : 'falling';
  useEffect(() => {
    releaseScore('play-along opened');
    return () => {
      releaseScore('play-along closed');
    };
  }, []);
  useEffect(() => {
    if (playing) releaseScore('playing');
  }, [playing]);
  useEffect(() => {
    if (!drawMode) return;
    claimDrawing(activeSurface);
    return () => {
      claimDrawing(null);
    };
  }, [drawMode, activeSurface]);
  const hiddenLanes = byHand ? prefs.handHidden : prefs.hidden;
  const mutedLanes = byHand ? prefs.handMuted : prefs.muted;
  const hiddenKey = byHand ? 'handHidden' : 'hidden';
  const mutedKey = byHand ? 'handMuted' : 'muted';
  const handChoice = lanes
    ? handChoiceOf(lanes.lanes, { hidden: hiddenLanes, muted: mutedLanes })
    : 'none';
  const handNow = bestHandOf(handChoice);
  const passHand = useRef<HardBitHand>(handNow);
  useEffect(() => {
    passHand.current = handNow;
    console.info('dewidebug pass hand set', { hand: handNow, choice: handChoice });
  }, [handNow, handChoice]);

  const player = useMemo(() => {
    if (!scorePerf) return null;
    const onEvent = (event: PlayerEvent) => {
      if (event.kind === 'state') {
        setPlaying(event.playing);
        if (event.playing) stopListening('the play-along started');
        setReplaying(event.playing && instance.replayingTake);
        if (!event.playing) sessionBridge.playbackStopped();
      }
      if (event.kind === 'samples') {
        setSamples(
          event.error
            ? said(() => strings.playAlong.samplesFailed)
            : event.waiting
              ? said(() => strings.playAlong.samplesWaiting)
              : event.loaded < event.total
                ? said(() => strings.playAlong.samplesLoading(event.loaded, event.total))
                : null,
        );
      }
      if (event.kind === 'stutter') onStutter?.(event.times);
      if (event.kind === 'ended') {
        console.info('dewidebug play-along ended; back to the start');
      }
      if (event.kind === 'loop') {
        sessionBridge.passEnded();
        recorder.wrap(event.position);
        updatePrefs((p) => {
          if (Math.abs(p.speed - event.speed) < 1e-9) return p;
          console.info('dewidebug play-along loop sped up', { from: p.speed, to: event.speed });
          return { ...p, speed: event.speed };
        });
      }
    };
    const instance = new PianoPlayer(scorePerf, onEvent, {
      about: { sound: 'play-along', pieceId, version: music.file },
    });
    return instance;
  }, [scorePerf, updatePrefs, recorder, sessionBridge, onStutter, pieceId, music.file]);

  useEffect(() => {
    if (!player || !scorePerf) return;
    const initial = savedPlayAlong(key);
    player.setSpeed(initial.speed);
    player.seek(Math.min(initial.position, scorePerf.duration));
    return () => {
      const at = player.position();
      player.dispose();
      onStutter?.(0);
      rememberPlayAlong(key, { ...savedPlayAlong(key), position: at });
    };
  }, [player, scorePerf, key, onStutter]);

  useEffect(() => {
    if (!player || !perf) return;
    console.info('dewidebug play-along rhythm variation applied to the player', {
      variation: prefs.rhythmVariation,
      pairs: variation.pairs.length,
    });
    player.setNotes(perf.notes);
  }, [player, perf, variation, prefs.rhythmVariation]);

  useEffect(() => {
    if (!player || !interpreted) return;
    console.info('dewidebug play-along played by', interpreted.played);
    player.setSound(interpreted.sound);
  }, [player, interpreted]);

  const playMode = playModeOf(prefs);
  const recordAllowed = playMode !== 'wait';
  const recording = armed && recordAllowed && playing && !replaying;
  const loopBar = activeLoop(prefs);
  const waitLoopSpan = perf ? loopSpan(perf, loopBar) : null;
  const waitLoopStart = waitLoopSpan?.start ?? null;
  const waitLoopEnd = waitLoopSpan?.end ?? null;
  const waitLoop = useMemo(
    () =>
      waitLoopStart !== null && waitLoopEnd !== null
        ? { start: waitLoopStart, end: waitLoopEnd }
        : null,
    [waitLoopStart, waitLoopEnd],
  );
  const goalFrom = loopBar?.from ?? null;
  const goalTo = loopBar?.to ?? null;
  const goalFromBeat = loopBar?.fromBeat ?? null;
  const goalToBeat = loopBar?.toBeat ?? null;
  const growGoal = useMemo<LoopRange | null>(() => {
    if (!prefs.grow || goalFrom === null || goalTo === null) return null;
    const goal: LoopRange = { from: goalFrom, to: goalTo };
    if (goalFromBeat !== null) goal.fromBeat = goalFromBeat;
    if (goalToBeat !== null) goal.toBeat = goalToBeat;
    return goal;
  }, [prefs.grow, goalFrom, goalTo, goalFromBeat, goalToBeat]);
  const growBy = prefs.growBy;
  const growDir = prefs.growDir;
  const {
    loop: growLoop,
    span: growSpan,
    epoch: growEpoch,
    reset: resetGrow,
  } = useGrowLoop(growGoal, growBy, growDir, perf);
  const [cleanGate] = useState(() => new CleanGate());
  const [cleanShown, setCleanShown] = useState<{ decision: CleanDecision; loop: Loop } | null>(
    null,
  );
  const cleanSettings = useMemo<CleanSettings>(
    () => ({ accuracy: prefs.cleanAccuracy, runs: prefs.cleanRuns, miss: prefs.cleanMiss }),
    [prefs.cleanAccuracy, prefs.cleanRuns, prefs.cleanMiss],
  );
  const cleanReady = (playMode === 'rhythm' || playMode === 'selfcheck') && prefs.ramp;
  const cleanActive = cleanReady && prefs.cleanGate;
  const settleClean = useCallback(
    (pass: PassRecord) => {
      if (cleanActive) cleanGate.settle(pass, cleanSettings);
    },
    [cleanActive, cleanGate, cleanSettings],
  );
  const passRaisesBest = useRef(true);
  const passClean = useRef<boolean | undefined>(undefined);
  const passSettled = useCallback(
    (pass: PassRecord) => {
      if (pass.ended === 'wrap') {
        passRaisesBest.current = raisesBest(pass);
        passClean.current = passCleanFor(pass, playMode, prefs.cleanAccuracy);
      }
      settleClean(pass);
      heatPass(pass);
      if (playMode !== 'wait' || !perf) return;
      if (pass.ended !== 'wrap') {
        console.info('dewidebug ribbon not counted: the wait pass did not reach the loop end', {
          index: pass.index,
          ended: pass.ended,
        });
        return;
      }
      const span = { start: pass.from, end: pass.to };
      const whole = shuffling
        ? bits.some((b) => sameLoopSpan(loopSpan(perf, loopOf(b)), span))
        : sameLoopSpan(waitLoop, span);
      if (!whole) {
        console.info('dewidebug ribbon not counted: the wait pass was only part of the loop', {
          index: pass.index,
          pass: span,
          goal: waitLoop,
        });
        return;
      }
      const range = loopFromSeconds(perf, span);
      if (!range) {
        console.info('dewidebug ribbon not counted: the wait pass is not on the beat grid', {
          index: pass.index,
          pass: span,
        });
        return;
      }
      creditRef.current(range, pass.speed, 'wait for me pass');
    },
    [settleClean, heatPass, playMode, prefs.cleanAccuracy, perf, shuffling, bits, waitLoop],
  );
  useEffect(() => {
    if (playMode !== 'rhythm') passRaisesBest.current = true;
    passClean.current = undefined;
  }, [playMode]);
  const passVaried = useRef(prefs.rhythmVariation !== 'off');
  useEffect(() => {
    if (prefs.rhythmVariation !== 'off') {
      console.info('dewidebug rhythm variation on: the pass under way will not raise a best', {
        variation: prefs.rhythmVariation,
        playing,
      });
      passVaried.current = true;
    } else if (!playing) passVaried.current = false;
  }, [prefs.rhythmVariation, playing]);
  const resetClean = useCallback(
    (why: string) => {
      cleanGate.reset(why);
      setCleanShown(null);
    },
    [cleanGate],
  );
  const wait = useWaitForMe({
    mode: playMode,
    midiSound: prefs.midiSound,
    midiDevice: prefs.midiDevice,
    player,
    perf,
    lanes,
    hiddenLanes,
    mutedLanes,
    transpose,
    anyKey: prefs.anyKey,
    fromMemory: prefs.fromMemory,
    onPass: passSettled,
    recorder: armed && recordAllowed ? recorder : null,
    playing,
  });
  const passProbe = wait.passProbe;
  const waitMine = wait.isMine;
  const memoryConcealed = useMemo(
    () => (waitMine ? concealedFrom(wait.concealFrom, waitMine) : null),
    [waitMine, wait.concealFrom],
  );
  const memorySides = useMemo(
    () =>
      memoryConcealed && perf && lanes && waitMine
        ? playerSides(perf.notes, waitMine, (n) => sideOfNote(lanes, n))
        : null,
    [memoryConcealed, perf, lanes, waitMine],
  );
  const { jumpTo: waitJumpTo, beforePlay: waitBeforePlay, passCheck, markWrong } = wait;

  useEffect(() => {
    if (!player || !lanes) return;
    const muted = new Set(mutedLanes);
    console.info('dewidebug play-along lanes', {
      byHand: lanes.byHand,
      lanes: lanes.lanes.map((l) => l.label),
      muted: mutedLanes,
      leftOut: leftOut?.size ?? 0,
      waitForMe: waitMine !== null,
    });
    const everythingPlays =
      muted.size === 0 &&
      (leftOut?.size ?? 0) === 0 &&
      waitMine === null &&
      prefs.rhythmVariation === 'off';
    player.setInclude((n) => {
      const lane = lanes.laneOf(n);
      return lane !== LEFT_OUT && !muted.has(lane) && !(waitMine?.(n) ?? false);
    }, everythingPlays);
  }, [player, lanes, mutedLanes, leftOut, waitMine, prefs.rhythmVariation]);

  const applied = growSpan ?? activeLoop(prefs);
  const appliedSpan = perf ? loopSpan(perf, applied) : null;
  const loopStart = appliedSpan?.start ?? null;
  const loopEnd = appliedSpan?.end ?? null;
  useEffect(() => {
    if (!player) return;
    console.info('dewidebug play-along loop applied', { start: loopStart, end: loopEnd });
    player.setLoop(
      loopStart !== null && loopEnd !== null ? { start: loopStart, end: loopEnd } : null,
    );
  }, [player, loopStart, loopEnd]);

  const takeKey = `${music.file}|${String(transpose)}|${String(loopStart)}|${String(loopEnd)}`;
  if (taken && taken.key !== takeKey) {
    console.info('dewidebug take dropped', {
      why: 'the file, the transposition or the loop changed',
      was: taken.key,
      now: takeKey,
    });
    setTaken(null);
  }
  const liveTake = taken?.key === takeKey ? taken.take : null;
  const beginTake = useEffectEvent((active: PianoPlayer) => {
    const loop = loopStart !== null && loopEnd !== null ? { start: loopStart, end: loopEnd } : null;
    recorder.begin({ from: active.position(), speed: active.speedNow(), loop, transpose });
  });
  const endTake = useEffectEvent((active: PianoPlayer) => {
    setNotesSoFar(0);
    setArmed(false);
    console.info('dewidebug take record disarmed: the take ended');
    const done = recorder.finish(active.position());
    if (done.notes.length === 0) {
      console.info('dewidebug take empty: keeping the earlier take', { kept: taken !== null });
      return;
    }
    setTaken({ take: done, key: takeKey });
  });
  useEffect(() => {
    if (!player || !recording) return;
    beginTake(player);
    const timer = window.setInterval(() => {
      setNotesSoFar(recorder.count);
    }, 200);
    return () => {
      window.clearInterval(timer);
      endTake(player);
    };
  }, [player, recording, recorder]);

  const growKey = growGoal ? `${growBy}:${growDir}` : 'off';
  useEffect(() => {
    if (!player) return;
    if (shuffle.consumeMove()) {
      console.info('dewidebug play-along loop goal follows the shuffle', {
        start: waitLoopStart,
        end: waitLoopEnd,
      });
      return;
    }
    console.info('dewidebug play-along loop goal', {
      start: waitLoopStart,
      end: waitLoopEnd,
      grow: growKey,
      epoch: growEpoch,
    });
    waitJumpTo(player.position());
    cleanGate.reset('loop changed');
  }, [player, waitLoopStart, waitLoopEnd, growKey, growEpoch, waitJumpTo, cleanGate, shuffle]);

  useEffect(() => {
    player?.setTranspose(transpose);
  }, [player, transpose]);

  useEffect(() => {
    player?.setSpeed(prefs.speed);
  }, [player, prefs.speed]);

  useEffect(() => {
    const ramp = prefs.ramp
      ? { step: prefs.rampStep, target: prefs.rampTarget, mode: prefs.rampMode }
      : null;
    console.info('dewidebug play-along ramp set', ramp);
    player?.setRamp(ramp);
  }, [player, prefs.ramp, prefs.rampStep, prefs.rampTarget, prefs.rampMode]);

  const planShuffle = useEffectEvent((wrapAt: number, speed: number, loop: Loop): WrapDecision => {
    if (cleanActive)
      cleanGate.plan(
        speed,
        { step: prefs.rampStep, target: prefs.rampTarget, mode: prefs.rampMode },
        loop,
        passProbe,
        cleanSettings,
      );
    setCleanShown(null);
    const step = shuffle.advanceAt(wrapAt);
    const bit = step ? bits.find((b) => b.id === step.bit) : undefined;
    const next = bit && perf ? loopSpan(perf, loopOf(bit)) : null;
    if (bit) {
      const bitLoop = loopOf(bit);
      updatePrefs((p) =>
        p.loopOn && p.loop !== null && sameLoop(p.loop, bitLoop)
          ? p
          : { ...p, loop: bitLoop, loopOn: true },
      );
    }
    console.info('dewidebug shuffle planned', {
      wrapAt,
      speed,
      from: loop,
      to: next,
      bit: step?.bit ?? null,
      pass: step?.pass ?? null,
    });
    return { speed, loop: next ?? loop };
  });

  useEffect(() => {
    if (!player || !perf || (!cleanActive && !growGoal && !shuffling)) return;
    const ramp = { step: prefs.rampStep, target: prefs.rampTarget, mode: prefs.rampMode };
    const goalSpan = growGoal ? loopSpan(perf, growGoal) : null;
    console.info('dewidebug wrap planner on', {
      clean: cleanActive ? cleanSettings : null,
      grow: growGoal ? { goal: growGoal, by: growBy, dir: growDir } : null,
      shuffle: shuffling,
      ramp,
    });
    player.setWrapPlanner((wrapAt, speed, loop) => {
      if (shuffling) return planShuffle(wrapAt, speed, loop);
      if (growGoal && goalSpan && !sameLoopSpan(loop, goalSpan)) {
        const check = passCheck(loop, cleanSettings.accuracy);
        const clean = check === null || check.empty || check.clean;
        const step = growLoop.advance(clean, growGoal, growBy, growDir, perf);
        console.info('dewidebug grow', {
          from: step.from,
          to: step.to,
          goal: growGoal,
          clean,
          accuracy: check?.accuracy ?? null,
          mode: playMode,
        });
        const next = loopSpan(perf, step.to);
        return next ? { speed, loop: next } : null;
      }
      if (!cleanActive) return null;
      const decision = cleanGate.plan(speed, ramp, loop, passProbe, cleanSettings);
      setCleanShown(decision ? { decision, loop } : null);
      return decision ? { speed: decision.to, loop } : null;
    });
    return () => {
      console.info('dewidebug wrap planner off');
      player.setWrapPlanner(null);
      cleanGate.reset('gate or settings changed');
      setCleanShown(null);
    };
  }, [
    player,
    perf,
    cleanActive,
    growGoal,
    growBy,
    growDir,
    growLoop,
    shuffling,
    playMode,
    passCheck,
    cleanGate,
    cleanSettings,
    passProbe,
    prefs.rampStep,
    prefs.rampTarget,
    prefs.rampMode,
  ]);

  useEffect(() => {
    player?.setCountIn(countIn);
  }, [player, countIn]);

  useEffect(() => {
    player?.setClick(prefs.click || prefs.drums, perBeat, prefs.drums);
  }, [player, prefs.click, perBeat, prefs.drums]);

  const { enabled: gapEnabled, play: gapPlay, mute: gapMute } = prefs.clickGap;
  useEffect(() => {
    player?.setClickGap({ enabled: gapEnabled, play: gapPlay, mute: gapMute });
  }, [player, gapEnabled, gapPlay, gapMute]);

  const baseBpm = perf?.baseBpm ?? null;
  useEffect(() => {
    const flushed = practice.attach(
      { pieceId, file: music.file, name: music.name, baseBpm },
      Date.now(),
    );
    if (flushed) onPracticeFlushed?.(flushed);
  }, [practice, pieceId, music.file, music.name, baseBpm, onPracticeFlushed]);

  useEffect(() => {
    if (playing) practice.play(Date.now(), prefs.speed);
    else practice.pause(Date.now());
  }, [practice, playing, prefs.speed]);

  const loopText = loopRangeText(perf, activeLoop(prefs), english);
  useEffect(() => {
    if (playing && loopText) practice.noteLoop(loopText);
  }, [practice, playing, loopText]);

  useEffect(
    () => () => {
      practice.pause(Date.now());
    },
    [practice],
  );

  const loopNow = activeLoop(prefs);
  const growing = growGoal !== null;
  useEffect(() => {
    if (!player) return;
    player.setPassListener((speed, passLoop) => {
      const settled = cleanActive ? cleanGate.takeSettled() : null;
      const anyKeyPass = !passRaisesBest.current;
      passRaisesBest.current = true;
      const cleanPass = passClean.current;
      passClean.current = undefined;
      const variedPass = passVaried.current;
      passVaried.current = prefs.rhythmVariation !== 'off';
      if (!loopNow && !shuffling) return;
      if (growing && !sameLoopSpan(passLoop, waitLoop)) {
        console.info('dewidebug grow: best not considered, the pass was only part of the loop', {
          pass: passLoop,
          goal: waitLoop,
          speed,
        });
        return;
      }
      if (playMode === 'wait') {
        console.info('dewidebug ribbon: the transport pass is left to the wait for me pass', {
          pass: passLoop,
        });
      } else {
        const passRange = perf ? loopFromSeconds(perf, passLoop) : null;
        if (passRange) creditRef.current(passRange, speed, 'whole loop pass');
        else
          console.info('dewidebug ribbon not counted: the loop pass is not on the beat grid', {
            pass: passLoop,
          });
      }
      const bit = perf ? findLoopBySpan(perf, bits, passLoop) : undefined;
      if (!bit) return;
      const hand = passHand.current;
      const coldAt = Date.now();
      const stored = coldFor(SOLE_USER, bit);
      const cold = coldVerdict({ stored, nowMs: coldAt, anyKey: anyKeyPass, varied: variedPass });
      if (cold.record) {
        const taken = coldTryOf(coldAt, speed, hand, cleanPass);
        console.info('dewidebug hard bit cold try', {
          name: bit.name,
          hand,
          speed,
          clean: cleanPass,
          day: taken.day,
          replaces: stored?.day,
        });
        setHardBitsData((data) => ({
          files: {
            ...(data?.files ?? {}),
            [music.file]: (data?.files[music.file] ?? bits).map((b) =>
              b.id === bit.id ? withCold(SOLE_USER, b, taken) : b,
            ),
          },
        }));
        api
          .putHardBitCold(pieceId, music.file, bit.id, taken)
          .then((saved) => {
            bitWriteSucceeded();
            const kept = saved.files[music.file]?.find((b) => b.id === bit.id)?.cold;
            if (!kept || kept.at === taken.at) return;
            console.info('dewidebug hard bit cold try: the server already held one for today', {
              name: bit.name,
              kept,
            });
            setHardBitsData((data) => ({
              files: {
                ...(data?.files ?? {}),
                [music.file]: (data?.files[music.file] ?? bits).map((b) =>
                  b.id === bit.id ? withCold(SOLE_USER, b, kept) : b,
                ),
              },
            }));
          })
          .catch((error: unknown) => {
            bitWriteFailed(`cold try ${bit.id}`, error);
          });
      } else {
        console.info('dewidebug hard bit cold try not recorded', {
          name: bit.name,
          hand,
          speed,
          why: cold.why,
        });
      }
      const best = bestFor(SOLE_USER, bit, hand);
      if (speed <= best + 1e-9) return;
      if (anyKeyPass) {
        console.info('dewidebug any key: best not raised, the pass was tapped on any key', {
          name: bit.name,
          hand,
          speed,
          best,
        });
        return;
      }
      if (variedPass) {
        console.info('dewidebug rhythm variation: best not raised, the pass was played varied', {
          name: bit.name,
          hand,
          speed,
          best,
          variation: prefs.rhythmVariation,
        });
        return;
      }
      if (settled && !settled.clean) {
        console.info('dewidebug clean gate: best not raised', {
          name: bit.name,
          hand,
          speed,
          best,
          accuracy: settled.accuracy,
        });
        return;
      }
      console.info('dewidebug hard bit new best', {
        name: bit.name,
        hand,
        from: best,
        to: speed,
      });
      setHardBitsData((data) => ({
        files: {
          ...(data?.files ?? {}),
          [music.file]: (data?.files[music.file] ?? bits).map((b) =>
            b.id === bit.id ? withBest(SOLE_USER, b, speed, hand) : b,
          ),
        },
      }));
      api
        .putHardBitBest(pieceId, music.file, bit.id, speed, hand)
        .then(bitWriteSucceeded, (error: unknown) => {
          bitWriteFailed(`best ${bit.id}`, error);
        });
    });
  }, [
    player,
    loopNow,
    bits,
    pieceId,
    music.file,
    setHardBitsData,
    bitWriteFailed,
    bitWriteSucceeded,
    cleanActive,
    cleanGate,
    growing,
    waitLoop,
    shuffling,
    perf,
    playMode,
    prefs.rhythmVariation,
  ]);

  const positionText = strings.playAlong.position;
  useEffect(() => {
    if (!player || !perf) return;
    let frame = 0;
    let shownBar = -1;
    const tick = () => {
      const position = player.position();
      const index = barAt(perf, position);
      const bar = perf.bars[index];
      if (index !== shownBar) {
        shownBar = index;
        setBarIndex(index);
      }
      if (readout.current) {
        readout.current.textContent = positionText(
          bar?.number ?? 1,
          clock(position),
          clock(perf.duration),
        );
      }
      if (player.active) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [player, perf, playing, prefs.position, barDocked, essentialsSlot, positionText]);

  const toggle = useCallback(() => {
    if (!player) return;
    if (player.active || player.starting) {
      player.pause();
      updatePrefs((p) => ({ ...p, position: player.position() }));
    } else {
      stopListening('the play-along is starting');
      setDrawMode(false);
      waitBeforePlay();
      cleanGate.setFloor(player.speed);
      player.play().catch((error: unknown) => {
        console.warn('dewidebug play-along could not start audio', { error: String(error) });
      });
    }
  }, [player, updatePrefs, waitBeforePlay, cleanGate]);

  const loopSwitchedOn = activeLoop(prefs) !== null;
  const sessionProbe = useRef<PlayAlongHandle>({
    playingLoop: () => false,
    pause: () => undefined,
  });
  useEffect(() => {
    sessionProbe.current = {
      playingLoop: () => player !== null && player.active && loopSwitchedOn,
      pause: () => {
        if (player && (player.active || player.starting)) toggle();
      },
    };
  }, [player, loopSwitchedOn, toggle]);
  useEffect(
    () =>
      sessionBridge.register({
        playingLoop: () => sessionProbe.current.playingLoop(),
        pause: () => {
          sessionProbe.current.pause();
        },
      }),
    [sessionBridge],
  );
  useEffect(
    () =>
      whenListeningStarts(() => {
        sessionProbe.current.pause();
      }),
    [],
  );

  const toggleRecord = useCallback(
    (how: 'button' | 'key') => {
      if (!recordAllowed) {
        console.info('dewidebug take record refused: Wait for me does not record', { how });
        return;
      }
      console.info('dewidebug take record', { armed: !armed, how });
      setArmed(!armed);
    },
    [armed, recordAllowed],
  );

  const replayTake = useCallback(() => {
    if (!player) return;
    if (replaying) {
      toggle();
      return;
    }
    if (!liveTake) {
      console.info('dewidebug take replay refused: there is no take');
      return;
    }
    setDrawMode(false);
    player.replayTake(liveTake).catch((error: unknown) => {
      console.warn('dewidebug take replay could not start', { error: String(error) });
    });
  }, [player, replaying, liveTake, toggle]);

  const seekTo = useCallback(
    (seconds: number) => {
      if (!player || !perf) return;
      const target = Math.min(Math.max(0, seconds), perf.duration);
      waitJumpTo(target);
      player.seek(target);
      resetClean('seek');
      const span = loopSpan(perf, growLoop.span);
      if (span && (target < span.start - 1e-6 || target >= span.end)) resetGrow('seek outside');
      if (!player.playing) updatePrefs((p) => ({ ...p, position: target }));
    },
    [player, perf, updatePrefs, waitJumpTo, resetClean, growLoop, resetGrow],
  );

  const selectBit = useCallback(
    (b: HardBit) => {
      console.info('dewidebug hard bit chosen', { name: b.name, from: b.from, to: b.to });
      const loop = loopOf(b);
      resetGrow('hard bit chosen');
      updatePrefs((p) => ({ ...p, loop, loopOn: true }));
      const span = perf ? loopSpan(perf, loop) : null;
      if (span && player && !player.playing) seekTo(span.start);
    },
    [updatePrefs, perf, player, seekTo, resetGrow],
  );

  const chooseBit = useCallback(
    (b: HardBit) => {
      shuffle.stop('a hard bit was chosen');
      selectBit(b);
    },
    [shuffle, selectBit],
  );

  const toggleShuffle = useCallback(() => {
    if (shuffling) {
      shuffle.stop('the shuffle button was pressed');
      return;
    }
    const step = shuffle.start(
      bits.map((b) => b.id),
      prefs.shufflePasses,
    );
    const first = step ? bits.find((b) => b.id === step.bit) : undefined;
    if (!first) return;
    if (prefs.grow) {
      console.info('dewidebug grow turned off: the shuffle was turned on');
      updatePrefs((p) => ({ ...p, grow: false }));
    }
    selectBit(first);
  }, [shuffling, shuffle, bits, prefs.shufflePasses, prefs.grow, updatePrefs, selectBit]);

  const setShufflePasses = useCallback(
    (shufflePasses: number) => {
      if (shuffling) shuffle.setPasses(shufflePasses);
      updatePrefs((p) => ({ ...p, shufflePasses }));
    },
    [shuffling, shuffle, updatePrefs],
  );

  useEffect(() => {
    if (bitsLoaded) shuffle.sync(bits.map((b) => b.id));
  }, [bits, bitsLoaded, shuffle]);

  useEffect(
    () => () => {
      shuffle.stop('the score was closed or changed');
    },
    [shuffle, pieceId, music.file],
  );

  const openLinkedBit = useEffectEvent((wanted: HardBit | undefined) => {
    const lost = lostBits.find((b) => b.id === openBit);
    if (wanted) chooseBit(wanted);
    else if (lost) {
      shuffle.stop('a hard bit with no certain place was opened');
      updatePrefs((p) => (p.loopOn ? { ...p, loopOn: false } : p));
      setLostOpened(lost);
    } else sessionBridge.itemGone(`/piece/${pieceId}`);
    onBitOpened?.();
  });
  useEffect(() => {
    if (openBit === null || !bitsLoaded || !perf || !player) return;
    const wanted = bits.find((b) => b.id === openBit);
    console.info('dewidebug hard bit opened from a link', {
      id: openBit,
      found: wanted?.name ?? null,
    });
    const timer = window.setTimeout(() => {
      openLinkedBit(wanted);
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [openBit, bitsLoaded, bits, perf, player]);

  const loopBitId = loopNow ? (bits.find((b) => sameLoop(b, loopNow))?.id ?? null) : null;
  useEffect(() => {
    if (!playing || replaying || loopBitId === null) return;
    console.info('dewidebug hard bit tried', { id: loopBitId });
    rememberBitTried(pieceId, music.file, loopBitId);
  }, [playing, replaying, loopBitId, pieceId, music.file]);

  const pausedAt = prefs.position;
  const unwarp = variation?.unwarp;
  const notationPosition = useCallback(() => {
    const played = player?.playing ? player.position() : (player?.position() ?? pausedAt);
    return unwarp ? unwarp(played) : played;
  }, [player, pausedAt, unwarp]);

  const stepBar = useCallback(
    (delta: -1 | 1) => {
      if (!player || !perf) return;
      const index = barAt(perf, player.position() + 0.001);
      const bar = perf.bars[Math.min(perf.bars.length - 1, Math.max(0, index + delta))];
      if (bar) seekTo(bar.start);
    },
    [player, perf, seekTo],
  );

  const seekBar = useCallback(
    (index: number) => {
      const bar = perf?.bars[index];
      console.info('dewidebug play-along seek to bar', { index, found: bar !== undefined });
      if (bar) seekTo(bar.start);
    },
    [perf, seekTo],
  );

  const chooseLoop = useCallback(
    (range: LoopRange, from: string) => {
      console.info('dewidebug play-along loop chosen', { ...range, from });
      shuffle.stop('the loop was chosen');
      resetGrow('loop chosen');
      updatePrefs((p) => ({ ...p, loop: range, loopOn: true }));
      const span = perf ? loopSpan(perf, range) : null;
      if (span && player && !player.playing) seekTo(span.start);
    },
    [perf, player, seekTo, updatePrefs, resetGrow, shuffle],
  );

  const setLoopFrom = useCallback(
    (at: BeatPoint, source: string) => {
      if (!perf) return;
      shuffle.stop('the loop start was moved');
      updatePrefs((p) => {
        const loop = loopFromPoint(perf, p.loop, at);
        console.info('dewidebug play-along loop from here', { at, loop, source });
        return { ...p, loop, loopOn: true };
      });
    },
    [perf, updatePrefs, shuffle],
  );

  const setLoopTo = useCallback(
    (at: BeatPoint, source: string) => {
      if (!perf) return;
      shuffle.stop('the loop end was moved');
      updatePrefs((p) => {
        const loop = loopToPoint(perf, p.loop, at);
        console.info('dewidebug play-along loop to here', { at, loop, source });
        return { ...p, loop, loopOn: true };
      });
    },
    [perf, updatePrefs, shuffle],
  );

  const toggleLoopOn = useCallback(
    (source: string) => {
      shuffle.stop('the loop was switched');
      updatePrefs((p) => {
        if (!p.loop) {
          console.info('dewidebug play-along loop toggle ignored: no loop set', { source });
          return p;
        }
        const loopOn = !p.loopOn;
        console.info('dewidebug play-along loop toggled', { loopOn, source });
        return { ...p, loopOn };
      });
    },
    [updatePrefs, shuffle],
  );

  const toggleCompact = useCallback(
    (source: string) => {
      if (small) {
        console.info('dewidebug play-along settings in the tools', { source });
        setSettingsHere((shown) => !shown);
        return;
      }
      if (distractionFree) {
        console.info('dewidebug play-along controls stay folded in distraction-free', { source });
        return;
      }
      updatePrefs((p) => {
        const compact = !p.compact;
        console.info('dewidebug play-along controls', { compact, source });
        return { ...p, compact };
      });
    },
    [updatePrefs, distractionFree, small],
  );

  const setSpeed = useCallback(
    (speed: number) => {
      const clamped = roundSpeed(clampSpeed(speed));
      resetClean('speed changed');
      updatePrefs((p) => ({ ...p, speed: clamped }));
    },
    [updatePrefs, resetClean],
  );

  const [picked, setPicked] = useState<{
    key: string;
    label: string;
    pitch: string;
    bar: number;
  } | null>(null);
  const [loopMenu, setLoopMenu] = useState<{
    x: number;
    y: number;
    from: BeatPoint;
    to: BeatPoint;
    source: string;
  } | null>(null);
  const closeLoopMenu = useCallback(() => {
    setLoopMenu(null);
  }, []);
  const saveHardBit = useCallback(
    (range: LoopRange, suggestedName: string): HardBit | null => {
      if (!perf || !bitsLoaded) {
        console.info('dewidebug hard bit not saved: the saved list has not loaded', {
          from: range.from,
          to: range.to,
        });
        return null;
      }
      const name = window.prompt(strings.playAlong.hardBitPrompt, suggestedName);
      if (!name?.trim()) {
        console.info('dewidebug hard bit not saved: no name given', { suggestedName });
        return null;
      }
      const bit: HardBit = {
        id: newId(),
        name: name.trim(),
        ...range,
        fromBar: perf.bars[range.from]?.number ?? 0,
        toBar: perf.bars[range.to]?.number ?? 0,
        bestSpeed: 0,
      };
      addBit(bit);
      return bit;
    },
    [perf, bitsLoaded, addBit],
  );
  const saveCurrentLoopAsHardBit = useCallback(() => {
    const loop = prefs.loop;
    if (!loop || !perf) return;
    const fromBar = perf.bars[loop.from]?.number ?? 0;
    const toBar = perf.bars[loop.to]?.number ?? 0;
    saveHardBit(loop, loopRangeText(perf, loop, units) ?? units.loopBars(fromBar, toBar));
  }, [prefs.loop, perf, saveHardBit]);
  const [ribbonMenu, setRibbonMenu] = useState<{ x: number; y: number; loop: LoopRange } | null>(
    null,
  );
  const closeRibbonMenu = useCallback(() => {
    setRibbonMenu(null);
  }, []);
  const chooseRibbon = useCallback(
    (ribbon: DrawnRibbon) => {
      const bit = bits.find((b) => sameLoop(b, ribbon.loop));
      console.info('dewidebug ribbon chosen', {
        key: ribbon.key,
        loop: ribbon.loop,
        hardBit: bit?.name ?? null,
      });
      if (bit) chooseBit(bit);
      else chooseLoop(ribbon.loop, 'ribbon');
    },
    [bits, chooseBit, chooseLoop],
  );
  const openRibbonMenu = useCallback(
    (ribbon: DrawnRibbon, x: number, y: number) => {
      const saved = bits.some((b) => sameLoop(b, ribbon.loop));
      if (saved || !bitsLoaded) {
        console.info('dewidebug ribbon menu not opened', {
          key: ribbon.key,
          alreadyAHardBit: saved,
          hardBitsLoaded: bitsLoaded,
        });
        return;
      }
      setRibbonMenu({ x, y, loop: ribbon.loop });
    },
    [bits, bitsLoaded],
  );
  const worst = useMemo(() => (perf ? worstRun(perf.bars, trouble) : null), [perf, trouble]);
  const saveWorstBars = useCallback(() => {
    if (!perf || !worst) {
      console.info('dewidebug heat worst bars not saved: no bar is hot', {
        bars: Object.keys(trouble).length,
      });
      return;
    }
    const from = perf.bars[worst.from]?.number ?? 0;
    const to = perf.bars[worst.to]?.number ?? 0;
    console.info('dewidebug heat worst bars', { from, to, peak: worst.peak });
    const range: LoopRange = { from: worst.from, to: worst.to };
    const existing = bits.find((b) => sameLoop(b, range));
    if (existing) {
      console.info('dewidebug heat worst bars already a hard bit', { name: existing.name });
      chooseBit(existing);
      return;
    }
    const bit = saveHardBit(range, strings.playAlong.worstName(from, to));
    if (bit) chooseBit(bit);
  }, [perf, worst, trouble, bits, saveHardBit, chooseBit]);
  const clearHeat = useCallback(() => {
    if (!window.confirm(strings.playAlong.clearHeatConfirm)) return;
    rememberTrouble(key, {});
    setTrouble({});
    console.info('dewidebug heat cleared', { file: music.file });
  }, [key, music.file]);
  const pickWritten = useCallback(
    (source: ScoreNote | null) => {
      if (!source || !perf) {
        setPicked(null);
        return;
      }
      const pitch = noteName(source.pitch, perf.keyFifths < 0);
      const bar = perf.bars.find((b) => b.measure === source.measure)?.number ?? source.measure + 1;
      setPicked({ key: noteKey(source), label: english.noteInBar(pitch, bar), pitch, bar });
    },
    [perf],
  );
  const pickNote = useCallback(
    (n: PerfNote | null) => {
      pickWritten(n?.source ?? null);
    },
    [pickWritten],
  );
  const pickedHand = useMemo(
    () =>
      picked && perf && lanes
        ? pickedHands({
            notes: playable ?? perf.notes,
            lanes,
            overrides: handOverrides ?? NO_HAND_OVERRIDES,
            key: picked.key,
          })
        : null,
    [picked, perf, lanes, playable, handOverrides],
  );
  const [handStatus, setHandStatus] = useState<{ key: string; status: HandSaveStatus } | null>(
    null,
  );
  const moveHands = useCallback(
    (action: HandAction, scope: HandScope) => {
      if (!picked || !pickedHand) return;
      if (!handMovesLoaded) {
        console.warn('dewidebug hand not saved: the saved hands have not loaded', picked);
        return;
      }
      const changes = handEdits(pickedHand, action, scope);
      if (changes.length === 0) {
        console.info('dewidebug hand move skipped: no note to change', {
          picked: picked.label,
          action,
          scope,
        });
        return;
      }
      const label = scope === 'chord' ? english.chordWith(picked.label) : picked.label;
      console.info('dewidebug hand move', {
        picked: picked.label,
        file: music.file,
        action,
        scope,
        side: pickedHand.side,
        notes: changes.map((c) => `${c.note}=${c.hand ?? 'auto'}`),
      });
      const edits = noteEdits(changes);
      const ticket = handSaves.current.begin(handMoves.data);
      latestHandSave.current = ticket;
      setHandMovesData((data) => applyNoteEdits(data ?? { files: {} }, music.file, edits).doc);
      setHandStatus({ key: picked.key, status: { kind: 'saving' } });
      api.putHands(pieceId, music.file, { notes: changes, label }).then(
        (saved) => {
          const settled = handSaves.current.succeeded(ticket, music.file, saved.notes);
          console.info('dewidebug hand move saved', { ticket, shownAgain: settled !== null });
          if (settled) setHandMovesData(() => settled);
          if (latestHandSave.current === ticket)
            setHandStatus({ key: picked.key, status: { kind: 'saved' } });
        },
        (error: unknown) => {
          const settled = handSaves.current.failed();
          console.warn('dewidebug hand move failed; showing the last confirmed hands', {
            ticket,
            error: String(error),
            shownAgain: settled !== null,
          });
          if (settled) setHandMovesData(() => settled);
          const why = error instanceof Error ? error.message : String(error);
          if (latestHandSave.current === ticket)
            setHandStatus({ key: picked.key, status: { kind: 'failed', why } });
          reloadHandMoves();
        },
      );
    },
    [
      picked,
      pickedHand,
      handMovesLoaded,
      handMoves.data,
      music.file,
      pieceId,
      setHandMovesData,
      reloadHandMoves,
    ],
  );
  const setFinger = useCallback(
    (finger: FingerText | null) => {
      if (!picked) return;
      if (!fingeringLoaded) {
        console.warn('dewidebug finger not saved: the saved fingering has not loaded', picked);
        return;
      }
      console.info('dewidebug finger set', { ...picked, finger, file: music.file });
      const change = { note: picked.key, finger, label: picked.label };
      const ticket = fingerSaves.current.begin(fingering.data);
      setFingeringData((data) => {
        const { [picked.key]: _was, ...rest } = data?.files[music.file] ?? {};
        const notes = finger === null ? rest : { ...rest, [picked.key]: finger };
        return { files: { ...(data?.files ?? {}), [music.file]: notes } };
      });
      api.putFinger(pieceId, music.file, change).then(
        (saved) => {
          const settled = fingerSaves.current.succeeded(ticket, music.file, saved.notes);
          console.info('dewidebug finger saved', { ticket, shownAgain: settled !== null });
          if (settled) setFingeringData(() => settled);
        },
        (error: unknown) => {
          const settled = fingerSaves.current.failed();
          console.warn('dewidebug finger save failed; showing the last confirmed fingering', {
            ticket,
            error: String(error),
            shownAgain: settled !== null,
          });
          if (settled) setFingeringData(() => settled);
          reloadFingering();
        },
      );
    },
    [
      picked,
      fingeringLoaded,
      fingering.data,
      music.file,
      pieceId,
      setFingeringData,
      reloadFingering,
    ],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const finger = picked && !drawMode ? fingerKeyOf(e) : null;
      if (finger === 'done') {
        e.preventDefault();
        console.info('dewidebug finger pick cleared', { key: e.key, picked: picked?.label });
        setPicked(null);
        return;
      }
      if (finger) {
        e.preventDefault();
        setFinger(finger === 'clear' ? null : finger);
        return;
      }
      const shortcut = shortcutOf(e);
      if (shortcut === 'playPause') {
        e.preventDefault();
        if (e.repeat) return;
        console.info('dewidebug play-along key', {
          key: e.key,
          target: (e.target as HTMLElement | null)?.tagName,
        });
        toggle();
      } else if (shortcut === 'slower') {
        setSpeed(stepSpeed(prefs.speed, -1));
      } else if (shortcut === 'faster') {
        setSpeed(stepSpeed(prefs.speed, 1));
      } else if (shortcut === 'previousBar') {
        stepBar(-1);
      } else if (shortcut === 'nextBar') {
        stepBar(1);
      } else if (shortcut === 'loopFromHere' && perf) {
        if (e.repeat) return;
        const at = beatPoint(perf, (player?.position() ?? prefs.position) + 0.001) ?? {
          bar: 0,
          beat: 0,
        };
        setLoopFrom(at, 'key');
      } else if (shortcut === 'loopToHere' && perf) {
        if (e.repeat) return;
        const pos = player?.position() ?? prefs.position;
        const at = lastBeatBefore(perf, pos) ?? beatPoint(perf, pos + 0.001) ?? { bar: 0, beat: 0 };
        setLoopTo(at, 'key');
      } else if (shortcut === 'toggleLoop') {
        if (e.repeat) return;
        toggleLoopOn('key');
      } else if (shortcut === 'toggleCompact') {
        if (e.repeat) return;
        toggleCompact('key');
      } else if (shortcut === 'recordTake') {
        if (e.repeat) return;
        toggleRecord('key');
      } else if (shortcut === 'selfCheckWrong') {
        if (e.repeat) return;
        if (playMode !== 'selfcheck') {
          console.info('dewidebug self-check key ignored: Self-check is not on', { playMode });
          return;
        }
        e.preventDefault();
        markWrong();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [
    toggle,
    setSpeed,
    stepBar,
    setLoopFrom,
    setLoopTo,
    toggleLoopOn,
    toggleCompact,
    toggleRecord,
    markWrong,
    playMode,
    perf,
    player,
    prefs.position,
    prefs.speed,
    picked,
    setFinger,
    drawMode,
  ]);

  if (loaded.error) {
    return (
      <section className="playalong" aria-label={tips.playAlong.panel}>
        <p className="error" data-testid="playalong-error">
          {strings.playAlong.couldNotRead(music.name, loaded.error)}
        </p>
      </section>
    );
  }
  if (!perf) {
    return (
      <section className="playalong" aria-label={tips.playAlong.panel}>
        <p className="muted playalong-loading">{strings.playAlong.reading(music.name)}</p>
      </section>
    );
  }

  const writtenPerf = scorePerf ?? perf;
  const varied = prefs.rhythmVariation !== 'off';
  const currentBeat = (): BeatPoint =>
    beatPoint(perf, (player?.position() ?? prefs.position) + 0.001) ?? { bar: 0, beat: 0 };
  const writtenKey = keyName(perf.keyFifths, perf.keyMinor);
  const playedKey = keyName(transposeFifths(perf.keyFifths, transpose), perf.keyMinor);
  const playOn = prefs.playOn ?? instrumentFor(perf.staves);
  const capo = playOn === 'guitar' ? capoFor(transpose) : null;
  const loopLabel = loopLabelText(perf, prefs.loop);
  const rampSettings: Ramp = {
    step: prefs.rampStep,
    target: prefs.rampTarget,
    mode: prefs.rampMode,
  };
  const nextRamp = prefs.ramp ? rampNextPercent(prefs.speed, rampSettings) : null;
  const rampDone = prefs.ramp && rampAtTarget(prefs.speed, rampSettings);
  const verdict =
    cleanActive && cleanShown && sameLoopSpan(cleanShown.loop, waitLoop)
      ? cleanShown.decision
      : null;
  const growEnds = growSpan ? loopEnds(perf, growSpan) : null;
  const growWhole = growSpan && growGoal ? isWhole(growSpan, growGoal, perf) : false;
  const growCount = growSpan && growGoal ? growProgress(growSpan, growGoal, growBy, perf) : null;
  const growReadout =
    growSpan && growEnds && growCount
      ? growWhole
        ? strings.playAlong.growWhole
        : strings.playAlong.growNow(
            growCount.done,
            growCount.total,
            growCount.unit === 'bar'
              ? units.growBars(growCount.total)
              : units.growBeats(growCount.total),
          )
      : null;
  const shuffleBit =
    shuffleSnapshot.bit !== null ? bits.find((b) => b.id === shuffleSnapshot.bit) : undefined;
  const shuffleLine =
    shuffling && shuffleBit ? (
      <span
        className="muted"
        data-testid="hard-bits-shuffle-now"
        data-bit={shuffleBit.id}
        data-pass={shuffleSnapshot.pass}
      >
        {strings.playAlong.shuffleNow(
          shuffleBit.name,
          shuffleSnapshot.pass,
          shuffleSnapshot.passes,
          shuffleSnapshot.left,
        )}
      </span>
    ) : null;
  const loopControls = (
    <span className="playalong-field playalong-loop" data-testid="playalong-loop">
      <LoopSwitch
        on={prefs.loopOn && prefs.loop !== null}
        disabled={!prefs.loop}
        onChange={(loopOn) => {
          shuffle.stop('the loop was switched');
          updatePrefs((p) => ({ ...p, loopOn }));
        }}
        testId="playalong-loop-on"
      />
      <strong className={prefs.loopOn ? '' : 'muted'}>{loopLabel}</strong>
      {growReadout && growSpan && growEnds && (
        <span
          className="muted"
          title={playMode === 'off' ? tips.playAlong.growUnjudged : undefined}
          data-testid="playalong-grow-now"
          data-from={growEnds.fromBar}
          data-to={growEnds.toBar}
          data-bars={growSpan.to - growSpan.from + 1}
          data-whole={growWhole}
        >
          {growReadout}
        </span>
      )}
      {folded && shuffleLine}
      {folded && shuffling && (
        <button
          type="button"
          className="btn small ghost"
          title={tips.playAlong.shuffleStop}
          data-testid="playalong-shuffle-stop"
          onClick={() => {
            console.info('dewidebug shuffle stopped from fewer controls', {
              bit: shuffleSnapshot.bit,
              pass: shuffleSnapshot.pass,
              passes: shuffleSnapshot.passes,
              left: shuffleSnapshot.left,
              loop: prefs.loop,
              loopOn: prefs.loopOn,
              playing,
            });
            shuffle.stop('the stop button in fewer controls was pressed');
          }}
        >
          {strings.playAlong.shuffleStop}
        </button>
      )}
      <button
        type="button"
        className="btn small ghost"
        title={tips.playAlong.fromHere}
        data-testid="playalong-from-here"
        onClick={() => {
          setLoopFrom(currentBeat(), 'button');
        }}
      >
        {strings.playAlong.fromHere}
      </button>
      <button
        type="button"
        className="btn small ghost"
        title={tips.playAlong.toHere}
        data-testid="playalong-to-here"
        onClick={() => {
          const at = lastBeatBefore(perf, player?.position() ?? prefs.position) ?? currentBeat();
          setLoopTo(at, 'button');
        }}
      >
        {strings.playAlong.toHere}
      </button>
      {prefs.loop && (
        <button
          type="button"
          className="btn small ghost"
          aria-label={tips.playAlong.clearLoop}
          data-testid="playalong-clear-loop"
          onClick={() => {
            shuffle.stop('the loop was cleared');
            updatePrefs((p) => ({ ...p, loop: null }));
          }}
        >
          ✕
        </button>
      )}
    </span>
  );

  const drawButton = (
    <button
      type="button"
      className="btn small ghost"
      data-testid="notation-draw"
      aria-pressed={drawMode}
      title={tips.notation.draw}
      onClick={() => {
        if (drawMode) {
          console.info('dewidebug draw mode off');
          setDrawMode(false);
          return;
        }
        if (player?.active || player?.starting) toggle();
        if (notatable && !prefs.notation) updatePrefs((p) => ({ ...p, notation: true }));
        console.info('dewidebug draw mode on', {
          file: music.file,
          zoom: notationZoom,
          notatable,
          pickedLetGo: picked?.label ?? null,
        });
        if (notatable) setNotationZoom((z) => Math.max(z, DRAW_MIN_ZOOM));
        chooseDrawSurface(notatable ? 'notation' : 'falling');
        setPicked(null);
        setDrawMode(true);
      }}
    >
      {strings.notation.draw}
    </button>
  );

  const essentialsOut = small && essentialsSlot !== null;
  const toStart = (
    <button
      type="button"
      className="btn small icon"
      aria-label={tips.playAlong.toStart}
      onClick={() => {
        const on = activeLoop(prefs);
        const from = on ? perf.bars[on.from] : undefined;
        seekTo(from?.start ?? 0);
      }}
    >
      ⏮
    </button>
  );
  const essentials = (
    <>
      <button
        type="button"
        className={`btn small ${playing ? 'coral' : 'primary'}`}
        data-testid="playalong-play"
        aria-pressed={playing}
        title={tips.playAlong.play}
        onClick={toggle}
      >
        {playing ? strings.common.pause : strings.common.play}
      </button>
      {!essentialsOut && toStart}
      <button
        type="button"
        className="btn small icon"
        aria-label={tips.playAlong.previousBar}
        title={tips.playAlong.previousBarTitle}
        onClick={() => {
          stepBar(-1);
        }}
      >
        ‹
      </button>
      <button
        type="button"
        className="btn small icon"
        aria-label={tips.playAlong.nextBar}
        title={tips.playAlong.nextBarTitle}
        onClick={() => {
          stepBar(1);
        }}
      >
        ›
      </button>
      <span className="playalong-readout" ref={readout} data-testid="playalong-position" />
    </>
  );

  const settingsHidden = small ? !settingsHere : prefs.compact;
  const playBar = (
    <>
      <div className="playalong-bar">
        {essentialsOut ? toStart : essentials}
        <button
          type="button"
          className="btn small ghost"
          aria-pressed={playMode === 'wait'}
          title={tips.playAlong.waitForMe}
          data-testid="playalong-wait"
          onClick={() => {
            const next = playMode === 'wait' ? 'off' : 'wait';
            console.info('dewidebug play-along mode', { mode: next });
            updatePrefs((p) => ({ ...p, playMode: next, waitForMe: next === 'wait' }));
          }}
        >
          {strings.playAlong.waitForMe}
        </button>
        <button
          type="button"
          className="btn small ghost"
          aria-pressed={playMode === 'rhythm'}
          title={tips.playAlong.rhythm}
          data-testid="playalong-rhythm"
          onClick={() => {
            const next = playMode === 'rhythm' ? 'off' : 'rhythm';
            console.info('dewidebug play-along mode', { mode: next });
            updatePrefs((p) => ({ ...p, playMode: next, waitForMe: false }));
          }}
        >
          {strings.playAlong.rhythm}
        </button>
        <button
          type="button"
          className="btn small ghost"
          aria-pressed={playMode === 'selfcheck'}
          title={tips.playAlong.selfCheck}
          data-testid="playalong-selfcheck"
          onClick={() => {
            const next = playMode === 'selfcheck' ? 'off' : 'selfcheck';
            console.info('dewidebug play-along mode', { mode: next });
            updatePrefs((p) => ({ ...p, playMode: next, waitForMe: false }));
          }}
        >
          {strings.playAlong.selfCheck}
        </button>
        <button
          type="button"
          className="btn small ghost"
          aria-pressed={armed && recordAllowed}
          disabled={!recordAllowed}
          title={recordAllowed ? tips.playAlong.record : tips.playAlong.recordNotInWait}
          data-testid="playalong-record"
          onClick={() => {
            toggleRecord('button');
          }}
        >
          {strings.playAlong.record}
        </button>
        <button
          type="button"
          className="btn small ghost"
          aria-pressed={replaying}
          disabled={(!liveTake && !replaying) || recording}
          title={liveTake || replaying ? tips.playAlong.myTake : tips.playAlong.myTakeEmpty}
          data-testid="playalong-take"
          onClick={replayTake}
        >
          {strings.playAlong.myTake}
        </button>
        {recording ? (
          <span
            className="playalong-take-status"
            data-testid="playalong-take-status"
            data-state="recording"
            data-notes={notesSoFar}
            role="status"
            title={tips.playAlong.takeRecording(notesSoFar)}
          >
            {strings.playAlong.recording(notesSoFar)}
          </span>
        ) : liveTake ? (
          <span
            className="playalong-take-status"
            data-testid="playalong-take-status"
            data-state="ready"
            data-notes={liveTake.notes.length}
            role="status"
            title={tips.playAlong.takeReady(
              liveTake.notes.length,
              clock(liveTake.to - liveTake.from),
            )}
          >
            {strings.playAlong.takeReady(liveTake.notes.length)}
          </span>
        ) : null}
        <span className="spacer" />
        <span
          className="playalong-field"
          title={tips.playAlong.lookAhead}
          data-testid="playalong-look-ahead"
        >
          <span className="playalong-label">{strings.playAlong.lookAhead}</span>
          <ZoomControl
            zoom={prefs.lookAhead}
            onZoom={(seconds) => {
              console.info('dewidebug look-ahead by button', {
                from: prefs.lookAhead,
                to: seconds,
              });
              setLookAhead(seconds);
            }}
            step={stepLookAhead}
            format={units.seconds}
            less={tips.playAlong.lookAheadLess}
            more={tips.playAlong.lookAheadMore}
            testId="playalong-look-ahead-value"
          />
        </span>
        {onPhone && notationXml && (
          <span className="playalong-field" title={tips.notation.zoom}>
            <span className="playalong-label">{strings.notation.zoom}</span>
            <ZoomControl
              zoom={notationZoom}
              onZoom={setNotationZoom}
              testId="notation-zoom-level"
            />
          </span>
        )}
        <span className="playalong-field playalong-speed" title={tips.playAlong.speed}>
          <span className="playalong-label">{strings.common.speed}</span>
          <button
            type="button"
            className="btn small icon"
            aria-label={tips.playAlong.slower}
            disabled={prefs.speed <= PLAY_ALONG_MIN_SPEED}
            onClick={() => {
              setSpeed(stepSpeed(prefs.speed, -1));
            }}
          >
            −
          </button>
          <input
            type="range"
            min={PLAY_ALONG_MIN_SPEED * 100}
            max={PLAY_ALONG_MAX_SPEED * 100}
            step={PLAY_ALONG_SPEED_STEP * 100}
            value={speedPercent(prefs.speed)}
            aria-label={tips.playAlong.speedLabel}
            onChange={(e) => {
              setSpeed(Number(e.target.value) / 100);
            }}
          />
          <button
            type="button"
            className="btn small icon"
            aria-label={tips.playAlong.faster}
            disabled={prefs.speed >= PLAY_ALONG_MAX_SPEED}
            onClick={() => {
              setSpeed(stepSpeed(prefs.speed, 1));
            }}
          >
            +
          </button>
          <PercentInput
            value={prefs.speed}
            min={PLAY_ALONG_MIN_SPEED}
            max={PLAY_ALONG_MAX_SPEED}
            step={PLAY_ALONG_SPEED_STEP}
            label={tips.playAlong.exactSpeed}
            testId="playalong-speed"
            onChange={setSpeed}
          />
        </span>
        <span
          className="playalong-field playalong-ramp"
          title={
            shuffling
              ? tips.playAlong.shuffleHoldsRamp
              : tips.playAlong.ramp(
                  speedPercentExact(prefs.rampStep),
                  speedPercent(prefs.rampTarget),
                  prefs.rampMode,
                )
          }
        >
          <label className="playalong-field">
            <input
              type="checkbox"
              checked={prefs.ramp}
              disabled={shuffling}
              data-testid="playalong-ramp"
              onChange={(e) => {
                const ramp = e.target.checked;
                if (ramp) cleanGate.setFloor(prefs.speed);
                updatePrefs((p) => ({ ...p, ramp }));
              }}
            />
            {strings.playAlong.ramp}
          </label>
          {prefs.ramp && (
            <>
              <span className="playalong-ramp-part">
                <span className="muted">{units.by}</span>
                <PercentInput
                  value={prefs.rampStep}
                  min={RAMP_MIN_STEP}
                  max={RAMP_MAX_STEP}
                  step="any"
                  label={tips.playAlong.rampStep[prefs.rampMode]}
                  testId="playalong-ramp-step"
                  onChange={(rampStep) => {
                    updatePrefs((p) => ({ ...p, rampStep }));
                  }}
                />
              </span>
              <Choice
                title={tips.playAlong.rampMode}
                value={prefs.rampMode}
                options={RAMP_MODES.map((mode) => ({
                  value: mode,
                  label: strings.playAlong.rampModes[mode],
                  tip: tips.playAlong.rampModes[mode],
                }))}
                testId="playalong-ramp-mode"
                onChange={(rampMode) => {
                  updatePrefs((p) => ({ ...p, rampMode }));
                }}
              />
              <span className="playalong-ramp-part">
                <span className="muted">{units.upTo}</span>
                <PercentInput
                  value={prefs.rampTarget}
                  min={PLAY_ALONG_MIN_SPEED}
                  max={PLAY_ALONG_MAX_SPEED}
                  step={PLAY_ALONG_SPEED_STEP}
                  label={tips.playAlong.rampTarget}
                  testId="playalong-ramp-target"
                  onChange={(rampTarget) => {
                    updatePrefs((p) => ({ ...p, rampTarget: roundSpeed(rampTarget) }));
                  }}
                />
              </span>
              {verdict ? (
                <span
                  className="muted playalong-ramp-next"
                  data-testid="playalong-clean-verdict"
                  data-verdict={verdict.verdict}
                  data-accuracy={accuracyPercent(verdict)}
                  title={tips.playAlong.cleanVerdict(accuracyPercent(verdict))}
                >
                  {verdictText(verdict, playMode === 'selfcheck')}
                </span>
              ) : (
                !shuffling && (
                  <>
                    {nextRamp !== null && (
                      <span
                        className="muted playalong-ramp-next"
                        data-testid="playalong-ramp-next"
                        title={tips.playAlong.rampNext(nextRamp)}
                      >
                        {units.nextPass(nextRamp)}
                      </span>
                    )}
                    {rampDone && (
                      <span
                        className="muted playalong-ramp-next"
                        data-testid="playalong-ramp-done"
                        title={tips.playAlong.rampDone}
                      >
                        {strings.playAlong.rampDone(speedPercent(prefs.rampTarget))}
                      </span>
                    )}
                  </>
                )
              )}
            </>
          )}
        </span>
        {prefs.ramp && (
          <span
            className="playalong-field playalong-clean"
            title={cleanReady ? tips.playAlong.clean : tips.playAlong.cleanNeedsRhythm}
          >
            <label className="playalong-field">
              <input
                type="checkbox"
                checked={prefs.cleanGate}
                disabled={!cleanReady}
                data-testid="playalong-clean"
                onChange={(e) => {
                  const checked = e.target.checked;
                  updatePrefs((p) => ({ ...p, cleanGate: checked }));
                }}
              />
              {strings.playAlong.clean}
            </label>
            <span className="playalong-ramp-part">
              <span className="muted">{units.atLeast}</span>
              <PercentInput
                value={prefs.cleanAccuracy}
                min={CLEAN_MIN_ACCURACY}
                max={CLEAN_MAX_ACCURACY}
                step={CLEAN_ACCURACY_STEP}
                label={tips.playAlong.cleanAccuracy}
                testId="playalong-clean-accuracy"
                disabled={!cleanReady}
                onChange={(cleanAccuracy) => {
                  updatePrefs((p) => ({
                    ...p,
                    cleanAccuracy: Math.round(cleanAccuracy * 100) / 100,
                  }));
                }}
              />
            </span>
            <span className="playalong-ramp-part">
              <CountInput
                value={prefs.cleanRuns}
                min={CLEAN_MIN_RUNS}
                max={CLEAN_MAX_RUNS}
                label={tips.playAlong.cleanRuns}
                testId="playalong-clean-runs"
                disabled={!cleanReady}
                onChange={(cleanRuns) => {
                  updatePrefs((p) => ({ ...p, cleanRuns }));
                }}
              />
              <span className="muted">{units.inARow}</span>
            </span>
            <Choice
              title={tips.playAlong.cleanMiss}
              value={prefs.cleanMiss}
              options={CLEAN_MISSES.map((miss) => ({
                value: miss,
                label: strings.playAlong.cleanMiss[miss],
                tip: tips.playAlong.cleanMisses[miss],
              }))}
              testId="playalong-clean-miss"
              disabled={!cleanReady}
              onChange={(cleanMiss) => {
                updatePrefs((p) => ({ ...p, cleanMiss }));
              }}
            />
          </span>
        )}
        {folded && loopControls}
        {(small || !distractionFree) && (
          <button
            type="button"
            className="btn small ghost"
            aria-pressed={settingsHidden}
            title={tips.playAlong.compact}
            data-testid="playalong-compact"
            onClick={() => {
              toggleCompact('button');
            }}
          >
            {settingsHidden ? strings.playAlong.moreControls : strings.playAlong.fewerControls}
          </button>
        )}
      </div>
      {playMode !== 'off' ? (
        <WaitForMeBar
          wait={wait}
          playing={playing}
          flats={transposeFifths(perf.keyFifths, transpose) < 0}
          midiSound={prefs.midiSound}
          midiDevice={prefs.midiDevice}
          onMidiSound={(midiSound) => {
            updatePrefs((p) => ({ ...p, midiSound }));
          }}
          onMidiDevice={(midiDevice) => {
            updatePrefs((p) => ({ ...p, midiDevice }));
          }}
          onAnyKey={(anyKey) => {
            console.info('dewidebug play-along any key chosen', { anyKey });
            updatePrefs((p) => ({ ...p, anyKey }));
          }}
          onFromMemory={(fromMemory) => {
            console.info('dewidebug play-along from memory chosen', { fromMemory, scoreBeside });
            updatePrefs((p) => ({ ...p, fromMemory }));
          }}
          scoreBeside={scoreBeside}
        />
      ) : (
        <MidiStatusBar
          wait={wait}
          midiSound={prefs.midiSound}
          midiDevice={prefs.midiDevice}
          onMidiSound={(midiSound) => {
            updatePrefs((p) => ({ ...p, midiSound }));
          }}
          onMidiDevice={(midiDevice) => {
            updatePrefs((p) => ({ ...p, midiDevice }));
          }}
        />
      )}
    </>
  );

  const settingRows = (
    <>
      <div className="playalong-bar playalong-settings" data-testid="playalong-loop-row">
        {!folded && loopControls}
        <label className="playalong-field" title={tips.playAlong.countIn}>
          <input
            type="checkbox"
            checked={prefs.countIn}
            data-testid="playalong-countin"
            onChange={(e) => {
              const countIn = e.target.checked;
              updatePrefs((p) => ({ ...p, countIn }));
            }}
          />
          {strings.playAlong.countIn}
        </label>
        <select
          className="playalong-countin-length"
          value={String(prefs.countInBeats ?? 'bar')}
          disabled={!prefs.countIn}
          title={tips.playAlong.countInLength}
          aria-label={tips.playAlong.countInLength}
          data-testid="playalong-countin-length"
          onChange={(e) => {
            const value = e.target.value;
            const countInBeats = value === 'bar' ? 'bar' : Number(value);
            console.info('dewidebug play-along count-in length', { countInBeats });
            updatePrefs((p) => ({ ...p, countInBeats }));
          }}
        >
          <option value="bar">{strings.playAlong.countInBar}</option>
          {Array.from({ length: COUNT_IN_MAX_BEATS }, (_, i) => i + 1).map((n) => (
            <option key={n} value={String(n)}>
              {strings.playAlong.countInBeats(n)}
            </option>
          ))}
        </select>
        <label className="playalong-field" title={tips.playAlong.click}>
          <input
            type="checkbox"
            checked={prefs.click}
            data-testid="playalong-click"
            onChange={(e) => {
              const click = e.target.checked;
              updatePrefs((p) => ({ ...p, click }));
            }}
          />
          {strings.playAlong.click}
        </label>
        <label className="playalong-field" title={tips.playAlong.drums}>
          <input
            type="checkbox"
            checked={prefs.drums}
            data-testid="playalong-drums"
            onChange={(e) => {
              const drums = e.target.checked;
              updatePrefs((p) => ({ ...p, drums }));
            }}
          />
          {strings.playAlong.drums}
        </label>
        {prefs.drums && groove && (
          <span
            className="muted playalong-field"
            title={tips.playAlong.groove}
            data-testid="playalong-groove"
            data-groove={groove}
          >
            {strings.metronome.grooves[groove]}
          </span>
        )}
        {(prefs.click || prefs.drums) && (
          <span className="playalong-field" title={tips.playAlong.perBeat}>
            <span className="playalong-label">{strings.playAlong.perBeat}</span>
            <NoteValues
              value={perBeat}
              auto
              label={tips.playAlong.perBeat}
              testId="playalong-per-beat"
              onChange={(next) => {
                console.info('dewidebug play-along per beat chosen', { from: perBeat, to: next });
                updatePrefs((p) => ({ ...p, perBeat: next }));
              }}
            />
          </span>
        )}
        {(prefs.click || prefs.drums) && (
          <label className="playalong-field" title={tips.playAlong.gap}>
            <input
              type="checkbox"
              checked={prefs.clickGap.enabled}
              data-testid="playalong-gap"
              onChange={(e) => {
                const enabled = e.target.checked;
                console.info('dewidebug play-along gap toggled', { enabled });
                updatePrefs((p) => ({ ...p, clickGap: { ...p.clickGap, enabled } }));
              }}
            />
            {strings.playAlong.gap}
          </label>
        )}
        {(prefs.click || prefs.drums) && prefs.clickGap.enabled && (
          <span className="playalong-field">
            <span className="playalong-label">{strings.metronome.gapOn}</span>
            <CountInput
              value={prefs.clickGap.play}
              min={GAP_MIN_BARS}
              max={GAP_MAX_BARS}
              label={tips.metronome.gapPlay}
              testId="playalong-gap-play"
              onChange={(play) => {
                updatePrefs((p) => ({ ...p, clickGap: { ...p.clickGap, play } }));
              }}
            />
            <span className="muted">{units.barsOn}</span>
            <span className="playalong-label">{strings.metronome.gapOff}</span>
            <CountInput
              value={prefs.clickGap.mute}
              min={GAP_MIN_BARS}
              max={GAP_MAX_BARS}
              label={tips.metronome.gapMute}
              testId="playalong-gap-mute"
              onChange={(mute) => {
                updatePrefs((p) => ({ ...p, clickGap: { ...p.clickGap, mute } }));
              }}
            />
            <span className="muted">{units.barsOff}</span>
          </span>
        )}
        <label className="playalong-field" title={tips.playAlong.grow}>
          <input
            type="checkbox"
            checked={prefs.grow}
            disabled={!prefs.loop || !prefs.loopOn}
            aria-label={tips.playAlong.growLabel}
            data-testid="playalong-grow"
            onChange={(e) => {
              const grow = e.target.checked;
              console.info('dewidebug play-along grow toggled', { grow });
              if (grow) shuffle.stop('grow was turned on');
              updatePrefs((p) => ({ ...p, grow }));
            }}
          />
          {strings.playAlong.grow}
        </label>
        {prefs.grow && (
          <>
            <Choice
              title={tips.playAlong.growBy}
              value={prefs.growBy}
              options={GROW_BYS.map((by) => ({
                value: by,
                label: strings.playAlong.growBy[by],
              }))}
              testId="playalong-grow-by"
              onChange={(growBy) => {
                updatePrefs((p) => ({ ...p, growBy }));
              }}
            />
            <Choice
              title={tips.playAlong.growDir}
              value={prefs.growDir}
              options={GROW_DIRS.map((dir) => ({
                value: dir,
                label: strings.playAlong.growDir[dir],
              }))}
              testId="playalong-grow-dir"
              onChange={(growDir) => {
                updatePrefs((p) => ({ ...p, growDir }));
              }}
            />
          </>
        )}
      </div>
      <div
        className="playalong-parts playalong-bits playalong-settings"
        aria-label={tips.playAlong.hardBits}
        data-testid="hard-bits"
      >
        {bitWriteFailure === null ? (
          <span className="playalong-field">{strings.playAlong.hardBits}</span>
        ) : (
          <span
            className="playalong-field error"
            role="status"
            title={tips.playAlong.hardBitsNotSaved(bitWriteFailure)}
            data-testid="hard-bits-write-error"
          >
            {strings.playAlong.hardBitsNotSaved}
          </span>
        )}
        {hardBits.error && !bitsLoaded && (
          <span className="error small-print" data-testid="hard-bits-error">
            {strings.playAlong.hardBitsFailed} {units.message(hardBits.error)}{' '}
            <button type="button" className="btn small ghost" onClick={reloadHardBits}>
              {strings.common.retry}
            </button>
          </span>
        )}
        {bitsLoaded && bits.length === 0 && lostBits.length === 0 && (
          <span className="muted small-print">{strings.playAlong.hardBitsEmpty}</span>
        )}
        {bits.map((b) => {
          const on = activeLoop(prefs);
          const active = sameLoop(on, b);
          const bitEnds = loopEnds(perf, b);
          const bitKey = prefs.ribbons ? rangeKey(perf.bars, loopOf(b)) : null;
          const bitPasses = bitKey === null ? 0 : (looped[bitKey]?.passes ?? 0);
          return (
            <span key={b.id} className="playalong-part" data-testid="hard-bit">
              <button
                type="button"
                className="btn small ghost"
                aria-pressed={active}
                title={
                  bitEnds && !bitEnds.whole
                    ? tips.playAlong.hardBitBeats(
                        bitEnds.fromBar,
                        bitEnds.fromBeat,
                        bitEnds.toBar,
                        bitEnds.toBeat,
                      )
                    : tips.playAlong.hardBit(b.fromBar, b.toBar)
                }
                onClick={() => {
                  chooseBit(b);
                }}
              >
                {b.name}
              </button>
              <span
                className="muted small-print hard-bit-best"
                data-testid="hard-bit-best"
                data-varied={varied}
                title={varied ? tips.playAlong.variationNoBest : undefined}
              >
                {bestChip(b)}
              </span>
              <TempoHistory
                pieceId={pieceId}
                historyKey={bestKeyOf(pieceId, music.file, b.id)}
                kind="bit"
                name={b.name}
                target={null}
              />
              <span className="hard-bit-extras">
                {b.cold && (
                  <span
                    className="muted small-print playalong-cold"
                    data-testid="hard-bit-cold"
                    data-speed={b.cold.speed}
                    data-hand={b.cold.hand}
                    data-day={b.cold.day}
                    data-clean={b.cold.clean === undefined ? 'unknown' : String(b.cold.clean)}
                    title={coldTip(b.cold, nowMs)}
                  >
                    {coldChip(b.cold)}
                  </span>
                )}
                {bitPasses > 0 && (
                  <span
                    className="muted small-print"
                    data-testid="hard-bit-count"
                    title={tips.playAlong.ribbonBitCount(bitPasses)}
                  >
                    {strings.playAlong.ribbonCount(bitPasses)}
                  </span>
                )}
              </span>
              <button
                type="button"
                className="btn small ghost icon part-toggle"
                aria-label={tips.playAlong.forget(b.name)}
                onClick={() => {
                  forgetBit(b);
                }}
              >
                ✕
              </button>
            </span>
          );
        })}
        <LostHardBits bits={lostBits} onForget={forgetBit} />
        {bitsLoaded && prefs.loop && !bits.some((b) => sameLoop(b, prefs.loop)) && (
          <button
            type="button"
            className="btn small sun"
            data-testid="save-hard-bit"
            onClick={saveCurrentLoopAsHardBit}
          >
            {strings.playAlong.saveHardBit}
          </button>
        )}
        <button
          type="button"
          className="btn small ghost"
          data-testid="save-worst-bars"
          disabled={!bitsLoaded || worst === null}
          title={worst === null ? tips.playAlong.saveWorstEmpty : undefined}
          onClick={saveWorstBars}
        >
          {strings.playAlong.saveWorst}
        </button>
        <button
          type="button"
          className="btn small ghost"
          data-testid="clear-heat"
          disabled={Object.keys(trouble).length === 0}
          onClick={clearHeat}
        >
          {strings.playAlong.clearHeat}
        </button>
        {bits.length > 0 && (
          <button
            type="button"
            className="btn small ghost"
            aria-pressed={shuffling}
            disabled={bits.length < 2 && !shuffling}
            title={bits.length < 2 ? tips.playAlong.shuffleNeedsTwo : tips.playAlong.shuffle}
            data-testid="hard-bits-shuffle"
            onClick={toggleShuffle}
          >
            {strings.playAlong.shuffle}
          </button>
        )}
        {shuffling && (
          <span className="playalong-field">
            <span>{strings.playAlong.shufflePasses}</span>
            <CountInput
              value={prefs.shufflePasses}
              min={SHUFFLE_MIN_PASSES}
              max={SHUFFLE_MAX_PASSES}
              label={tips.playAlong.shufflePasses}
              testId="hard-bits-shuffle-passes"
              onChange={setShufflePasses}
            />
            <span className="muted">{units.passesEach}</span>
          </span>
        )}
        <label className="playalong-field" title={tips.playAlong.rhythmVariation}>
          <span className="playalong-label">{strings.playAlong.rhythmVariation}</span>
          <select
            value={prefs.rhythmVariation}
            aria-label={tips.playAlong.rhythmVariation}
            data-testid="playalong-variation"
            data-pairs={variation.pairs.length}
            onChange={(e) => {
              const chosen = RhythmVariation.safeParse(e.target.value);
              if (!chosen.success) return;
              console.info('dewidebug play-along rhythm variation chosen', {
                from: prefs.rhythmVariation,
                to: chosen.data,
              });
              updatePrefs((p) => ({ ...p, rhythmVariation: chosen.data }));
            }}
          >
            {RHYTHM_VARIATIONS.map((v) => (
              <option key={v} value={v} title={tips.playAlong.rhythmVariations[v]}>
                {strings.playAlong.rhythmVariations[v]}
              </option>
            ))}
          </select>
        </label>
        {varied && (
          <span
            className="muted small-print playalong-variation-note"
            data-testid="playalong-variation-note"
            title={tips.playAlong.variationNoBest}
          >
            {strings.playAlong.variationNoBest}
          </span>
        )}
        <Choice
          label={strings.playAlong.playStyle}
          title={tips.playAlong.playStyle}
          value={prefs.playStyle}
          options={PLAY_STYLES.map((style) => ({
            value: style,
            label: strings.playAlong.playStyles[style],
            tip: tips.playAlong.playStyles[style],
          }))}
          testId="playalong-play-style"
          help={strings.playAlong.playStyleHelp}
          note={interpreted && playedByLine(interpreted.played)}
          onChange={(playStyle) => {
            updatePrefs((p) => ({ ...p, playStyle }));
          }}
        />
        {!folded && shuffleLine}
      </div>
      <div className="playalong-bar playalong-settings" data-testid="playalong-piece-row">
        <span className="playalong-field" data-testid="playalong-transpose">
          <span className="playalong-label">{strings.playAlong.key}</span>
          <button
            type="button"
            className="btn small icon"
            aria-label={tips.playAlong.down}
            disabled={transpose <= -MAX_TRANSPOSE}
            onClick={() => {
              onTranspose(transpose - 1);
            }}
          >
            −
          </button>
          <span className="playalong-key" data-testid="playalong-key">
            {transpose === 0 ? (
              <strong>{writtenKey}</strong>
            ) : (
              <>
                <span className="muted">{units.writtenIn}</span> <strong>{writtenKey}</strong>
                <span aria-hidden="true">→</span> <span className="muted">{units.now}</span>{' '}
                <strong>{playedKey}</strong>
              </>
            )}{' '}
            <span className="muted">({signedSemitones(transpose)})</span>
          </span>
          <button
            type="button"
            className="btn small icon"
            aria-label={tips.playAlong.up}
            disabled={transpose >= MAX_TRANSPOSE}
            onClick={() => {
              onTranspose(transpose + 1);
            }}
          >
            +
          </button>
          {transpose !== 0 && (
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                onTranspose(0);
              }}
            >
              {strings.playAlong.reset}
            </button>
          )}
          {capo !== null && (
            <span
              className="playalong-capo"
              data-testid="playalong-capo"
              title={tips.playAlong.capo(capo, playedKey)}
            >
              {strings.playAlong.capo(capo)}
            </span>
          )}
        </span>
        <Choice
          label={strings.playAlong.playOn}
          title={tips.playAlong.playOn}
          value={prefs.playOn ?? 'auto'}
          options={(['auto', ...INSTRUMENTS] as const).map((i) => ({
            value: i,
            label: strings.playAlong.playOnModes[i],
            tip: tips.playAlong.playOnModes[i],
          }))}
          testId="playalong-play-on"
          help={strings.playAlong.playOnHelp}
          note={
            prefs.playOn === null
              ? strings.playAlong.autoChose(
                  strings.playAlong.playOnModes[playOn],
                  playOn === 'guitar' ? units.autoWhy.guitarPart : units.autoWhy.noGuitarPart,
                )
              : null
          }
          onChange={(next) => {
            updatePrefs((p) => ({ ...p, playOn: next === 'auto' ? null : next }));
          }}
        />
        {fileCheck && <FileCheckLine check={fileCheck} />}
        <span className="playalong-field" data-testid="playalong-export">
          <span className="playalong-label">{strings.playAlong.export}</span>
          <button
            type="button"
            className="btn small ghost"
            disabled={!sourceXml}
            title={tips.playAlong.exportXml(playedKey)}
            onClick={() => {
              if (!sourceXml) return;
              const xml = transposeMusicXml(sourceXml, transpose, perf.keyFifths);
              download(
                exportName(music.name, transpose, 'musicxml'),
                xml,
                'application/vnd.recordare.musicxml+xml',
              );
            }}
          >
            {strings.playAlong.exportXml}
          </button>
          <button
            type="button"
            className="btn small ghost"
            title={tips.playAlong.exportMidi(playedKey)}
            onClick={() => {
              download(
                exportName(music.name, transpose, 'mid'),
                performanceToMidi(writtenPerf, transpose),
                'audio/midi',
              );
            }}
          >
            {strings.playAlong.exportMidi}
          </button>
        </span>
      </div>
      <div className="playalong-bar playalong-settings" data-testid="playalong-show-row">
        {notatable && (
          <label className="playalong-field">
            <input
              type="checkbox"
              checked={prefs.notation}
              data-testid="playalong-notation"
              onChange={(e) => {
                const notation = e.target.checked;
                updatePrefs((p) => ({ ...p, notation }));
              }}
            />
            {strings.playAlong.notation}
          </label>
        )}
        {!small && drawButton}
        <label className="playalong-field">
          <input
            type="checkbox"
            checked={prefs.names}
            data-testid="playalong-names"
            onChange={(e) => {
              const names = e.target.checked;
              updatePrefs((p) => ({ ...p, names }));
            }}
          />
          {strings.playAlong.noteNames}
        </label>
        <label className="playalong-field" title={tips.playAlong.suggest}>
          <input
            type="checkbox"
            checked={prefs.suggest}
            data-testid="playalong-suggest"
            onChange={(e) => {
              const suggest = e.target.checked;
              updatePrefs((p) => ({ ...p, suggest }));
            }}
          />
          {strings.playAlong.suggest}
        </label>
        {suggestHelp.button}
        {suggestHelp.text}
        {pianoPlay && (
          <label className="playalong-field" title={tips.playAlong.showHands}>
            <input
              type="checkbox"
              checked={prefs.hands}
              data-testid="playalong-hands"
              onChange={(e) => {
                const hands = e.target.checked;
                console.info('dewidebug hands shown', { on: hands });
                updatePrefs((p) => ({ ...p, hands }));
              }}
            />
            {strings.playAlong.showHands}
          </label>
        )}
        {playOn === 'guitar' && (
          <label className="playalong-field" title={tips.playAlong.fretboard}>
            <input
              type="checkbox"
              checked={prefs.fretboard}
              data-testid="playalong-fretboard"
              onChange={(e) => {
                const fretboard = e.target.checked;
                console.info('dewidebug fretboard shown', { on: fretboard });
                updatePrefs((p) => ({ ...p, fretboard }));
              }}
            />
            {strings.playAlong.fretboard}
          </label>
        )}
        <label className="playalong-field" title={tips.playAlong.chordNames}>
          <input
            type="checkbox"
            checked={prefs.chords}
            data-testid="playalong-chords"
            onChange={(e) => {
              const chords = e.target.checked;
              console.info('dewidebug chord names', { on: chords });
              updatePrefs((p) => ({ ...p, chords }));
            }}
          />
          {strings.playAlong.chordNames}
        </label>
        <label className="playalong-field" title={tips.playAlong.tails}>
          <input
            type="checkbox"
            checked={prefs.tails}
            data-testid="playalong-tails"
            onChange={(e) => {
              const tails = e.target.checked;
              updatePrefs((p) => ({ ...p, tails }));
            }}
          />
          {strings.playAlong.tails}
        </label>
        <label className="playalong-field" title={tips.playAlong.heat}>
          <input
            type="checkbox"
            checked={prefs.heat}
            data-testid="playalong-heat"
            onChange={(e) => {
              const heat = e.target.checked;
              console.info('dewidebug heat shown', { on: heat });
              updatePrefs((p) => ({ ...p, heat }));
            }}
          />
          {strings.playAlong.heat}
        </label>
        <label className="playalong-field" title={tips.playAlong.ribbons}>
          <input
            type="checkbox"
            checked={prefs.ribbons}
            data-testid="playalong-ribbons"
            onChange={(e) => {
              const ribbons = e.target.checked;
              console.info('dewidebug ribbons shown', { on: ribbons });
              updatePrefs((p) => ({ ...p, ribbons }));
            }}
          />
          {strings.playAlong.ribbons}
        </label>
        {samples && <span className="muted small-print">{samples.text}</span>}
        <label className="playalong-field">
          <input
            type="checkbox"
            checked={prefs.full}
            onChange={(e) => {
              const full = e.target.checked;
              updatePrefs((p) => ({ ...p, full }));
            }}
          />
          {strings.playAlong.fullKeyboard}
        </label>
      </div>
      <div className="playalong-parts playalong-settings" aria-label={tips.playAlong.parts}>
        <Choice
          label={strings.playAlong.hands}
          title={tips.playAlong.showHands}
          value={prefs.byHand === null ? 'auto' : prefs.byHand ? 'hands' : 'parts'}
          options={(['auto', 'parts', 'hands'] as const).map((m) => ({
            value: m,
            label: strings.playAlong.handModes[m],
            tip: tips.playAlong.handModes[m],
          }))}
          testId="playalong-by-hand"
          help={strings.playAlong.handsHelp}
          note={
            prefs.byHand === null
              ? strings.playAlong.autoChose(
                  strings.playAlong.handModes[byHand ? 'hands' : 'parts'],
                  byHand
                    ? units.autoWhy.noPianoStaves
                    : playOn === 'guitar'
                      ? units.autoWhy.guitar
                      : units.autoWhy.pianoStaves,
                )
              : null
          }
          onChange={(next) => {
            updatePrefs((p) => ({ ...p, byHand: next === 'auto' ? null : next === 'hands' }));
          }}
        />
        {byHand && (
          <label className="playalong-field" title={tips.playAlong.thinOctaves}>
            <input
              type="checkbox"
              checked={prefs.thinOctaves}
              data-testid="playalong-thin-octaves"
              onChange={(e) => {
                const thinOctaves = e.target.checked;
                updatePrefs((p) => ({ ...p, thinOctaves }));
              }}
            />
            {strings.playAlong.thinOctaves}
          </label>
        )}
        {lanes && hasHands(lanes.lanes) && (
          <Choice
            label={strings.playAlong.iPlay}
            title={tips.playAlong.iPlay}
            value={handChoice}
            options={HAND_CHOICES.map((c) => ({
              value: c,
              label: strings.playAlong.iPlayModes[c],
              tip: tips.playAlong.iPlayModes[c],
            }))}
            testId="playalong-i-play"
            help={strings.playAlong.iPlayHelp}
            note={handChoice === 'custom' ? strings.playAlong.iPlayCustom : null}
            onChange={(choice) => {
              if (choice === 'custom') return;
              updatePrefs((p) => {
                const applied = applyHandChoice(lanes.lanes, choice, {
                  hidden: p[hiddenKey],
                  muted: p[mutedKey],
                });
                console.info('dewidebug i play', { choice, byHand, ...applied });
                return { ...p, [hiddenKey]: applied.hidden, [mutedKey]: applied.muted };
              });
            }}
          />
        )}
        {(lanes?.lanes ?? []).map((s) => {
          const colour = colours[s.index];
          const isHidden = hiddenLanes.includes(s.index);
          const isMuted = mutedLanes.includes(s.index);
          const hand = lanes?.byHand && s.role !== 'single' ? s.role : null;
          const name = hand ? strings.playAlong.handNames[hand] : units.partName(s.name);
          const label = hand ? tips.playAlong.handNames[hand] : units.partName(s.label);
          return (
            <span key={s.index} className="playalong-part" data-testid="playalong-part">
              <span className="playalong-swatch" style={{ background: colour?.fill }} />
              <span className={isHidden ? 'muted' : ''}>{name}</span>
              <button
                type="button"
                className="btn small ghost icon part-toggle"
                aria-label={isHidden ? tips.playAlong.show(label) : tips.playAlong.hide(label)}
                onClick={() => {
                  updatePrefs((p) => ({
                    ...p,
                    [hiddenKey]: isHidden
                      ? p[hiddenKey].filter((h) => h !== s.index)
                      : [...p[hiddenKey], s.index],
                  }));
                }}
              >
                {isHidden ? '🙈' : '👁'}
              </button>
              <button
                type="button"
                className="btn small ghost icon part-toggle"
                aria-label={isMuted ? tips.playAlong.unmute(label) : tips.playAlong.mute(label)}
                onClick={() => {
                  updatePrefs((p) => ({
                    ...p,
                    [mutedKey]: isMuted
                      ? p[mutedKey].filter((m) => m !== s.index)
                      : [...p[mutedKey], s.index],
                  }));
                }}
              >
                {isMuted ? '🔇' : '🔊'}
              </button>
            </span>
          );
        })}
        {perf.warnings.length > 0 && (
          <span className="muted small-print" title={perf.warnings.map(units.message).join('\n')}>
            {strings.playAlong.warning(perf.warnings[0] ?? '')}
            {perf.warnings.length > 1 ? units.moreWarnings(perf.warnings.length - 1) : ''}
          </span>
        )}
      </div>
    </>
  );

  return (
    <section
      className={`playalong${drawMode ? ' is-drawing' : ''}${folded ? ' is-compact' : ''}`}
      aria-label={tips.playAlong.panel}
      data-testid="playalong"
      onPointerDownCapture={() => {
        if (drawMode) claimDrawing(activeSurface);
        else releaseScore('click on the play-along');
      }}
    >
      <div className="playalong-key-line distraction-free-part">
        <KeyLine
          written={loaded.data ? writtenKeyOf(loaded.data.score) : undefined}
          transpose={transpose}
          original={originalKey}
        />
      </div>
      {essentialsOut &&
        createPortal(
          <>
            {drawButton}
            <span className="playalong-essentials">{essentials}</span>
          </>,
          essentialsSlot,
        )}
      {barDocked ? createPortal(playBar, controlsSlot) : playBar}
      <LostHardBitNotice
        bit={lostOpened}
        onClose={() => {
          setLostOpened(null);
        }}
      />
      {recording && (
        <DistractionFreeNotice testId="distraction-free-take">
          {strings.playAlong.recording(notesSoFar)}
        </DistractionFreeNotice>
      )}
      {small
        ? settingsHere && controlsSlot && createPortal(settingRows, controlsSlot)
        : settingRows}
      {drawMode && (
        <div className="distraction-free-top">
          <Toolbar
            {...(activeSurface === 'falling' ? fallingDrawing : drawing).toolbar}
            zoom={notationZoom}
            onZoom={setNotationZoom}
            extra={
              <button
                type="button"
                className="btn small primary"
                data-testid="notation-draw-done"
                onClick={() => {
                  console.info('dewidebug notation draw mode off');
                  setDrawMode(false);
                }}
              >
                {strings.common.done}
              </button>
            }
          />
          <DrawingStatusSlot>
            <DrawingStatus
              load={notationMarks.load}
              error={notationMarks.error}
              reload={notationMarks.reload}
            />
            <DrawingStatus
              load={fallingMarks.load}
              error={fallingMarks.error}
              reload={fallingMarks.reload}
            />
          </DrawingStatusSlot>
        </div>
      )}
      {notationXml && loaded.data && (
        <>
          <Notation
            xml={notationXml}
            xmlKey={notationXmlKey}
            transpose={transpose}
            perf={writtenPerf}
            measures={loaded.data.score.measures}
            notes={loaded.data.score.notes}
            pickedKey={picked?.key ?? null}
            onPickNote={pickWritten}
            playing={playing}
            position={notationPosition}
            onSeek={seekTo}
            zoom={notationZoom}
            onZoom={setNotationZoom}
            height={drawMode ? null : notationHeight}
            drawing={drawMode}
            covered={wait.memory && !drawMode}
            zoomElsewhere={onPhone}
            marks={{
              history: notationMarks.history,
              dispatch: notationMarks.dispatch,
              tools: drawing.tools,
              selected: drawMode ? drawing.selected : null,
              onSelect: drawing.setSelected,
              editable: notationMarks.load === 'ready',
              onClaim: () => {
                chooseDrawSurface('notation');
              },
            }}
          />
          {!drawMode && (
            <ResizeHandle
              label={tips.playAlong.resize}
              testId="playalong-resize"
              onDrag={setDragHeight}
              onDone={(height) => {
                setDragHeight(null);
                if (small) setHeightHere(height);
                else updatePrefs((p) => ({ ...p, notationHeight: height }));
              }}
            />
          )}
        </>
      )}
      <BarStrip
        bars={perf.bars}
        current={barIndex}
        loop={growSpan ?? prefs.loop}
        goal={growSpan ? growGoal : null}
        loopOff={!prefs.loopOn}
        heat={prefs.heat ? trouble : null}
        ribbons={ribbonLayout}
        onRibbon={chooseRibbon}
        onRibbonContextMenu={openRibbonMenu}
        onSeek={seekBar}
        onLoop={(range) => {
          chooseLoop(range, 'bar strip');
        }}
        onContextMenu={(index, x, y) => {
          const bar = perf.bars[index];
          if (!bar) return;
          setLoopMenu({
            x,
            y,
            from: { bar: index, beat: 0 },
            to: { bar: index, beat: beatsIn(bar) - 1 },
            source: 'bar strip menu',
          });
        }}
      />
      <FallingCanvas
        onSeekBar={seekBar}
        onLoop={(range) => {
          chooseLoop(range, 'falling notes bar edge');
        }}
        onEdgeContextMenu={(beat, x, y) => {
          setLoopMenu({ x, y, from: beat, to: beat, source: 'bar edge menu' });
        }}
        perf={perf}
        player={player}
        playing={playing}
        transpose={transpose}
        prefs={prefs}
        colours={colours}
        lanes={lanes ?? partLanes(perf)}
        hiddenLanes={hiddenLanes}
        mutedLanes={mutedLanes}
        onScrub={seekTo}
        onLookAhead={setLookAhead}
        userFingers={userFingers}
        suggested={suggested}
        chords={chords}
        handsOn={handsOn}
        fingerGuess={fingerGuess}
        selectedNote={picked?.key ?? null}
        onPick={pickNote}
        pickedLabel={picked && units.noteInBar(picked.pitch, picked.bar)}
        pickedControls={
          pickedHand && (
            <HandMoveBar
              picked={pickedHand}
              status={handStatus && handStatus.key === picked?.key ? handStatus.status : null}
              ready={handMovesLoaded}
              onMove={moveHands}
            />
          )
        }
        expected={wait.expected}
        played={wait.played}
        noteHits={wait.noteHits}
        concealed={memoryConcealed}
        concealFrom={wait.concealFrom}
        concealedSides={memorySides}
        sustained={wait.sustained}
        rhythmActive={playMode === 'rhythm'}
        advanceRhythm={wait.advanceRhythm}
        activePops={wait.activePops}
        ghosts={liveTake ? liveTake.notes : null}
        onKeyDown={wait.pressScreen}
        onKeyUp={wait.releaseScreen}
        overlay={
          playMode !== 'off' && (
            <WaitResult
              wait={wait}
              playing={playing}
              onAgain={() => {
                wait.reset();
                seekTo(waitLoopStart ?? 0);
              }}
            />
          )
        }
        marks={{
          history: fallingMarks.history,
          dispatch: fallingMarks.dispatch,
          tools: fallingDrawing.tools,
          selected: drawMode ? fallingDrawing.selected : null,
          onSelect: fallingDrawing.setSelected,
          editable: drawMode && fallingMarks.load === 'ready',
          onClaim: () => {
            chooseDrawSurface('falling');
          },
        }}
        onFrame={frames.emit}
      />
      {playOn === 'guitar' && prefs.fretboard && lanes && loaded.data && (
        <Fretboard
          score={loaded.data.score}
          perf={perf}
          lanes={lanes}
          hiddenLanes={hiddenLanes}
          colours={colours}
          transpose={transpose}
          tails={tails}
          frames={frames}
        />
      )}
      {loopMenu && (
        <LoopContextMenu
          x={loopMenu.x}
          y={loopMenu.y}
          hasLoop={prefs.loop !== null}
          canSaveHardBit={
            bitsLoaded && prefs.loop !== null && !bits.some((b) => sameLoop(b, prefs.loop))
          }
          onLoopFrom={() => {
            setLoopFrom(loopMenu.from, loopMenu.source);
          }}
          onLoopTo={() => {
            setLoopTo(loopMenu.to, loopMenu.source);
          }}
          onSaveHardBit={saveCurrentLoopAsHardBit}
          onClearLoop={() => {
            console.info('dewidebug play-along loop cleared', { source: loopMenu.source });
            shuffle.stop('the loop was cleared');
            updatePrefs((p) => ({ ...p, loop: null }));
          }}
          onClose={closeLoopMenu}
        />
      )}
      {ribbonMenu && (
        <LoopContextMenu
          x={ribbonMenu.x}
          y={ribbonMenu.y}
          hasLoop={false}
          canSaveHardBit
          showFromTo={false}
          onLoopFrom={closeRibbonMenu}
          onLoopTo={closeRibbonMenu}
          onSaveHardBit={() => {
            const loop = ribbonMenu.loop;
            saveHardBit(
              loop,
              loopRangeText(perf, loop, units) ??
                units.loopBars(perf.bars[loop.from]?.number ?? 0, perf.bars[loop.to]?.number ?? 0),
            );
          }}
          onClearLoop={closeRibbonMenu}
          onClose={closeRibbonMenu}
        />
      )}
    </section>
  );
}
