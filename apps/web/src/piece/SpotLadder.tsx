import { useState } from 'react';
import { useMetronome } from '../metronome/MetronomeProvider.tsx';
import { StartError } from '../metronome/StartError.tsx';
import { strings, tips } from '../strings.ts';
import type { HardSpot } from './hard-spots.ts';
import { ladderSettings } from './ladder.ts';

export function SpotLadder({
  spot,
  owner,
  saving,
  onRecord,
}: {
  spot: HardSpot;
  owner: string;
  saving: boolean;
  onRecord: (bpm: number, done: () => void) => void;
}) {
  const metronome = useMetronome();
  const [asked, setAsked] = useState(false);
  const mine = metronome.ladder?.owner === owner ? metronome.ladder : null;
  const climbing = mine !== null && mine.stoppedAt === null && metronome.running;
  const best = spot.bestBpm ?? 0;

  const start = () => {
    const settings = ladderSettings(metronome.settings, spot.bestBpm, spot.targetBpm);
    console.info('dewidebug hard spot ladder asked for', {
      spot: spot.id,
      best,
      target: spot.targetBpm,
      startBpm: settings.bpm,
      stepBpm: settings.trainer.stepBpm,
      everyBars: settings.trainer.everyBars,
    });
    setAsked(true);
    metronome.startLadder(owner, settings);
  };

  const now = climbing ? (metronome.tick?.bpm ?? mine.startBpm) : null;
  const stoppedAt = mine?.stoppedAt ?? null;

  return (
    <>
      <button
        type="button"
        className={`btn small ${climbing ? 'coral' : 'sun'}`}
        data-testid="spot-ladder"
        aria-pressed={climbing}
        title={climbing ? tips.piece.ladderStop(spot.name) : tips.piece.ladder(spot.name)}
        onClick={
          climbing
            ? () => {
                metronome.toggle();
              }
            : start
        }
      >
        {climbing ? strings.piece.ladderStop : strings.piece.ladder}
      </button>
      <StartError why={asked ? metronome.startError : null} testId="spot-ladder-error" />
      {now !== null && (
        <span className="muted" data-testid="spot-ladder-now" data-bpm={now}>
          {now >= spot.targetBpm
            ? strings.piece.ladderHolding(now)
            : strings.piece.ladderNow(now, spot.targetBpm)}
        </span>
      )}
      {stoppedAt !== null &&
        (stoppedAt > best ? (
          <button
            type="button"
            className="btn small teal"
            data-testid="spot-ladder-record"
            title={tips.piece.ladderRecord(spot.name, stoppedAt)}
            disabled={saving}
            onClick={() => {
              onRecord(stoppedAt, metronome.dismissLadder);
            }}
          >
            {strings.piece.ladderRecord(stoppedAt)}
          </button>
        ) : (
          <span className="muted" data-testid="spot-ladder-stopped">
            {strings.piece.ladderStopped(stoppedAt, best)}
          </span>
        ))}
    </>
  );
}
