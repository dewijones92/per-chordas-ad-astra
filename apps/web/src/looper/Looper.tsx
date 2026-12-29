import { newId, type Loop, type TrackRef } from '@pcaa/shared';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { api, useFileUrl } from '../api/client.ts';
import { metronomeCountIn } from '../metronome/count-in.ts';
import { useMetronome } from '../metronome/MetronomeProvider.tsx';
import { stopListening, whenListeningStarts } from '../music/one-at-a-time.ts';
import { onResumeFlush, readResume, rememberLooper } from '../resume/resume.ts';
import { LoopSwitch } from '../ui/LoopSwitch.tsx';
import { said, type Said } from '../ui/said.ts';
import { useStayAwake } from '../ui/stay-awake.ts';
import { useAsync } from '../ui/use-async.ts';
import {
  computePeaks,
  formatTime,
  normaliseLoop,
  shouldWrap,
  withLoop,
  withoutLoop,
  type LoopWindow,
} from './loop-math.ts';
import { RecordingControls } from './RecordingControls.tsx';
import { useRecorder } from './use-recorder.ts';
import './looper.css';
import { strings, tips, units } from '../strings.ts';

const BUCKETS = 480;
const RATES = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.25];
const RECORDING_OPTION = 'recording:';

interface Props {
  pieceId: string;
  tracks: readonly TrackRef[];
  onTrackAdded: () => void;
}

const whyOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function decodePeaks(url: string): Promise<Float32Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  const bytes = await response.arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, 22_050);
  const audio = await ctx.decodeAudioData(bytes);
  console.info('dewidebug looper waveform decoded', { url, seconds: Math.round(audio.duration) });
  return computePeaks(audio.getChannelData(0), BUCKETS);
}

interface Peaks {
  peaks: Float32Array | null;
  failure: Said | null;
}

function usePeaks(url: string | null): Peaks {
  const [result, setResult] = useState<{ url: string } & Peaks>();
  useEffect(() => {
    if (!url) return;
    const state = { cancelled: false };
    decodePeaks(url).then(
      (peaks) => {
        if (!state.cancelled) setResult({ url, peaks, failure: null });
      },
      (e: unknown) => {
        console.warn('dewidebug looper waveform decode failed', { url, error: String(e) });
        if (!state.cancelled) {
          setResult({
            url,
            peaks: null,
            failure: said(() => strings.looper.trackFailed(whyOf(e))),
          });
        }
      },
    );
    return () => {
      state.cancelled = true;
    };
  }, [url]);
  return result?.url === url ? result : { peaks: null, failure: null };
}

function Waveform({
  peaks,
  failed,
  duration,
  position,
  loop,
  onSeek,
  onSelect,
}: {
  peaks: Float32Array | null;
  failed: boolean;
  duration: number;
  position: number;
  loop: LoopWindow | null;
  onSeek: (sec: number) => void;
  onSelect: (a: number, b: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ startX: number; startSec: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!peaks) return;
    const bar = canvas.width / peaks.length;
    const mid = canvas.height / 2;
    ctx.fillStyle = '#6d3df2';
    peaks.forEach((p, i) => {
      const h = Math.max(1, p * (canvas.height - 4));
      ctx.fillRect(i * bar, mid - h / 2, Math.max(1, bar - 1), h);
    });
  }, [peaks]);

  const secAt = (clientX: number): number => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || duration <= 0) return 0;
    return Math.max(0, Math.min(duration, ((clientX - rect.left) / rect.width) * duration));
  };

  const pct = (sec: number) => `${String(duration > 0 ? (sec / duration) * 100 : 0)}%`;

  return (
    <div
      className="waveform"
      data-testid="waveform"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { startX: e.clientX, startSec: secAt(e.clientX) };
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        if (Math.abs(e.clientX - d.startX) < 5) onSeek(d.startSec);
        else onSelect(d.startSec, secAt(e.clientX));
      }}
    >
      <canvas ref={canvasRef} />
      {loop && (
        <div
          className="loop-region"
          style={{ left: pct(loop.startSec), width: pct(loop.endSec - loop.startSec) }}
        />
      )}
      <div className="playhead" style={{ left: pct(position) }} />
      {!peaks && !failed && (
        <span className="waveform-hint muted">{strings.looper.loadingWaveform}</span>
      )}
    </div>
  );
}

