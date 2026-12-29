import { useEffect, useState, useSyncExternalStore } from 'react';
import { formatTime } from '../looper/loop-math.ts';
import { Listening, type Listened } from '../music/listen.ts';
import { stopListening } from '../music/one-at-a-time.ts';
import { StutterLine } from '../music/StutterLine.tsx';
import { strings, tips } from '../strings.ts';
import { useStayAwake } from '../ui/stay-awake.ts';

export function VersionListen({ pieceId, version }: { pieceId: string; version: Listened }) {
  const [listening] = useState(() => new Listening(pieceId, version));
  const { transpose } = version;
  const { phase, position, length, piano, plays, stutters } = useSyncExternalStore(
    listening.watch,
    listening.now,
  );
  const on = phase === 'loading' || phase === 'playing';
  useStayAwake('busy', phase === 'playing');
  useEffect(() => {
    void listening.playedNotes();
    return listening.stop;
  }, [listening]);
  useEffect(() => {
    listening.setTranspose(transpose);
  }, [listening, transpose]);

  return (
    <div className="version-listen">
      <button
        type="button"
        className={`btn ${on ? 'coral' : 'teal'}`}
        title={tips.versions.listen}
        data-testid="version-listen"
        data-phase={phase}
        onClick={() => {
          if (on) stopListening('its own button');
          else listening.start();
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
              listening.seek(Number(e.target.value));
            }}
          />
          <span className="time small-print" data-testid="version-time">
            {formatTime(position)} / {formatTime(length)}
          </span>
        </>
      )}
      {phase === 'loading' && (
        <span className="muted small-print" role="status">
          {piano
            ? strings.versions.pianoLoading(piano.loaded, piano.total)
            : strings.versions.listenLoading}
        </span>
      )}
      {phase === 'failed' && (
        <span className="error" role="status" data-testid="version-listen-failed">
          {strings.versions.listenFailed}
        </span>
      )}
      <span
        className="version-plays small-print"
        data-testid="version-plays"
        data-plays={plays ?? 'asking'}
        title={plays === null ? undefined : tips.versions.plays[plays]}
      >
        {plays === null ? strings.versions.playsAsking : strings.versions.plays[plays]}
      </span>
      <StutterLine times={stutters} testId="version-stutter" />
    </div>
  );
}
