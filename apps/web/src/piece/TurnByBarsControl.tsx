import { useSyncExternalStore } from 'react';
import type { Countdown, TurnByBarsRun } from '../score/turn-by-bars.ts';
import { strings, tips } from '../strings.ts';

function countdownText(countdown: Countdown): string | null {
  switch (countdown.kind) {
    case 'idle':
      return null;
    case 'bars':
      return strings.turnBars.countdown(countdown.bars);
    case 'unset':
      return strings.turnBars.unset(countdown.page);
  }
}

export function TurnByBarsControl({
  on,
  onChange,
  run,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  run: TurnByBarsRun;
}) {
  const countdown = useSyncExternalStore(run.subscribe, run.getSnapshot);
  const text = on ? countdownText(countdown) : null;
  return (
    <div className="turn-bars" data-testid="turn-by-bars-control">
      <button
        type="button"
        className="btn small"
        aria-pressed={on}
        title={tips.turnBars.toggle}
        data-testid="turn-by-bars"
        onClick={() => {
          onChange(!on);
        }}
      >
        {strings.turnBars.toggle}
      </button>
      {text !== null && (
        <span className="muted" role="status" data-testid="turn-countdown">
          {text}
        </span>
      )}
    </div>
  );
}