export function Looper({ pieceId, tracks, onTrackAdded }: Props) {
  const [saved] = useState(() => readResume().loopers[pieceId] ?? null);
  const [chosenTrack, setTrackFile] = useState<string | null>(
    saved?.track ?? tracks[0]?.file ?? null,
  );
  const trackFile = tracks.some((t) => t.file === chosenTrack)
    ? chosenTrack
    : (tracks[0]?.file ?? null);
  const [trackLoop, setTrackLoop] = useState<LoopWindow | null>(saved?.loop ?? null);
  const [showRecording, setShowRecording] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [rate, setRate] = useState(saved?.rate ?? 1);
  const [recordingLoop, setRecordingLoop] = useState<LoopWindow | null>(null);
  const [loopError, setLoopError] = useState<Said | null>(null);
  const takeOnScreen = useRef<{ open: boolean; loop: LoopWindow | null; rate: number }>({
    open: false,
    loop: null,
    rate: 1,
  });
  const carriedOver = useRef<{ file: string; positionSec: number } | null>(null);
  const metronome = useMetronome();
  const recorder = useRecorder({
    pieceId,
    countIn: { plan: metronomeCountIn(metronome.settings), play: metronome.playCountIn },
    onRecorded: () => {
      setShowRecording(true);
    },
    onKept: (ref) => {
      const take = takeOnScreen.current;
      const positionSec = take.open ? (audioRef.current?.currentTime ?? 0) : 0;
      console.info('dewidebug looper take kept; carrying its place over to the new track', {
        file: ref.file,
        takeShown: take.open,
        positionSec,
        loop: take.loop,
        rate: take.rate,
      });
      setTrackFile(ref.file);
      if (!take.open) {
        setTrackLoop(null);
        onTrackAdded();
        return;
      }
      carriedOver.current = { file: ref.file, positionSec };
      setTrackLoop(take.loop);
      const marked = take.loop;
      if (!marked) {
        onTrackAdded();
        return;
      }
      void api
        .putLoop(pieceId, ref.file, {
          id: newId(),
          name: units.loopName(1),
          startSec: marked.startSec,
          endSec: marked.endSec,
          rate: take.rate,
        })
        .then(
          () => {
            setLoopError(null);
          },
          (e: unknown) => {
            console.info('dewidebug looper take loop not saved on the new track', {
              why: String(e),
            });
            setLoopError(said(() => strings.looper.notSaved(whyOf(e))));
          },
        )
        .then(() => {
          onTrackAdded();
        });
    },
  });
  const { recording, keep } = recorder;
  const keptListed = keep.kind === 'saved' && tracks.some((t) => t.file === keep.file);
  const recordingAvailable = recording !== null && !keptListed;
  const openRecording = showRecording && recordingAvailable ? recording : null;
  const [playing, setPlaying] = useState(false);
  useStayAwake('busy', playing || recorder.phase.kind !== 'idle');
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const loop = openRecording ? recordingLoop : trackLoop;
  const setLoop = openRecording ? setRecordingLoop : setTrackLoop;
  const [looping, setLooping] = useState(saved?.looping ?? true);
  const loopsKey = `loops:${pieceId}:${tracks.map((t) => t.file).join(',')}`;
  const loopsState = useAsync(() => api.getLoops(pieceId), loopsKey);
  const loops = loopsState.data;
  const [mark, setMark] = useState<number | null>(null);
  const trackUrl = useFileUrl(pieceId, trackFile);
  const url = openRecording?.url ?? trackUrl;
  const waveform = usePeaks(url);
  const [mediaProblem, setMediaProblem] = useState<{ url: string; why: Said } | null>(null);
  const [playProblem, setPlayProblem] = useState<{ url: string; why: Said } | null>(null);
  const trackProblem =
    (mediaProblem?.url === url ? mediaProblem.why.text : null) ??
    waveform.failure?.text ??
    (playProblem?.url === url ? playProblem.why.text : null);
  useEffect(
    () =>
      whenListeningStarts(() => {
        const track = audioRef.current;
        if (track && !track.paused) track.pause();
      }),
    [],
  );
  const wraps = useRef(0);
  const restored = useRef(false);
  const lastSaved = useRef(0);

  const sourceKey = openRecording ? `recording:${String(openRecording.id)}` : 'track';
  const [shownSource, setShownSource] = useState(sourceKey);
  if (shownSource !== sourceKey) {
    console.info('dewidebug looper source changed; reset recording loop and position', {
      from: shownSource,
      to: sourceKey,
    });
    setShownSource(sourceKey);
    setRecordingLoop(null);
    setMark(null);
    setPosition(0);
    setDuration(0);
    setPlaying(false);
  }

  const remember = () => {
    if (!trackFile || !restored.current || openRecording) return;
    const positionSec = Math.round((audioRef.current?.currentTime ?? position) * 10) / 10;
    lastSaved.current = performance.now();
    rememberLooper(pieceId, { track: trackFile, positionSec, rate, loop, looping });
  };
  const rememberLater = useEffectEvent(remember);

  useEffect(() => {
    rememberLater();
  }, [trackFile, rate, loop, looping]);

  useEffect(() => {
    takeOnScreen.current = { open: openRecording !== null, loop, rate };
  });

  useEffect(() => {
    const unregister = onResumeFlush(() => {
      rememberLater();
    });
    return () => {
      unregister();
      rememberLater();
    };
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.preservesPitch = true;
    audio.playbackRate = rate;
  }, [rate, url]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (audio) {
        if (looping && shouldWrap(audio.currentTime, loop) && loop) {
          audio.currentTime = loop.startSec;
          wraps.current += 1;
        }
        setPosition(audio.currentTime);
        if (performance.now() - lastSaved.current > 2000) rememberLater();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [playing, looping, loop]);

  if (!url) {
    return (
      <section className="looper" aria-label={tips.looper.panel}>
        <p className="muted">{strings.looper.empty}</p>
        <RecordingControls recorder={recorder} />
      </section>
    );
  }

  const audio = () => audioRef.current;
  const seek = (sec: number) => {
    const a = audio();
    if (a) a.currentTime = sec;
    setPosition(sec);
  };
  const startPlayback = (a: HTMLAudioElement) => {
    a.play().then(
      () => {
        setPlayProblem(null);
      },
      (e: unknown) => {
        console.warn('dewidebug looper play refused', { url, why: String(e) });
        setPlayProblem({ url, why: said(() => strings.looper.playFailed(whyOf(e))) });
      },
    );
  };
  const toggle = () => {
    const a = audio();
    if (!a) return;
    if (a.paused) {
      if (looping && loop && (a.currentTime < loop.startSec || a.currentTime >= loop.endSec))
        a.currentTime = loop.startSec;
      startPlayback(a);
    } else a.pause();
  };
  const savedLoops = openRecording || !trackFile ? [] : (loops?.tracks[trackFile] ?? []);
  const settleLoopSave = (request: Promise<unknown>) => {
    request.then(
      () => {
        setLoopError(null);
      },
      (e: unknown) => {
        console.info('dewidebug looper loop change refused; reloading the saved loops', {
          why: String(e),
        });
        setLoopError(said(() => strings.looper.notSaved(whyOf(e))));
        loopsState.reload();
      },
    );
  };
  const saveLoop = (next: Loop) => {
    if (!loops || !trackFile) return;
    const track = trackFile;
    loopsState.setData((d) => (d ? withLoop(d, track, next) : d));
    settleLoopSave(api.putLoop(pieceId, track, next));
  };
  const deleteLoop = (gone: Loop) => {
    if (!loops || !trackFile) return;
    const track = trackFile;
    loopsState.setData((d) => (d ? withoutLoop(d, track, gone.id) : d));
    settleLoopSave(api.deleteLoop(pieceId, track, gone.id));
  };

  return (
    <section className="looper" aria-label={tips.looper.panel}>
      {tracks.length + (recordingAvailable ? 1 : 0) > 1 && (
        <select
          className="input"
          value={openRecording ? RECORDING_OPTION : (trackFile ?? '')}
          onChange={(e) => {
            if (e.target.value === RECORDING_OPTION) {
              setShowRecording(true);
              return;
            }
            setShowRecording(false);
            if (e.target.value !== trackFile) setTrackLoop(null);
            setTrackFile(e.target.value);
          }}
          data-testid="looper-source"
        >
          {tracks.map((t) => (
            <option key={t.file} value={t.file}>
              {t.name}
            </option>
          ))}
          {recordingAvailable && (
            <option value={RECORDING_OPTION}>{strings.recording.option}</option>
          )}
        </select>
      )}
      <audio
        ref={audioRef}
        src={url}
        preload="auto"
        data-testid="looper-audio"
        onLoadedMetadata={(e) => {
          const audio = e.currentTarget;
          setDuration(audio.duration);
          audio.preservesPitch = true;
          audio.playbackRate = rate;
          const carried = carriedOver.current;
          if (carried?.file === trackFile) {
            carriedOver.current = null;
            audio.currentTime = Math.min(carried.positionSec, Math.max(0, audio.duration - 0.1));
            setPosition(audio.currentTime);
            console.info('dewidebug looper opened the kept take at its place', {
              track: trackFile,
              at: audio.currentTime,
              loop,
            });
          } else if (!restored.current && saved?.track === trackFile && saved.positionSec > 0) {
            audio.currentTime = Math.min(saved.positionSec, Math.max(0, audio.duration - 0.1));
            setPosition(audio.currentTime);
            console.info('dewidebug looper resumed', {
              track: trackFile,
              at: audio.currentTime,
              rate,
              loop,
            });
          }
          restored.current = true;
        }}
        onError={(e) => {
          const why = e.currentTarget.error?.message ?? '';
          console.warn('dewidebug looper audio element error', {
            url,
            code: e.currentTarget.error?.code ?? null,
            why,
          });
          setMediaProblem({
            url,
            why: said(() =>
              why ? strings.looper.trackFailed(why) : strings.looper.trackFailedUnknown,
            ),
          });
        }}
        onPlay={() => {
          setPlaying(true);
          stopListening('the looper started');
        }}
        onPause={() => {
          setPlaying(false);
          remember();
        }}
        onEnded={(e) => {
          const audio = e.currentTarget;
          if (looping && loop) {
            audio.currentTime = loop.startSec;
            wraps.current += 1;
            startPlayback(audio);
            console.info('dewidebug looper wrapped at the end of the track', { loop });
            return;
          }
          setPlaying(false);
        }}
      />
      <Waveform
        peaks={waveform.peaks}
        failed={waveform.failure !== null}
        duration={duration}
        position={position}
        loop={loop}
        onSeek={seek}
        onSelect={(a, b) => {
          setLoop(normaliseLoop(a, b, duration));
          setLooping(true);
        }}
      />
      <div className="row">
        <button
          type="button"
          className={`btn ${playing ? 'coral' : 'primary'}`}
          onClick={toggle}
          data-testid="looper-play"
        >
          {playing ? strings.common.pause : strings.common.play}
        </button>
        <span className="time" data-testid="looper-time">
          {formatTime(position)} / {formatTime(duration)}
        </span>
        <div className="spacer" />
        <label className="row small-field">
          <span className="muted">{strings.common.speed}</span>
          <select
            className="input mini"
            value={rate}
            onChange={(e) => {
              setRate(Number(e.target.value));
            }}
            data-testid="looper-rate"
          >
            {RATES.map((r) => (
              <option key={r} value={r}>
                {Math.round(r * 100)}%
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <button
          type="button"
          className="btn small sun"
          title={tips.looper.mark}
          onClick={() => {
            if (mark === null) setMark(position);
            else {
              setLoop(normaliseLoop(mark, position, duration));
              setLooping(true);
              setMark(null);
            }
          }}
          data-testid="looper-mark"
        >
          {mark === null ? strings.looper.markStart : strings.looper.markEnd}
        </button>
        <LoopSwitch on={looping} disabled={!loop} onChange={setLooping} testId="looper-looping" />
        {loop && (
          <>
            <span className="muted" data-testid="looper-loop">
              {formatTime(loop.startSec)} → {formatTime(loop.endSec)}
            </span>
            <button
              type="button"
              className="btn small"
              disabled={!loops || openRecording !== null}
              title={openRecording ? tips.recording.loopsNeedTrack : undefined}
              onClick={() => {
                const name = window.prompt(
                  strings.looper.namePrompt,
                  units.loopName(savedLoops.length + 1),
                );
                if (!name) return;
                saveLoop({ id: newId(), name, startSec: loop.startSec, endSec: loop.endSec, rate });
              }}
              data-testid="looper-save"
            >
              {strings.looper.save}
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                setLoop(null);
              }}
            >
              {strings.looper.clear}
            </button>
          </>
        )}
      </div>
      <RecordingControls recorder={recorder} />
      {trackProblem && (
        <p className="error" role="alert" data-testid="looper-track-error">
          {trackProblem}
        </p>
      )}
      {(loopError ?? loopsState.error) && (
        <p className="error" data-testid="looper-error">
          {loopError?.text ?? strings.looper.loadFailed(loopsState.error ?? '')}{' '}
          <button type="button" className="btn small ghost" onClick={loopsState.reload}>
            {strings.common.retry}
          </button>
        </p>
      )}
      {savedLoops.length > 0 && (
        <ul className="saved-loops">
          {savedLoops.map((l) => (
            <li key={l.id} className="row">
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  setLoop({ startSec: l.startSec, endSec: l.endSec });
                  setLooping(true);
                  setRate(l.rate);
                  seek(l.startSec);
                }}
              >
                {strings.looper.saved(l.name)}
              </button>
              <span className="muted">
                {formatTime(l.startSec)}–{formatTime(l.endSec)} · {Math.round(l.rate * 100)}%
              </span>
              <span className="spacer" />
              <button
                type="button"
                className="btn small ghost"
                aria-label={tips.looper.deleteLoop(l.name)}
                onClick={() => {
                  deleteLoop(l);
                }}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
