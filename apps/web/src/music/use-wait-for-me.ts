import type { PlayMode } from '@pcaa/shared';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { drawingClaimed } from '../annotate/use-drawing.ts';
import { judgePass, type CleanProbe } from './clean-gate.ts';
import { ComputerKeyInput } from './computer-key-input.ts';
import { DEFAULT_BASE } from './computer-keys.ts';
import { sideOfNote, type Lanes } from './hands.ts';
import { ScreenKeyInput, type KeyEvent, type KeySource } from './key-input.ts';
import { MicKeyInput, type MicStatus } from './mic-key-input.ts';
import { MidiKeyInput, type MidiDevice, type MidiStatus } from './midi-input.ts';
import type { PerfNote, Performance } from './performance.ts';
import type { PianoPlayer, PlayGate } from './player.ts';
import type { TakeRecorder } from './take.ts';
import {
  RhythmSession,
  rhythmTargets,
  type HitPop,
  type NoteGrade,
  type PopGrade,
  type RhythmStats,
  withinEarlyWindow,
} from './rhythm-session.ts';
import {
  BIAS_MIN_HITS,
  timingBias,
  type PassCheck,
  type PassRecord,
  type TimingBias,
} from './pass-record.ts';
import { SelfCheckSession, type SelfCheckScore, type SelfCheckView } from './self-check.ts';
import type { Loop } from './transport.ts';
import { playerLanes, WaitSession, waitTargets, type WaitStats } from './wait-for-me.ts';

const WAIT_REFRESH_MS = 500;
const MIC_RELEASED_BY_MODE_OR_PAGE = 'mode changed or page left';

export interface WaitForMe {
  mode: PlayMode;
  midi: MidiStatus;
  mic: MicStatus;
  micOn: boolean;
  setMic: (on: boolean) => void;
  ports: readonly MidiDevice[];
  sustained: boolean;
  base: number;
  waiting: boolean;
  expected: ReadonlySet<number>;
  played: ReadonlySet<number>;
  stats: WaitStats;
  rhythmStats: RhythmStats;
  noteHits: ReadonlyMap<PerfNote, NoteGrade>;
  lastGrade: PopGrade | null;
  bias: TimingBias | null;
  anyKey: boolean;
  memory: boolean;
  revealed: boolean;
  concealFrom: number | null;
  finished: boolean;
  isMine: ((note: PerfNote) => boolean) | null;
  pressScreen: (pitch: number) => void;
  releaseScreen: (pitch: number) => void;
  jumpTo: (song: number) => void;
  beforePlay: () => void;
  reset: () => void;
  advanceRhythm: (position: number, nowMs: number) => void;
  activePops: (nowMs: number) => HitPop[];
  passProbe: CleanProbe;
  passCheck: (loop: Loop, accuracy: number) => PassCheck | null;
  selfCheck: SelfCheckView;
  markWrong: () => void;
}

const EMPTY_SELF_CHECK: SelfCheckView = {
  marks: 0,
  last: null,
  lastMarks: 0,
  passes: 0,
  finished: false,
};

const EMPTY_WAIT_STATS: WaitStats = {
  targets: 0,
  notes: 0,
  right: 0,
  wrong: 0,
  waitedMs: 0,
  recalled: 0,
  memoryTargets: 0,
};
const EMPTY_RHYTHM_STATS: RhythmStats = {
  notes: 0,
  perfect: 0,
  good: 0,
  missed: 0,
  wrong: 0,
  streak: 0,
  bestStreak: 0,
  accuracy: 0,
};
const NONE: ReadonlySet<number> = new Set();
const NO_HITS: ReadonlyMap<PerfNote, NoteGrade> = new Map();

