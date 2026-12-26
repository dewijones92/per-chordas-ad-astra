import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import { rememberZoom, savedZoom } from '../resume/resume.ts';
import { useLayout, type Layout } from '../ui/layout.ts';
import { clampZoom } from './zoom.ts';

export const zoomPlace = (spot: string, layout: Layout): string =>
  layout === 'desktop' ? spot : `${spot}@${layout}`;

export function useRememberedZoom(spot: string) {
  const place = zoomPlace(spot, useLayout());
  const saved = useMemo(() => clampZoom(savedZoom(place) ?? 1), [place]);
  const [chosen, setChosen] = useState<Readonly<Record<string, number>>>({});
  const zoom = chosen[place] ?? saved;
  const recorded = useRef(new Map<string, number>());
  const setZoom = useCallback(
    (action: SetStateAction<number>) => {
      setChosen((all) => {
        const from = all[place] ?? saved;
        const to = typeof action === 'function' ? action(from) : action;
        return to === from ? all : { ...all, [place]: to };
      });
    },
    [place, saved],
  );
  useEffect(() => {
    if (zoom === (recorded.current.get(place) ?? saved)) return;
    recorded.current.set(place, zoom);
    rememberZoom(place, zoom);
  }, [zoom, place, saved]);
  return [zoom, setZoom] as const;
}
