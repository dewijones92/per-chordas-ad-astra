import { MAX_TRACK_BYTES, type TrackRef } from '@pcaa/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.ts';
import {
  countInDuration,
  type CountInPlayback,
  type CountInSource,
} from '../metronome/count-in.ts';
import { useSessionBridge } from '../practice/session-bridge.ts';
import { strings } from '../strings.ts';
import { said, type Said } from '../ui/said.ts';
import {
  recordingToWav,
  startMicRecording,
  type MicRecording,
  type MicRecordingHandlers,
  type RecordingToWav,
  type StartMicRecording,
} from './mic-recording.ts';
import {
  maxRecordingSeconds,
  MIN_RECORDING_SECONDS,
  RECORDING_SAMPLE_RATE,
  recordingFileName,
} from './recording-audio.ts';

export const MAX_RECORDING_SECONDS = maxRecordingSeconds(MAX_TRACK_BYTES, RECORDING_SAMPLE_RATE);

export const isOverRecordingLimit = (seconds: number): boolean => seconds >= MAX_RECORDING_SECONDS;

const secondsSince = (startedAt: number): number => (performance.now() - startedAt) / 1000;

export interface Recording {
  id: number;
  url: string;
  wav: Blob;
  seconds: number;
  fileName: string;
}

export type RecorderPhase =
  | { kind: 'idle' }
  | { kind: 'counting'; beat: number; beats: number }
  | { kind: 'starting' }
  | { kind: 'recording'; startedAt: number }
  | { kind: 'preparing' };

export type KeepState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; file: string; name: string }
  | { kind: 'failed'; message: string };

export interface RecorderDeps {
  start: StartMicRecording;
  toWav: RecordingToWav;
  upload: (pieceId: string, file: File) => Promise<TrackRef>;
  now: () => Date;
}

const defaultDeps: RecorderDeps = {
  start: startMicRecording,
  toWav: recordingToWav,
  upload: (pieceId, file) => api.uploadTrack(pieceId, file),
  now: () => new Date(),
};

export interface RecorderOptions {
  pieceId: string;
  onRecorded: (recording: Recording) => void;
  onKept: (ref: TrackRef) => void;
  countIn?: CountInSource;
  deps?: Partial<RecorderDeps>;
}

export interface RecorderState {
  phase: RecorderPhase;
  elapsedSec: number;
  error: string | null;
  notice: string | null;
  recording: Recording | null;
  keep: KeepState;
  start: () => void;
  stop: () => void;
  discard: () => void;
  keepAsTrack: () => void;
}

const TICK_MS = 250;

