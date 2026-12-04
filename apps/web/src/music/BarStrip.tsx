import type { BarHeat } from '@pcaa/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { heatLevel, type HeatLevel } from './pass-record.ts';
import type { PerfBar } from './performance.ts';
import { tips } from '../strings.ts';

export const CELL_WIDTH = 22;
const HEIGHT = 30;
const HEAT_BAND_PX: Record<HeatLevel, number> = { 0: 0, 1: 4, 2: 8, 3: 12 };
const HEAT_COLOUR = '#ff5d73';

export function hotText(bars: readonly PerfBar[], levels: readonly HeatLevel[]): string {
  const seen = new Set<number>();
  const hot: string[] = [];
  bars.forEach((bar, i) => {
    const level = levels[i] ?? 0;
    if (level === 0 || seen.has(bar.measure)) return;
    seen.add(bar.measure);
    hot.push(`${String(bar.number)}:${String(level)}`);
  });
  return hot.join(' ');
}

export interface BarRange {
  from: number;
  to: number;
}

export function rangeBetween(a: number, b: number): BarRange {
  return { from: Math.min(a, b), to: Math.max(a, b) };
}

export function isJumpBack(bars: readonly PerfBar[], index: number): boolean {
  const bar = bars[index];
  const previous = bars[index - 1];
  return bar !== undefined && previous !== undefined && bar.measure !== previous.measure + 1;
}

export function BarStrip({
  bars,
  current,
  loop,
  goal = null,
  loopOff = false,
  heat = null,
  onSeek,
  onLoop,
  onContextMenu,
}: {
  bars: readonly PerfBar[];
  current: number;
  loop: BarRange | null;
  goal?: BarRange | null;
  loopOff?: boolean;
  heat?: Readonly<Record<string, BarHeat>> | null;
  onSeek: (index: number) => void;
  onLoop: (range: BarRange) => void;
  onContextMenu?: (index: number, x: number, y: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ anchor: number; to: number; moved: boolean } | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const width = bars.length * CELL_WIDTH;
  const levels = useMemo(
    () => bars.map((bar) => (heat ? heatLevel(heat[String(bar.measure)]) : 0)),
    [bars, heat],
  );
  const hot = useMemo(() => hotText(bars, levels), [bars, levels]);
  const hoveredBar = hovered === null ? undefined : bars[hovered];
  const hoveredLevel = hovered === null ? 0 : (levels[hovered] ?? 0);
  const hoveredPlays = hoveredBar && heat ? (heat[String(hoveredBar.measure)]?.plays ?? 0) : 0;

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = Math.max(1, Math.floor(width * ratio));
    el.height = Math.floor(HEIGHT * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);
    const shown = drag?.moved ? rangeBetween(drag.anchor, drag.to) : loop;
    const goalShown = drag?.moved ? null : goal;
    ctx.font = '700 10px Nunito Variable, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    bars.forEach((bar, i) => {
      const x = i * CELL_WIDTH;
      const inLoop = shown !== null && i >= shown.from && i <= shown.to;
      const inGoal = goalShown !== null && i >= goalShown.from && i <= goalShown.to;
      ctx.fillStyle =
        i === current
          ? '#6d3df2'
          : inLoop
            ? loopOff && !drag?.moved
              ? '#fff1c7'
              : '#ffc53d'
            : inGoal
              ? '#fff1c7'
              : i % 2 === 0
                ? '#ffffff'
                : '#f6f3ff';
      ctx.fillRect(x, 0, CELL_WIDTH, HEIGHT);
      const band = HEAT_BAND_PX[levels[i] ?? 0];
      if (band > 0) {
        ctx.fillStyle = HEAT_COLOUR;
        ctx.fillRect(x, HEIGHT - band, CELL_WIDTH, band);
      }
      if (isJumpBack(bars, i)) {
        ctx.fillStyle = '#ff5d73';
        ctx.fillRect(x, 0, 3, HEIGHT);
      }
      ctx.fillStyle = i === current ? '#ffffff' : '#1d1533';
      ctx.fillText(String(bar.number), x + CELL_WIDTH / 2, HEIGHT / 2 + 1);
    });
    ctx.strokeStyle = '#1d1533';
    ctx.lineWidth = 2;
    if (shown) {
      ctx.strokeRect(
        shown.from * CELL_WIDTH + 1,
        1,
        (shown.to - shown.from + 1) * CELL_WIDTH - 2,
        HEIGHT - 2,
      );
    }
  }, [bars, current, loop, goal, loopOff, drag, width, levels]);

  useEffect(() => {
    const box = scroller.current;
    if (!box || drag) return;
    const x = current * CELL_WIDTH;
    if (
      x < box.scrollLeft + CELL_WIDTH * 2 ||
      x > box.scrollLeft + box.clientWidth - CELL_WIDTH * 3
    ) {
      box.scrollLeft = Math.max(0, x - box.clientWidth / 3);
    }
  }, [current, drag]);

  const indexAt = (clientX: number): number => {
    const rect = canvas.current?.getBoundingClientRect();
    const x = clientX - (rect?.left ?? 0);
    return Math.min(bars.length - 1, Math.max(0, Math.floor(x / CELL_WIDTH)));
  };

  return (
    <div className="barstrip" ref={scroller}>
      <canvas
        ref={canvas}
        className="barstrip-canvas"
        data-testid="playalong-bars"
        data-cell-width={CELL_WIDTH}
        data-hot={hot}
        title={hoveredLevel > 0 ? tips.playAlong.heatCell(hoveredLevel, hoveredPlays) : undefined}
        aria-label={tips.playAlong.barStrip}
        style={{ width: `${String(width)}px`, height: `${String(HEIGHT)}px` }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const at = indexAt(e.clientX);
          const extend = goal ?? loop;
          if (e.shiftKey && extend) {
            onLoop(
              rangeBetween(at < extend.from ? at : extend.from, at > extend.to ? at : extend.to),
            );
            return;
          }
          setDrag({ anchor: at, to: at, moved: false });
        }}
        onContextMenu={(e) => {
          if (!onContextMenu) return;
          e.preventDefault();
          const at = indexAt(e.clientX);
          console.info('dewidebug bar strip context menu', {
            bar: at,
            x: Math.round(e.clientX),
            y: Math.round(e.clientY),
          });
          onContextMenu(at, e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          const at = indexAt(e.clientX);
          setHovered(at);
          if (!drag) return;
          if (at !== drag.to) setDrag({ ...drag, to: at, moved: true });
        }}
        onPointerLeave={() => {
          setHovered(null);
        }}
        onPointerUp={(e) => {
          if (!drag) return;
          const at = indexAt(e.clientX);
          setDrag(null);
          if (drag.moved || at !== drag.anchor) onLoop(rangeBetween(drag.anchor, at));
          else onSeek(at);
        }}
        onPointerCancel={() => {
          setDrag(null);
        }}
      />
    </div>
  );
}
