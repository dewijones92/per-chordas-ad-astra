import { strings, tips } from '../strings.ts';
import {
  recorder,
  sendWaitingReports,
  throwWaitingReportsAway,
  useRecorder,
  useReportBox,
  useWaitingReports,
} from './problem.ts';
import { LIMIT_MINUTES } from './recorder.ts';
import './problem.css';

export function SendAgain() {
  const { sending } = useWaitingReports();
  return (
    <button
      type="button"
      className="btn small sun"
      title={tips.problem.sendAgain}
      data-testid="problem-send-again"
      disabled={sending}
      onClick={sendWaitingReports}
    >
      {sending ? strings.problem.sending : strings.problem.sendAgain}
    </button>
  );
}

function WaitingReports() {
  const { keys, notStored, why } = useWaitingReports();
  if (keys.length === 0) return null;
  return (
    <div className="problem-waiting" role="status" data-testid="problem-waiting">
      <p>{strings.problem.waiting(keys.length)}</p>
      {notStored.length > 0 && <p>{strings.problem.notStored}</p>}
      {why !== null && <p>{strings.problem.why(why)}</p>}
      <div className="problem-buttons">
        <SendAgain />
        <button
          type="button"
          className="btn small"
          title={tips.problem.throwAway}
          data-testid="problem-throw-away"
          onClick={() => {
            if (window.confirm(strings.problem.throwAwayConfirm(keys.length)))
              throwWaitingReportsAway();
          }}
        >
          {strings.problem.throwAway}
        </button>
      </div>
    </div>
  );
}

export function RecordProblem({ onStart }: { onStart?: () => void }) {
  const on = useReportBox();
  const { kind } = useRecorder();
  if (!on) return null;
  return (
    <section className="problem-start" aria-label={tips.problem.bar} data-testid="problem-start">
      {kind === 'recording' ? (
        <p>{strings.problem.running}</p>
      ) : (
        <button
          type="button"
          className="btn coral"
          title={tips.problem.start}
          data-testid="problem-record"
          disabled={kind === 'sending'}
          onClick={() => {
            recorder.start();
            onStart?.();
          }}
        >
          {strings.problem.start}
        </button>
      )}
      <p className="muted small-print">{strings.problem.collects(LIMIT_MINUTES)}</p>
      <WaitingReports />
    </section>
  );
}
