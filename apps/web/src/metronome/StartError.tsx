import { strings } from '../strings.ts';

export function StartError({ why, testId }: { why: string | null; testId: string }) {
  if (!why) return null;
  return (
    <span className="error" role="alert" data-testid={testId}>
      {strings.metronome.startFailed(why)}
    </span>
  );
}
