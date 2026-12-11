import type { PracticeSession } from '@pcaa/shared';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { api } from '../api/client.ts';
import { useMetronome } from '../metronome/MetronomeProvider.tsx';
import { rememberTimer, savedTimer } from '../resume/resume.ts';
import {
  elapsedMs,
  formatDuration,
  heartbeat,
  idleTimer,
  pauseTimer,
  SLEEP_GAP_MS,
  startTimer,
  type TimerState,
} from './timer.ts';
import './practice.css';
import { strings, tips } from '../strings.ts';

const MINUTE_MS = 60_000;

interface Props {
  pieceId: string;
  onLogged: (session: PracticeSession) => void;
}

export function PracticeTimer({ pieceId, onLogged }: Props) {
  const metronome = useMetronome();
  const [timer, setTimer] = useState<TimerState>(() => {
    const spot = savedTimer(pieceId);
    return spot
      ? { runningSince: null, accumulatedMs: spot.accumulatedMs, startedAt: spot.startedAt }
      : idleTimer();
  });
  const [now, setNow] = useState(() => Date.now());
  const [logging, setLogging] = useState(false);
  const [bpm, setBpm] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [asleepMs, setAsleepMs] = useState<number | null>(null);
  const running = timer.runningSince !== null;
  const lastBeat = useRef(0);

  const [initialTimer] = useState(timer);
  const lastWritten = useRef<string | null>(null);
  const remember = useEffectEvent(() => {
    if (timer === initialTimer) return;
    const at = Date.now();
    const accumulatedMs = elapsedMs(heartbeat(timer, lastBeat.current, at).state, at);
    const spot =
      timer.startedAt === null || accumulatedMs <= 0
        ? null
        : { accumulatedMs: Math.round(accumulatedMs / 1000) * 1000, startedAt: timer.startedAt };
    const fingerprint = JSON.stringify(spot);
    if (fingerprint === lastWritten.current) return;
    lastWritten.current = fingerprint;
    rememberTimer(pieceId, spot);
  });

  useEffect(() => {
    remember();
  }, [timer]);

  useEffect(() => {
    const onHide = () => {
      remember();
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      remember();
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      remember();
    }, 5000);
    return () => {
      window.clearInterval(id);
    };
  }, [running]);
  const elapsed = elapsedMs(timer, now);

  const beat = useEffectEvent((at: number) => {
    const checked = heartbeat(timer, lastBeat.current, at);
    if (checked.asleepMs > 0) {
      console.info('dewidebug practice timer paused: the computer was asleep', {
        lastBeatAgoMs: at - lastBeat.current,
        asleepMs: checked.asleepMs,
        sleepGapMs: SLEEP_GAP_MS,
        keptMs: elapsedMs(checked.state, at),
      });
      setTimer(checked.state);
      setAsleepMs(checked.asleepMs);
    }
    lastBeat.current = at;
  });

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      beat(at);
    }, 250);
    return () => {
      window.clearInterval(id);
    };
  }, [running]);

  const finish = () => {
    const at = Date.now();
    setTimer((t) => pauseTimer(t, at));
    setNow(at);
    setBpm(String(metronome.settings.bpm));
    setLogging(true);
  };

  const save = async () => {
    if (timer.startedAt === null) return;
    const durationSec = Math.max(1, Math.round(elapsed / 1000));
    const parsedBpm = bpm.trim() === '' ? null : Math.round(Number(bpm));
    try {
      const session = await api.addSession({
        pieceId: pieceId as PracticeSession['pieceId'],
        startedAt: new Date(timer.startedAt).toISOString(),
        durationSec,
        bpm: parsedBpm !== null && Number.isFinite(parsedBpm) ? parsedBpm : null,
        note: note.trim(),
      });
      console.info('dewidebug practice session logged', { pieceId, durationSec, bpm: session.bpm });
      onLogged(session);
      setTimer(idleTimer());
      setLogging(false);
      setNote('');
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section className="practice-timer" aria-label={tips.timer.panel}>
      <div className="row">
        <span className={`clock${running ? ' running' : ''}`} data-testid="practice-clock">
          {formatDuration(elapsed)}
        </span>
        <div className="spacer" />
        {!logging && (
          <button
            type="button"
            className={`btn ${running ? 'sun' : 'teal'}`}
            data-testid="practice-start"
            onClick={() => {
              const at = Date.now();
              lastBeat.current = at;
              setAsleepMs(null);
              setTimer((t) => (running ? pauseTimer(t, at) : startTimer(t, at)));
              setNow(at);
            }}
          >
            {running
              ? strings.common.pause
              : timer.startedAt === null
                ? strings.timer.practise
                : strings.timer.resume}
          </button>
        )}
        {!logging && timer.startedAt !== null && (
          <button
            type="button"
            className="btn primary"
            onClick={finish}
            data-testid="practice-finish"
          >
            {strings.common.done}
          </button>
        )}
      </div>
      {asleepMs !== null && !running && timer.startedAt !== null && (
        <p className="muted" role="status" data-testid="practice-slept">
          {strings.timer.slept(Math.max(1, Math.round(asleepMs / MINUTE_MS)))}
        </p>
      )}
      {logging && (
        <form
          className="stack log-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="field">
            {strings.timer.topTempo}
            <input
              className="input"
              inputMode="numeric"
              value={bpm}
              onChange={(e) => {
                setBpm(e.target.value);
              }}
              data-testid="practice-bpm"
            />
          </label>
          <label className="field">
            {strings.timer.note}
            <input
              className="input"
              value={note}
              placeholder={tips.timer.note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
            />
          </label>
          {error && <p className="error">{error}</p>}
          <div className="row">
            <button type="submit" className="btn primary" data-testid="practice-save">
              {strings.timer.log} {formatDuration(elapsed)}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setLogging(false);
              }}
            >
              {strings.timer.keepGoing}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setTimer(idleTimer());
                setLogging(false);
              }}
            >
              {strings.timer.discard}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
