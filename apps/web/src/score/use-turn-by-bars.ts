import { useEffect, type RefObject } from 'react';
import { useMetronome } from '../metronome/MetronomeProvider.tsx';
import type { ScoreViewerHandle } from './ScoreViewer.tsx';
import type { PageBarsMap, TurnByBarsRun } from './turn-by-bars.ts';

interface Options {
  enabled: boolean;
  pageBars: PageBarsMap;
  pageCount: number;
  viewer: RefObject<ScoreViewerHandle | null>;
}

export function useTurnByBars(
  run: TurnByBarsRun,
  { enabled, pageBars, pageCount, viewer }: Options,
): void {
  const { tick, running, settings } = useMetronome();
  const beatsPerBar = settings.beatsPerBar;

  useEffect(() => {
    run.configure({
      pageBars,
      pageCount,
      beatsPerBar,
      currentPage: () => viewer.current?.position()?.page ?? null,
      turn: () => {
        viewer.current?.turn(1);
      },
    });
  }, [run, pageBars, pageCount, beatsPerBar, viewer]);

  useEffect(() => {
    run.observe(tick, running, enabled);
  }, [run, tick, running, enabled, pageBars, pageCount]);

  useEffect(
    () => () => {
      run.observe(null, false, false);
    },
    [run],
  );
}