export function useRecorder(options: RecorderOptions): RecorderState {
  const sessionBridge = useSessionBridge();
  const [phase, setPhase] = useState<RecorderPhase>({ kind: 'idle' });
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<Said | null>(null);
  const [notice, setNotice] = useState<Said | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [keep, setKeep] = useState<KeepState>({ kind: 'idle' });

  const live = useRef({ ...options, deps: { ...defaultDeps, ...options.deps } });
  useEffect(() => {
    live.current = { ...options, deps: { ...defaultDeps, ...options.deps } };
  });

  const session = useRef<MicRecording | null>(null);
  const generation = useRef(0);
  const busy = useRef(false);
  const started = useRef(false);
  const stopping = useRef(false);
  const keepBusy = useRef(false);
  const nextId = useRef(1);
  const held = useRef<Recording | null>(null);
  const recordingStartedAt = useRef<number | null>(null);
  const countingIn = useRef<(() => void) | null>(null);

  const cancelCountIn = useCallback((why: string): boolean => {
    const teardown = countingIn.current;
    if (!teardown) return false;
    countingIn.current = null;
    teardown();
    console.info('dewidebug recording count-in cancelled', { why });
    return true;
  }, []);

  const replaceRecording = useCallback((next: Recording | null) => {
    const previous = held.current;
    if (previous) {
      URL.revokeObjectURL(previous.url);
      console.info('dewidebug recording dropped from memory', {
        id: previous.id,
        replacedBy: next?.id ?? null,
      });
    }
    held.current = next;
    setRecording(next);
  }, []);

  const finish = useCallback((mine: number) => {
    if (generation.current !== mine) return;
    busy.current = false;
    started.current = false;
    recordingStartedAt.current = null;
    session.current = null;
    setPhase({ kind: 'idle' });
  }, []);

  const stop = useCallback(() => {
    if (cancelCountIn('stop pressed while counting in')) {
      generation.current += 1;
      busy.current = false;
      setPhase({ kind: 'idle' });
      console.info('dewidebug recording stopped during the count-in; nothing recorded');
      return;
    }
    const active = session.current;
    if (!active) {
      console.info('dewidebug recording stop ignored: nothing is being recorded');
      return;
    }
    if (!started.current) {
      console.info('dewidebug recording stopped before the microphone opened; nothing kept');
      generation.current += 1;
      busy.current = false;
      session.current = null;
      setPhase({ kind: 'idle' });
    } else if (stopping.current) {
      console.info('dewidebug recording stop ignored: already stopping');
      return;
    }
    stopping.current = true;
    active.stop();
  }, [cancelCountIn]);

  const stopIfOverLimit = useCallback(
    (seconds: number, via: 'tick' | 'chunk') => {
      if (!isOverRecordingLimit(seconds) || stopping.current) return;
      console.info('dewidebug recording reached the size limit of a track; stopping', {
        seconds,
        limit: MAX_RECORDING_SECONDS,
        via,
      });
      setNotice(said(() => strings.recording.limit(Math.floor(MAX_RECORDING_SECONDS / 60))));
      stop();
    },
    [stop],
  );

  const start = useCallback(() => {
    if (busy.current) {
      console.info('dewidebug recording start ignored: one is already in progress');
      return;
    }
    const mine = ++generation.current;
    busy.current = true;
    started.current = false;
    stopping.current = false;
    setError(null);
    setNotice(null);
    const countIn = live.current.countIn;
    console.info('dewidebug recording requested', {
      pieceId: live.current.pieceId,
      countIn: countIn?.plan ?? null,
    });

    const prepare = async (recorded: Blob) => {
      if (recorded.size === 0) {
        console.warn('dewidebug recording produced no data');
        setError(said(() => strings.recording.nothingRecorded));
        finish(mine);
        return;
      }
      try {
        const decoded = await live.current.deps.toWav(recorded);
        if (generation.current !== mine) {
          console.info('dewidebug recording prepared after it was cancelled; dropped');
          return;
        }
        if (decoded.seconds < MIN_RECORDING_SECONDS) {
          console.warn('dewidebug recording too short to keep', { seconds: decoded.seconds });
          setError(said(() => strings.recording.nothingRecorded));
          finish(mine);
          return;
        }
        const wav = new Blob([decoded.wav], { type: 'audio/wav' });
        const next: Recording = {
          id: nextId.current++,
          url: URL.createObjectURL(wav),
          wav,
          seconds: decoded.seconds,
          fileName: recordingFileName(live.current.deps.now()),
        };
        replaceRecording(next);
        setKeep({ kind: 'idle' });
        console.info('dewidebug recording ready to play', {
          id: next.id,
          seconds: next.seconds,
          bytes: wav.size,
          fileName: next.fileName,
        });
        finish(mine);
        live.current.onRecorded(next);
      } catch (e) {
        if (generation.current !== mine) return;
        const message = e instanceof Error ? e.message : String(e);
        console.warn('dewidebug recording could not be prepared', { message });
        setError(said(() => strings.recording.failed(message)));
        finish(mine);
      }
    };

    const handlers: MicRecordingHandlers = {
      onRecording: () => {
        if (generation.current !== mine) return;
        started.current = true;
        const startedAt = performance.now();
        recordingStartedAt.current = startedAt;
        setElapsedSec(0);
        setPhase({ kind: 'recording', startedAt });
        console.info('dewidebug recording in progress');
      },
      onChunk: () => {
        const startedAt = recordingStartedAt.current;
        if (generation.current !== mine || !started.current || startedAt === null) return;
        stopIfOverLimit(secondsSince(startedAt), 'chunk');
      },
      onFinished: (recorded) => {
        if (generation.current !== mine) return;
        setPhase({ kind: 'preparing' });
        console.info('dewidebug recording stopped; preparing it for the looper', {
          bytes: recorded.size,
          mimeType: recorded.type,
        });
        void prepare(recorded);
      },
      onFailed: (reason) => {
        if (generation.current !== mine) return;
        console.warn('dewidebug recording failed', { reason });
        setError(
          said(() =>
            reason === 'unsupported'
              ? strings.recording.unsupported
              : strings.recording.recorderError,
          ),
        );
        finish(mine);
      },
      onRefused: (message) => {
        if (generation.current !== mine) return;
        setError(said(() => strings.tuner.micUnavailable(message)));
        finish(mine);
      },
    };

    const open = () => {
      setPhase({ kind: 'starting' });
      session.current = live.current.deps.start(handlers);
    };

    if (!countIn) {
      open();
      return;
    }

    const { beats, seconds } = countIn.plan;
    const timers: number[] = [];
    let cancelled = false;
    let playback: CountInPlayback | null = null;
    countingIn.current = () => {
      cancelled = true;
      for (const timer of timers) window.clearTimeout(timer);
      playback?.cancel();
    };
    setPhase({ kind: 'counting', beat: 1, beats });
    countIn.play(countIn.plan).then(
      (playing) => {
        if (cancelled) {
          playing.cancel();
          console.info('dewidebug recording count-in cancelled before its clicks sounded');
          return;
        }
        playback = playing;
        const at = (beat: number) => Math.round((playing.leadSeconds + beat * seconds) * 1000);
        for (let beat = 1; beat < beats; beat++) {
          timers.push(
            window.setTimeout(() => {
              console.info('dewidebug recording count-in beat', { beat: beat + 1, beats });
              setPhase({ kind: 'counting', beat: beat + 1, beats });
            }, at(beat)),
          );
        }
        timers.push(
          window.setTimeout(() => {
            countingIn.current = null;
            console.info('dewidebug recording count-in over; opening the microphone', {
              beats,
              seconds: countInDuration(countIn.plan),
            });
            open();
          }, at(beats)),
        );
      },
      (e: unknown) => {
        if (cancelled) return;
        countingIn.current = null;
        const message = e instanceof Error ? e.message : String(e);
        console.warn('dewidebug recording count-in could not play', { message });
        setError(said(() => strings.recording.countInFailed(message)));
        finish(mine);
      },
    );
  }, [finish, replaceRecording, stopIfOverLimit]);

  const discard = useCallback(() => {
    console.info('dewidebug recording discarded by the user', { id: held.current?.id ?? null });
    replaceRecording(null);
    setKeep({ kind: 'idle' });
  }, [replaceRecording]);

  const keepAsTrack = useCallback(() => {
    const target = held.current;
    if (!target) {
      console.info('dewidebug recording keep ignored: there is no recording');
      return;
    }
    if (keepBusy.current) {
      console.info('dewidebug recording keep ignored: already saving');
      return;
    }
    keepBusy.current = true;
    setKeep({ kind: 'saving' });
    const file = new File([target.wav], target.fileName, { type: 'audio/wav' });
    console.info('dewidebug recording keeping as a track', {
      id: target.id,
      fileName: file.name,
      bytes: file.size,
      seconds: target.seconds,
    });
    live.current.deps.upload(live.current.pieceId, file).then(
      (ref) => {
        keepBusy.current = false;
        console.info('dewidebug recording kept as a track', { id: target.id, file: ref.file });
        if (held.current?.id === target.id)
          setKeep({ kind: 'saved', file: ref.file, name: ref.name });
        live.current.onKept(ref);
      },
      (e: unknown) => {
        keepBusy.current = false;
        const message = e instanceof Error ? e.message : String(e);
        console.warn('dewidebug recording could not be kept as a track', {
          id: target.id,
          message,
        });
        if (held.current?.id === target.id) setKeep({ kind: 'failed', message });
      },
    );
  }, []);

  const unkept =
    phase.kind === 'recording' ||
    phase.kind === 'preparing' ||
    (recording !== null && keep.kind !== 'saved');
  useEffect(() => {
    sessionBridge.unkeptTake(unkept);
    return () => {
      sessionBridge.unkeptTake(false);
    };
  }, [sessionBridge, unkept]);

  useEffect(() => {
    if (phase.kind !== 'recording') return;
    const startedAt = phase.startedAt;
    const timer = window.setInterval(() => {
      const seconds = secondsSince(startedAt);
      setElapsedSec(seconds);
      stopIfOverLimit(seconds, 'tick');
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [phase, stopIfOverLimit]);

  useEffect(
    () => () => {
      generation.current += 1;
      cancelCountIn('the piece was left');
      session.current?.cancel();
      session.current = null;
      const leaving = held.current;
      if (leaving) {
        URL.revokeObjectURL(leaving.url);
        console.info('dewidebug recording discarded on leaving the piece', { id: leaving.id });
      }
      held.current = null;
    },
    [cancelCountIn],
  );

  return {
    phase,
    elapsedSec,
    error: error?.text ?? null,
    notice: notice?.text ?? null,
    recording,
    keep,
    start,
    stop,
    discard,
    keepAsTrack,
  };
}
