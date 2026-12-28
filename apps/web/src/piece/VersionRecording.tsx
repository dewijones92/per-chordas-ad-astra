import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.ts';
import { formatTime } from '../looper/loop-math.ts';
import { strings, tips } from '../strings.ts';
import { pauseRecording, recordingGone, recordingStarts } from './version-recording.ts';

interface Phase {
  kind: 'idle' | 'loading' | 'playing' | 'failed';
}

const IDLE: Phase = { kind: 'idle' };
const LOADING: Phase = { kind: 'loading' };
const PLAYING: Phase = { kind: 'playing' };
const FAILED: Phase = { kind: 'failed' };

export function VersionRecording({ pieceId, file }: { pieceId: string; file: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const wanted = useRef(false);
  const [phase, setPhase] = useState<Phase>(IDLE);
  const [length, setLength] = useState<number | null>(null);
  const [position, setPosition] = useState(0);

  const pause = useCallback(() => {
    wanted.current = false;
    audio.current?.pause();
    setPhase((now) => (now.kind === 'failed' ? now : IDLE));
  }, []);

  const fail = (why: string) => {
    if (!wanted.current) return;
    console.warn('dewidebug version recording failed', { pieceId, file, why });
    recordingGone(pause);
    wanted.current = false;
    setPhase(FAILED);
  };

  useEffect(() => {
    const element = audio.current;
    return () => {
      pause();
      element?.pause();
      recordingGone(pause);
    };
  }, [pause]);

  const isWanted = () => wanted.current;

  const play = async () => {
    const element = audio.current;
    if (!element) return;
    console.info('dewidebug version recording asked for', { pieceId, file });
    wanted.current = true;
    setPhase(LOADING);
    recordingStarts(pause);
    try {
      if (element.error !== null || !element.hasAttribute('src')) {
        const url = await api.resolveFileUrl(pieceId, file);
        if (!isWanted()) return;
        element.setAttribute('src', url);
      }
      await element.play();
    } catch (error) {
      fail(String(error));
    }
  };

  const on = phase.kind === 'loading' || phase.kind === 'playing';
  return (
    <div className="version-recording">
      <audio
        ref={audio}
        preload="none"
        data-testid="version-audio"
        onLoadedMetadata={(e) => {
          const { duration } = e.currentTarget;
          setLength(Number.isFinite(duration) ? duration : null);
        }}
        onTimeUpdate={(e) => {
          setPosition(e.currentTarget.currentTime);
        }}
        onPlaying={() => {
          setPhase(PLAYING);
        }}
        onPause={pause}
        onError={(e) => {
          fail(e.currentTarget.error?.message ?? 'unknown');
        }}
      />
      <button
        type="button"
        className={`btn small ${on ? 'coral' : 'teal'}`}
        title={tips.versions.listen}
        data-testid="version-listen"
        data-phase={phase.kind}
        onClick={() => {
          if (on) pauseRecording('its own button');
          else void play();
        }}
      >
        {on ? strings.versions.stopListening : strings.versions.listen}
      </button>
      {length !== null && (
        <>
          <input
            type="range"
            className="version-seek"
            aria-label={tips.versions.seek}
            aria-valuetext={formatTime(position)}
            min={0}
            max={length}
            step={0.1}
            value={Math.min(position, length)}
            onChange={(e) => {
              const to = Number(e.target.value);
              if (audio.current) audio.current.currentTime = to;
              setPosition(to);
            }}
          />
          <span className="time small-print" data-testid="version-time">
            {formatTime(position)} / {formatTime(length)}
          </span>
        </>
      )}
      {phase.kind === 'loading' && (
        <span className="muted small-print" role="status">
          {strings.versions.recordingLoading}
        </span>
      )}
      {phase.kind === 'failed' && (
        <span className="error" role="status" data-testid="version-recording-failed">
          {strings.versions.recordingFailed}
        </span>
      )}
    </div>
  );
}
