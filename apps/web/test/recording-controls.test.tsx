import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RecordingControls } from '../src/looper/RecordingControls.tsx';
import type { RecorderState } from '../src/looper/use-recorder.ts';
import { strings, tips } from '../src/strings.ts';

function recorderIn(phase: RecorderState['phase']): RecorderState {
  return {
    phase,
    elapsedSec: 0,
    error: null,
    notice: null,
    recording: null,
    keep: { kind: 'idle' },
    start: vi.fn(),
    stop: vi.fn(),
    discard: vi.fn(),
    keepAsTrack: vi.fn(),
  };
}

describe('the Record button while a count-in plays', () => {
  it('is the button that cancels it, and it says which beat the count is on', () => {
    const recorder = recorderIn({ kind: 'counting', beat: 3, beats: 4 });
    render(<RecordingControls recorder={recorder} />);

    const button = screen.getByTestId('recording-start');
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(recorder.start).not.toHaveBeenCalled();

    expect(button).toHaveTextContent(strings.recording.countingIn(3));
    expect(button).toHaveAttribute('title', tips.recording.cancelCount);
    expect(screen.getByTestId('recording-controls')).toHaveAttribute('data-phase', 'counting');
  });

  it('starts a count-in when idle and is not clickable while the microphone opens', () => {
    const idle = recorderIn({ kind: 'idle' });
    const { unmount } = render(<RecordingControls recorder={idle} />);
    fireEvent.click(screen.getByTestId('recording-start'));
    expect(idle.start).toHaveBeenCalledTimes(1);
    expect(idle.stop).not.toHaveBeenCalled();
    unmount();

    render(<RecordingControls recorder={recorderIn({ kind: 'starting' })} />);
    expect(screen.getByTestId('recording-start')).toBeDisabled();
    expect(screen.getByTestId('recording-start')).toHaveTextContent(strings.recording.starting);
  });
});
