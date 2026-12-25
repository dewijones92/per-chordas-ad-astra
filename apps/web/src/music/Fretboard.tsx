import { useEffect, useMemo, useRef, useState } from 'react';
import { strings, tips } from '../strings.ts';
import type { Strings } from '../strings/shape.ts';
import type { StaffColour } from './colours.ts';
import { keyUpAt } from './falling.ts';
import {
  MAX_FRET,
  neckAt,
  neckCounts,
  neckTuning,
  planNeck,
  shownFrets,
  type NeckMoment,
} from './fretboard.ts';
import { dotText, drawNeck, offRows } from './fretboard-draw.ts';
import type { FrameFeed } from './frame-feed.ts';
import { LEFT_OUT, type Lanes } from './hands.ts';
import { capoFor, noteName, pitchName, transposeFifths } from './keys.ts';
import type { ScoreModel } from './model.ts';
import type { Performance } from './performance.ts';

const WHY = {
  low: 'neckLow',
  high: 'neckHigh',
  crowded: 'neckCrowded',
  cut: 'neckStopped',
} as const satisfies Record<NeckMoment['off'][number]['why'], keyof Strings['playAlong']>;

function offLines(
  names: readonly string[],
  rows: number,
  more: Strings['playAlong']['neckMore'],
): string[] {
  if (names.length <= rows) return [...names];
  const shown = names.slice(0, rows - 1);
  return [...shown, more(names.length - shown.length)];
}

export function Fretboard({
  score,
  perf,
  lanes,
  hiddenLanes,
  colours,
  transpose,
  tails,
  frames,
}: {
  score: ScoreModel;
  perf: Performance;
  lanes: Lanes;
  hiddenLanes: readonly number[];
  colours: readonly StaffColour[];
  transpose: number;
  tails: boolean;
  frames: FrameFeed;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const capo = capoFor(transpose) ?? 0;
  const flats = transposeFifths(perf.keyFifths, transpose) < 0;
  const { laneOf } = lanes;
  const shown = useMemo(
    () => perf.notes.filter((n) => ![...hiddenLanes, LEFT_OUT].includes(laneOf(n))),
    [perf, laneOf, hiddenLanes],
  );
  const open = useMemo(() => neckTuning(score, shown), [score, shown]);
  const plan = useMemo(
    () =>
      planNeck(shown, {
        open,
        shift: transpose - capo,
        topFret: MAX_FRET - capo,
        keyUp: (n) => keyUpAt(n, tails),
      }),
    [shown, open, transpose, capo, tails],
  );
  const counts = useMemo(() => neckCounts(plan), [plan]);
  const frets = shownFrets(plan, capo);
  const roomForOff = counts.off + counts.cut > 0;
  const words = strings.playAlong;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setSize({
        width: Math.floor(entry.contentRect.width),
        height: Math.floor(entry.contentRect.height),
      });
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || size.width === 0 || size.height === 0) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = Math.floor(size.width * ratio);
    el.height = Math.floor(size.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    let drawn: string | null = null;
    return frames.listen(({ position, lit }) => {
      const now = neckAt(plan, lit, position);
      const dots = now.lit.flatMap((spot) => {
        const colour = colours[laneOf(spot.note)];
        return colour
          ? [
              {
                string: spot.string,
                fret: spot.fret + capo,
                fill: colour.fill,
                given: spot.given,
                name: pitchName(spot.note.pitch + transpose, flats),
              },
            ]
          : [];
      });
      const names = now.off.map(({ note, why }) =>
        words[WHY[why]](noteName(note.pitch + transpose, flats)),
      );
      const litText = dots.map((d) => dotText(d, open.length)).join(' ');
      const offText = now.off
        .map(({ note, why }) => `${String(note.pitch + transpose)}:${why}`)
        .join(' ');
      el.dataset['position'] = position.toFixed(3);
      const picture = `${litText}|${offText}`;
      if (picture === drawn) return;
      drawn = picture;
      el.dataset['lit'] = litText;
      el.dataset['off'] = offText;
      drawNeck(ctx, {
        width: size.width,
        height: size.height,
        open,
        frets,
        capo,
        flats,
        roomForOff,
        dots,
        off: offLines(names, offRows(size.height), words.neckMore),
      });
    });
  }, [
    frames,
    plan,
    size,
    colours,
    laneOf,
    transpose,
    capo,
    flats,
    open,
    frets,
    roomForOff,
    words,
  ]);

  return (
    <div className="fretboard" data-testid="fretboard">
      <div className="fretboard-legend" data-testid="fretboard-legend">
        {capo > 0 && <strong>{strings.playAlong.capo(capo)}</strong>}
        {counts.given > 0 && (
          <span title={tips.playAlong.neckGiven}>{strings.playAlong.neckGiven(counts.given)}</span>
        )}
        {counts.guessed > 0 && (
          <span title={tips.playAlong.neckGuessed}>
            {strings.playAlong.neckGuessed(counts.guessed)}
          </span>
        )}
        {counts.off > 0 && (
          <span title={tips.playAlong.neckOff}>{strings.playAlong.neckOff(counts.off)}</span>
        )}
        {counts.cut > 0 && (
          <span title={tips.playAlong.neckCut}>{strings.playAlong.neckCut(counts.cut)}</span>
        )}
      </div>
      <div className="fretboard-neck" ref={box}>
        <canvas
          ref={canvas}
          className="fretboard-canvas"
          role="img"
          aria-label={tips.playAlong.neck}
          data-testid="fretboard-canvas"
          data-capo={capo}
          data-frets={frets}
          data-open={open.join(' ')}
          style={{ width: `${String(size.width)}px`, height: `${String(size.height)}px` }}
        />
      </div>
    </div>
  );
}