export function useWaitForMe(options: {
  mode: PlayMode;
  midiSound: boolean;
  midiDevice: string | null;
  player: PianoPlayer | null;
  perf: Performance | undefined;
  lanes: Lanes | null;
  hiddenLanes: readonly number[];
  mutedLanes: readonly number[];
  transpose: number;
  anyKey?: boolean;
  fromMemory?: boolean;
  onPass?: (pass: PassRecord) => void;
  recorder?: TakeRecorder | null;
  playing: boolean;
}): WaitForMe {
  const {
    mode,
    midiSound,
    midiDevice,
    player,
    perf,
    lanes,
    hiddenLanes,
    mutedLanes,
    transpose,
    anyKey = false,
    fromMemory = false,
    onPass,
    recorder = null,
    playing,
  } = options;
  const tapAnyKey = mode === 'rhythm' && anyKey;
  const memory = mode === 'wait' && fromMemory;
  const speedRef = useRef<() => number>(() => 1);
  useEffect(() => {
    speedRef.current = () => player?.speedNow() ?? 1;
  }, [player]);
  const [waitSession] = useState(() => new WaitSession(undefined, () => speedRef.current()));
  const [rhythmSession] = useState(() => new RhythmSession());
  const [selfCheckSession] = useState(() => new SelfCheckSession(() => speedRef.current()));
  const onPassRef = useRef(onPass);
  useEffect(() => {
    onPassRef.current = onPass;
  }, [onPass]);
  const recorderRef = useRef(recorder);
  useEffect(() => {
    recorderRef.current = recorder;
  }, [recorder]);
  useEffect(() => {
    const forward = (pass: PassRecord) => {
      onPassRef.current?.(pass);
    };
    waitSession.onPass = forward;
    rhythmSession.onPass = forward;
    selfCheckSession.onPass = forward;
    return () => {
      waitSession.onPass = null;
      rhythmSession.onPass = null;
      selfCheckSession.onPass = null;
    };
  }, [waitSession, rhythmSession, selfCheckSession]);
  const waitVersion = useSyncExternalStore(waitSession.subscribe, waitSession.getVersion);
  const rhythmVersion = useSyncExternalStore(rhythmSession.subscribe, rhythmSession.getVersion);
  const selfCheckVersion = useSyncExternalStore(
    selfCheckSession.subscribe,
    selfCheckSession.getVersion,
  );
  const [tick, setTick] = useState(0);
  const [midi, setMidi] = useState<MidiStatus>({ state: 'off' });
  const [micWanted, setMicWanted] = useState(false);
  const [mic, setMicStatus] = useState<MicStatus>({ state: 'off' });
  const micWhy = useRef(MIC_RELEASED_BY_MODE_OR_PAGE);
  if (micWanted && mode !== 'wait') setMicWanted(false);
  const micOn = micWanted && mode === 'wait' && player !== null;
  const [ports, setPorts] = useState<readonly MidiDevice[]>([]);
  const [sustained, setSustained] = useState(false);
  const [base, setBase] = useState(DEFAULT_BASE);
  const [played, setPlayed] = useState<ReadonlySet<number>>(NONE);
  const screen = useMemo(() => new ScreenKeyInput(), []);
  const midiRef = useRef<MidiKeyInput | null>(null);
  const modeRef = useRef(mode);
  const midiDeviceRef = useRef(midiDevice);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    midiDeviceRef.current = midiDevice;
    midiRef.current?.setDevice(midiDevice);
  }, [midiDevice]);

  useEffect(() => {
    player?.setLiveSound(midiSound);
  }, [player, midiSound]);

  const waitView = useMemo(
    () => waitSession.view(waitVersion, tick),
    [waitSession, waitVersion, tick],
  );
  const rhythmView = useMemo(
    () => rhythmSession.view(rhythmVersion),
    [rhythmSession, rhythmVersion],
  );

  const sideOf = useMemo(
    () => (lanes?.byHand ? (n: PerfNote) => sideOfNote(lanes, n) : null),
    [lanes],
  );
  const bias = useMemo(
    () =>
      mode === 'rhythm' && !playing ? timingBias(rhythmSession.timed(rhythmVersion), sideOf) : null,
    [mode, playing, rhythmSession, rhythmVersion, sideOf],
  );
  useEffect(() => {
    if (!bias) return;
    console.info('dewidebug rhythm bias', {
      hits: bias.hits,
      minimum: BIAS_MIN_HITS,
      all: bias.all,
      right: bias.right,
      left: bias.left,
    });
  }, [bias]);

  const selfCheckView = useMemo(
    () => selfCheckSession.view(selfCheckVersion),
    [selfCheckSession, selfCheckVersion],
  );
  const selfScore = useMemo<SelfCheckScore | null>(
    () =>
      mode === 'selfcheck' && perf
        ? {
            bars: perf.bars,
            onsets: [...new Set(perf.notes.map((n) => n.start))].sort((a, b) => a - b),
          }
        : null,
    [mode, perf],
  );

  const active = mode === 'wait' || mode === 'rhythm';
  const isMine = useMemo(() => {
    if (!active || !lanes) return null;
    const mine = playerLanes(
      lanes.lanes.map((l) => l.index),
      hiddenLanes,
      mutedLanes,
    );
    console.info('dewidebug play mode lanes', {
      mode,
      mine: [...mine],
      hidden: hiddenLanes,
      muted: mutedLanes,
    });
    return (n: PerfNote) => mine.has(lanes.laneOf(n));
  }, [active, mode, lanes, hiddenLanes, mutedLanes]);

  const wTargets = useMemo(
    () => (mode === 'wait' && perf && isMine ? waitTargets(perf.notes, isMine, transpose) : []),
    [mode, perf, isMine, transpose],
  );
  const rTargets = useMemo(
    () => (mode === 'rhythm' && perf && isMine ? rhythmTargets(perf.notes, isMine, transpose) : []),
    [mode, perf, isMine, transpose],
  );

  useEffect(() => {
    if (!player || mode === 'off') return;
    if (mode === 'wait') {
      const gate: PlayGate = {
        limit: () => waitSession.limit(),
        wrapped: (ended, next) => {
          waitSession.wrap(ended, performance.now(), next);
        },
        looped: () => undefined,
        held: () => {
          waitSession.arrive(performance.now());
        },
        ended: () => {
          waitSession.finish(performance.now());
        },
      };
      player.setGate(gate);
      return () => {
        player.setGate(null);
        waitSession.suspend(performance.now());
      };
    }
    const gate: PlayGate =
      mode === 'selfcheck'
        ? {
            limit: () => null,
            wrapped: () => undefined,
            looped: (ended, next) => {
              selfCheckSession.passEnded(ended, next);
            },
            held: () => undefined,
            ended: () => {
              selfCheckSession.finish(player.position());
            },
          }
        : {
            limit: () => null,
            wrapped: () => undefined,
            looped: (ended, next) => {
              rhythmSession.passEnded(ended, performance.now(), next);
            },
            held: () => undefined,
            ended: () => {
              rhythmSession.finish(player.position(), player.speedNow(), performance.now());
            },
          };
    player.setGate(gate);
    return () => {
      player.setGate(null);
    };
  }, [mode, player, waitSession, rhythmSession, selfCheckSession]);

  useEffect(() => {
    if (mode !== 'wait' || !player) return;
    waitSession.setTargets(wTargets, player.position(), performance.now());
    if (player.held) player.release();
  }, [mode, player, waitSession, wTargets]);

  useEffect(() => {
    if (mode !== 'rhythm' || !player) return;
    rhythmSession.setTargets(rTargets, player.position());
  }, [mode, player, rhythmSession, rTargets]);

  useEffect(() => {
    if (!selfScore || !player) return;
    selfCheckSession.setScore(selfScore, player.position());
  }, [player, selfCheckSession, selfScore]);

  useEffect(() => {
    rhythmSession.setAnyPitch(tapAnyKey);
  }, [rhythmSession, tapAnyKey]);

  useEffect(() => {
    waitSession.setMemory(memory);
  }, [waitSession, memory]);

  const onKeyRef = useRef<(e: KeyEvent) => void>(() => undefined);
  useEffect(() => {
    if (!player) return;
    const sources = new Map<number, Set<KeySource>>();
    const tapped = new Map<number, readonly number[]>();
    const sounded = new Set<number>();
    const heard = (pitch: number, velocity: number) => {
      sounded.add(pitch);
      player.keyDown(pitch, velocity);
      const take = recorderRef.current;
      if (!take?.open || modeRef.current === 'wait') return;
      if (!player.judging) {
        console.info('dewidebug take key not recorded: not playing', { pitch });
        return;
      }
      player.deliverDueBeforeJudging();
      take.down(pitch, velocity, player.position());
    };
    const letGo = (pitch: number) => {
      sounded.delete(pitch);
      player.keyUp(pitch);
      const take = recorderRef.current;
      if (take?.open) take.up(pitch, player.position());
    };
    const onKey = (e: KeyEvent) => {
      const held = sources.get(e.pitch) ?? new Set<KeySource>();
      if (e.kind === 'down') {
        held.add(e.source);
        sources.set(e.pitch, held);
        setPlayed(new Set(sources.keys()));
        const currentMode = modeRef.current;
        if (currentMode === 'rhythm' && player.active) player.deliverDueBeforeJudging();
        const ahead = currentMode === 'rhythm' ? player.passAhead() : null;
        const early = ahead !== null && withinEarlyWindow(ahead);
        const tapping =
          currentMode === 'rhythm' && rhythmSession.anyKey && (player.judging || early);
        if (!tapping && e.source !== 'mic') heard(e.pitch, e.velocity);
        if (currentMode !== 'wait' && currentMode !== 'rhythm') return;
        if (!player.judging && !early) {
          console.info('dewidebug play mode key not judged: not playing', {
            mode: currentMode,
            pitch: e.pitch,
            source: e.source,
            active: player.active,
            secondsToNextPass: ahead?.seconds ?? null,
          });
          return;
        }
        if (currentMode === 'wait') {
          const outcome = waitSession.press(e.pitch, e.at, player.position());
          console.info('dewidebug wait-for-me key', {
            pitch: e.pitch,
            source: e.source,
            outcome: outcome.kind,
          });
          if (outcome.kind === 'correct' && outcome.done && player.held) player.release();
          return;
        }
        const press =
          player.judging || !ahead
            ? rhythmSession.judge(e.pitch, player.position(), player.speedNow(), e.at, ahead)
            : rhythmSession.pressAhead(e.pitch, ahead, e.at);
        if (!press) {
          console.info('dewidebug rhythm key not judged: before the pass, nothing to credit', {
            pitch: e.pitch,
            source: e.source,
            secondsToNextPass: ahead?.seconds ?? null,
          });
          return;
        }
        const sounding = tapping ? (press.target?.pitches ?? []) : null;
        if (sounding) {
          tapped.set(e.pitch, [...new Set([...(tapped.get(e.pitch) ?? []), ...sounding])]);
          for (const pitch of sounding) heard(pitch, e.velocity);
        }
        console.info('dewidebug rhythm key', {
          pitch: e.pitch,
          source: e.source,
          grade: press.grade,
          anyKey: tapping,
          target: press.target?.at ?? null,
          sounding,
        });
        return;
      }
      held.delete(e.source);
      if (held.size > 0) return;
      sources.delete(e.pitch);
      setPlayed(new Set(sources.keys()));
      if (modeRef.current === 'wait') waitSession.release(e.pitch);
      const released = tapped.get(e.pitch) ?? [e.pitch];
      tapped.delete(e.pitch);
      for (const pitch of released) if (sounded.has(pitch)) letGo(pitch);
    };
    onKeyRef.current = onKey;
    const midiInput = new MidiKeyInput(setMidi, undefined, {
      onPorts: setPorts,
      onControl: (control) => {
        setSustained(control.down);
        player.setSustain(control.down);
      },
    });
    midiRef.current = midiInput;
    if (midiDeviceRef.current !== null) midiInput.setDevice(midiDeviceRef.current);
    midiInput.start(onKey);
    screen.start(onKey);
    return () => {
      midiInput.stop();
      midiRef.current = null;
      screen.stop();
      player.setSustain(false);
      setSustained(false);
      setPlayed(NONE);
    };
  }, [player, waitSession, rhythmSession, screen]);

  useEffect(() => {
    if (!micOn) return;
    const input = new MicKeyInput({
      wanted: () => waitSession.wanted(),
      onStatus: setMicStatus,
    });
    waitSession.setNeed('any');
    input.start((e) => {
      onKeyRef.current(e);
    });
    return () => {
      input.stop(micWhy.current);
      micWhy.current = MIC_RELEASED_BY_MODE_OR_PAGE;
      waitSession.setNeed('all');
    };
  }, [micOn, waitSession]);

  const setMic = useCallback((on: boolean) => {
    if (!on) micWhy.current = 'turned off';
    setMicWanted(on);
  }, []);

  const armed = recorder !== null;
  useEffect(() => {
    if (!(active || armed) || !player) return;
    const computer = new ComputerKeyInput(setBase, drawingClaimed);
    computer.start((e) => {
      onKeyRef.current(e);
    });
    return () => {
      computer.stop();
    };
  }, [active, armed, player]);

  useEffect(() => {
    if (mode !== 'wait') return;
    if (!playing) waitSession.suspend(performance.now());
  }, [mode, playing, waitSession]);

  const waiting = mode === 'wait' && waitView.waiting;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      waitSession.checkReveal(performance.now());
      setTick((t) => t + 1);
    }, WAIT_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [waiting, waitSession]);

  const jumpTo = useCallback(
    (song: number) => {
      if (modeRef.current === 'wait') waitSession.jumpTo(song, performance.now());
      else if (modeRef.current === 'rhythm') rhythmSession.jumpTo(song);
      else if (modeRef.current === 'selfcheck') selfCheckSession.jumpTo(song);
    },
    [waitSession, rhythmSession, selfCheckSession],
  );

  const beforePlay = useCallback(() => {
    if (!player) return;
    if (modeRef.current === 'wait') {
      if (waitSession.finished) waitSession.reset();
      waitSession.jumpTo(player.startPosition(), performance.now());
    } else if (modeRef.current === 'rhythm') {
      if (rhythmSession.view().finished) rhythmSession.reset();
      rhythmSession.jumpTo(player.startPosition());
    } else if (modeRef.current === 'selfcheck') {
      if (selfCheckSession.view().finished) selfCheckSession.reset();
      selfCheckSession.jumpTo(player.startPosition());
    }
  }, [player, waitSession, rhythmSession, selfCheckSession]);

  const reset = useCallback(() => {
    waitSession.reset();
    rhythmSession.reset();
    selfCheckSession.reset();
  }, [waitSession, rhythmSession, selfCheckSession]);

  const markWrong = useCallback(() => {
    if (modeRef.current !== 'selfcheck' || !player) return;
    if (!player.judging) {
      console.info('dewidebug self-check mark ignored: nothing is playing', {
        active: player.active,
      });
      return;
    }
    player.deliverDueBeforeJudging();
    selfCheckSession.mark(player.position());
  }, [player, selfCheckSession]);

  const advanceRhythm = useCallback(
    (position: number, nowMs: number) => {
      if (modeRef.current !== 'rhythm' || !player?.judging) return;
      rhythmSession.advance(position, player.speedNow(), nowMs);
    },
    [player, rhythmSession],
  );

  const activePops = useCallback(
    (nowMs: number) => (modeRef.current === 'rhythm' ? rhythmSession.activePops(nowMs) : []),
    [rhythmSession],
  );

  const passProbe = useMemo<CleanProbe>(
    () => ({
      provisional: (to) =>
        modeRef.current === 'selfcheck'
          ? selfCheckSession.provisional(to)
          : rhythmSession.provisional(to),
      targetsBetween: (from, to) =>
        modeRef.current === 'selfcheck'
          ? selfCheckSession.targetsBetween(from, to)
          : rhythmSession.targetsBetween(from, to),
    }),
    [rhythmSession, selfCheckSession],
  );

  const passCheck = useCallback(
    (loop: Loop, accuracy: number): PassCheck | null => {
      if (modeRef.current === 'rhythm' || modeRef.current === 'selfcheck')
        return judgePass(loop, passProbe, accuracy);
      if (modeRef.current === 'wait') return waitSession.check(loop);
      return null;
    },
    [passProbe, waitSession],
  );

  const expectedKey = waitView.expected.join(' ');
  const expected = useMemo<ReadonlySet<number>>(
    () => new Set(expectedKey === '' ? [] : expectedKey.split(' ').map(Number)),
    [expectedKey],
  );

  return {
    mode,
    midi,
    mic,
    micOn,
    setMic,
    ports,
    sustained,
    base,
    waiting,
    expected: mode === 'wait' ? expected : NONE,
    played,
    stats: mode === 'wait' ? waitView.stats : EMPTY_WAIT_STATS,
    rhythmStats: mode === 'rhythm' ? rhythmView.stats : EMPTY_RHYTHM_STATS,
    noteHits: mode === 'rhythm' ? rhythmView.noteHits : NO_HITS,
    lastGrade: mode === 'rhythm' ? rhythmView.lastGrade : null,
    bias,
    anyKey: tapAnyKey,
    memory,
    revealed: memory && waitView.revealed,
    concealFrom: memory ? waitView.concealFrom : null,
    finished: mode === 'wait' ? waitView.finished : mode === 'rhythm' ? rhythmView.finished : false,
    isMine,
    pressScreen: (pitch) => {
      screen.press(pitch);
    },
    releaseScreen: (pitch) => {
      screen.release(pitch);
    },
    jumpTo,
    beforePlay,
    reset,
    advanceRhythm,
    activePops,
    passProbe,
    passCheck,
    selfCheck: mode === 'selfcheck' ? selfCheckView : EMPTY_SELF_CHECK,
    markWrong,
  };
}
