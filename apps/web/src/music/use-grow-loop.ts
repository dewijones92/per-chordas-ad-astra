import type { GrowBy, GrowDir, LoopRange } from '@pcaa/shared';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { GrowLoop, spanIn } from './grow-loop.ts';
import type { Performance } from './performance.ts';

export interface GrowState {
  loop: GrowLoop;
  span: LoopRange | null;
  epoch: number;
  reset: (why: string) => void;
}

export function useGrowLoop(
  goal: LoopRange | null,
  by: GrowBy,
  dir: GrowDir,
  perf: Performance | undefined,
): GrowState {
  const [loop] = useState(() => new GrowLoop());
  const snapshot = useSyncExternalStore(loop.subscribe, loop.getSnapshot);
  const [epoch, setEpoch] = useState(0);
  const reset = useCallback(
    (why: string) => {
      if (loop.reset(why)) setEpoch((n) => n + 1);
    },
    [loop],
  );
  const span = perf && goal ? spanIn(snapshot, goal, by, dir, perf) : null;

  useEffect(() => {
    if (!perf) return;
    if (goal) loop.begin(goal, by, dir, perf);
    else loop.stop('grow off or no loop');
  }, [perf, goal, by, dir, loop, snapshot.version]);

  return { loop, span, epoch, reset };
}
