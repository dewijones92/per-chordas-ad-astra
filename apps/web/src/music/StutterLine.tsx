import { strings } from '../strings.ts';

export function StutterLine({ times, testId }: { times: number; testId: string }) {
  if (times === 0) return null;
  return (
    <span className="stutter-line small-print" role="status" data-testid={testId}>
      {strings.common.stuttered(times)}
    </span>
  );
}
