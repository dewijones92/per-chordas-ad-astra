import { strings, tips } from '../strings.ts';
import { formatTime } from './loop-math.ts';
import { DistractionFreeNotice } from '../ui/DistractionFree.tsx';
import type { RecorderState } from './use-recorder.ts';

export function RecordingControls({ recorder }: { recorder: RecorderState }) {
  const { phase, recording, keep, error, notice } = recorder;
  const counting = phase.kind === 'counting';
  const busyLabel =
    phase.kind === 'counting'
      ? strings.recording.countingIn(phase.beat)
      : phase.kind === 'starting'
        ? strings.recording.starting
        : phase.kind === 'preparing'
          ? strings.recording.preparing
          : strings.recording.record;
  return (
    <div
      className="recording-controls"
      role="group"
      aria-label={tips.recording.panel}
      data-testid="recording-controls"
      data-phase={phase.kind}
    >
      <div className="row">
        {phase.kind === 'recording' ? (
          <>
            <button
              type="button"
              className="btn small coral"
              title={tips.recording.stop}
              onClick={recorder.stop}
              data-testid="recording-stop"
            >
              {strings.recording.stop}
            </button>
            <span className="recording-elapsed" role="status" data-testid="recording-elapsed">
              {strings.recording.recording(formatTime(recorder.elapsedSec))}
            </span>
          </>
        ) : (
          <button
            type="button"
            className={`btn small ${counting ? 'coral' : 'teal'}`}
            title={counting ? tips.recording.cancelCount : tips.recording.record}
            disabled={phase.kind !== 'idle' && !counting}
            onClick={counting ? recorder.stop : recorder.start}
            data-testid="recording-start"
          >
            {busyLabel}
          </button>
        )}
      </div>
      {(phase.kind !== 'idle' || error !== null) && (
        <DistractionFreeNotice testId="distraction-free-recording">
          {phase.kind === 'recording' ? (
            strings.recording.recording(formatTime(recorder.elapsedSec))
          ) : phase.kind === 'idle' ? (
            <span className="error">{error}</span>
          ) : (
            busyLabel
          )}
        </DistractionFreeNotice>
      )}
      {error && (
        <p className="error" data-testid="recording-error">
          {error}
        </p>
      )}
      {notice && (
        <p className="muted" data-testid="recording-notice">
          {notice}
        </p>
      )}
      {recording && keep.kind !== 'saved' && (
        <div className="row" data-testid="recording-ready">
          <span title={tips.recording.yours} data-testid="recording-yours">
            {strings.recording.yours(formatTime(recording.seconds))}
          </span>
          <button
            type="button"
            className="btn small sun"
            title={tips.recording.keep}
            disabled={keep.kind === 'saving'}
            onClick={recorder.keepAsTrack}
            data-testid="recording-keep"
          >
            {keep.kind === 'saving' ? strings.recording.saving : strings.recording.keep}
          </button>
          <button
            type="button"
            className="btn small ghost"
            title={tips.recording.discard}
            disabled={keep.kind === 'saving'}
            onClick={recorder.discard}
            data-testid="recording-discard"
          >
            {strings.recording.discard}
          </button>
        </div>
      )}
      {keep.kind === 'failed' && (
        <p className="error" data-testid="recording-keep-error">
          {strings.recording.keepFailed(keep.message)}
        </p>
      )}
      {keep.kind === 'saved' && (
        <p data-testid="recording-saved">{strings.recording.saved(keep.name)}</p>
      )}
    </div>
  );
}
