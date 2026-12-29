import { useEffect, useState } from 'react';
import { formatDuration } from '../practice/timer.ts';
import { strings, tips } from '../strings.ts';
import { followReportBox, recorder, useRecorder, useWaitingReports } from './problem.ts';
import { SendAgain } from './RecordProblem.tsx';
import { LIMIT_MINUTES } from './recorder.ts';
import './problem.css';

function RecordingBar({ startedAt, marks }: { startedAt: number; marks: number }) {
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const clock = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(clock);
    };
  }, []);
  return (
    <>
      <div className="problem-buttons">
        <span className="problem-time" role="timer" data-testid="problem-time">
          {strings.problem.recording(formatDuration(now - startedAt))}
        </span>
        <button
          type="button"
          className="btn"
          title={tips.problem.stop}
          data-testid="problem-stop"
          onClick={() => {
            void recorder.stop('person');
          }}
        >
          {strings.problem.stop}
        </button>
      </div>
      <button
        type="button"
        className="btn sun problem-mark"
        title={tips.problem.mark}
        data-testid="problem-mark"
        data-marks={marks}
        onClick={recorder.mark}
      >
        {marks === 0 ? strings.problem.mark : strings.problem.marked(marks)}
      </button>
    </>
  );
}

function CloseMessage() {
  return (
    <button
      type="button"
      className="btn small"
      title={tips.problem.close}
      data-testid="problem-close"
      onClick={recorder.close}
    >
      {strings.problem.close}
    </button>
  );
}

function KeptMessage({ recording }: { recording: string }) {
  const { why, notStored } = useWaitingReports();
  const isStored = !notStored.includes(recording);
  return (
    <>
      <p>{isStored ? strings.problem.kept : strings.problem.notStored}</p>
      {why !== null && <p data-testid="problem-why">{strings.problem.why(why)}</p>}
      <div className="problem-buttons">
        <SendAgain />
        <CloseMessage />
      </div>
    </>
  );
}

export function ProblemFloat() {
  const state = useRecorder();
  useEffect(() => followReportBox(), []);
  if (state.kind === 'idle') return null;
  if (state.kind === 'recording')
    return (
      <div
        className="problem-float"
        role="group"
        aria-label={tips.problem.bar}
        data-testid="problem-float"
        data-state={state.kind}
      >
        <RecordingBar key={state.startedAt} startedAt={state.startedAt} marks={state.marks} />
      </div>
    );
  return (
    <div
      className="problem-float"
      role="status"
      data-testid="problem-float"
      data-state={state.kind}
    >
      {state.stoppedBy === 'time-limit' && <p>{strings.problem.atTheLimit(LIMIT_MINUTES)}</p>}
      {state.kind === 'sending' && <p>{strings.problem.sending}</p>}
      {state.kind === 'sent' && (
        <>
          <p data-testid="problem-sent">{strings.problem.sent(state.id)}</p>
          <div className="problem-buttons">
            <CloseMessage />
          </div>
        </>
      )}
      {state.kind === 'waiting' && <KeptMessage recording={state.key} />}
    </div>
  );
}
