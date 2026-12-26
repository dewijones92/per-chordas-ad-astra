import type { BarHeat } from '@pcaa/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  RIBBON_EDGE,
  RIBBON_FILL,
  RIBBON_LANE_HEIGHT,
  RIBBON_ROW_HEIGHT,
  RIBBON_ROW_PAD,
  ribbonAt,
  ribbonsText,
  type DrawnRibbon,
  type RibbonLayout,
} from './loop-ribbons.ts';
import { heatLevel, type HeatLevel } from './pass-record.ts';
import type { PerfBar } from './performance.ts';
import { tips, units } from '../strings.ts';
import { useLongPress } from '../ui/long-press.ts';

export const CELL_WIDTH = 22;
const HEIGHT = 30;
const HEAT_BAND_PX: Record<HeatLevel, number> = { 0: 0, 1: 4, 2: 8, 3: 12 };
const HEAT_COLOUR = '#ff5d73';
const RIBBON_INK = '#1d1533';
const RIBBON_ACTIVE = '#ffc53d';
const RIBBON_TEXT_ON_DARK = '#ffffff';
const RIBBON_TEXT_PAD = 4;

function drawRibbon(ctx: CanvasRenderingContext2D, ribbon: DrawnRibbon): void {
  const y = HEIGHT + RIBBON_ROW_PAD + ribbon.lane * RIBBON_LANE_HEIGHT;
  const h = RIBBON_LANE_HEIGHT - 1;
  const w = ribbon.x1 - ribbon.x0;
  const hollow = ribbon.state === 'hollow';
  ctx.fillStyle = hollow ? '#ffffff' : RIBBON_FILL[ribbon.level];
  ctx.fillRect(ribbon.x0, y, w, h);
  ctx.lineWidth = 1;
  ctx.strokeStyle = RIBBON_EDGE[ribbon.level];
  if (hollow) ctx.setLineDash([3, 2]);
  ctx.strokeRect(ribbon.x0 + 0.5, y + 0.5, w - 1, h - 1);
  ctx.setLineDash([]);
  if (ribbon.pinned) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = RIBBON_INK;
    ctx.strokeRect(ribbon.x0 + 1, y + 1, w - 2, h - 2);
  }
  if (ribbon.active) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = RIBBON_ACTIVE;
    ctx.strokeRect(ribbon.x0 + 1, y + 1, w - 2, h - 2);
  }
  const text = units.times(ribbon.passes);
  if (ctx.measureText(text).width + RIBBON_TEXT_PAD * 2 > w) return;
  ctx.fillStyle = hollow || ribbon.level < 3 ? RIBBON_INK : RIBBON_TEXT_ON_DARK;
  ctx.fillText(text, ribbon.x0 + w / 2, y + h / 2 + 0.5);
}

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
  ribbons = null,
  onSeek,
  onLoop,
  onContextMenu,
  onRibbon,
  onRibbonContextMenu,
}: {
  bars: readonly PerfBar[];
  current: number;
  loop: BarRange | null;
  goal?: BarRange | null;
  loopOff?: boolean;
  heat?: Readonly<Record<string, BarHeat>> | null;
  ribbons?: RibbonLayout | null;
  onSeek: (index: number) => void;
  onLoop: (range: BarRange) => void;
  onContextMenu?: (index: number, x: number, y: number) => void;
  onRibbon?: (ribbon: DrawnRibbon) => void;
  onRibbonContextMenu?: (ribbon: DrawnRibbon, x: number, y: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{
    anchor: number;
    to: number;
    moved: boolean;
    tapOnly: boolean;
  } | null>(null);
  const [scrolls, setScrolls] = useState(false);
  const touched = useRef<DrawnRibbon | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [hoveredRibbon, setHoveredRibbon] = useState<DrawnRibbon | null>(null);
  const width = bars.length * CELL_WIDTH;
  const height = HEIGHT + (ribbons ? RIBBON_ROW_HEIGHT : 0);
  const ribbonText = useMemo(() => ribbonsText(ribbons), [ribbons]);
  const shownRibbon =
    ribbons?.drawn.find((r) => r.key === hoveredRibbon?.key && r.x0 === hoveredRibbon.x0) ?? null;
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
    el.height = Math.floor(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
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
    if (ribbons) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, HEIGHT, width, RIBBON_ROW_HEIGHT);
      ctx.font = '700 9px Nunito Variable, system-ui, sans-serif';
      ribbons.drawn.forEach((ribbon) => {
        drawRibbon(ctx, ribbon);
      });
    }
  }, [bars, current, loop, goal, loopOff, drag, width, height, levels, ribbons]);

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

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const observer = new ResizeObserver(() => {
      setScrolls(width > box.clientWidth);
    });
    observer.observe(box);
    return () => {
      observer.disconnect();
    };
  }, [width]);

  const indexAt = (clientX: number): number => {
    const rect = canvas.current?.getBoundingClientRect();
    const x = clientX - (rect?.left ?? 0);
    return Math.min(bars.length - 1, Math.max(0, Math.floor(x / CELL_WIDTH)));
  };

  const ribbonUnder = (clientX: number, clientY: number): DrawnRibbon | null => {
    if (!ribbons) return null;
    const rect = canvas.current?.getBoundingClientRect();
    if (!rect) return null;
    return ribbonAt(ribbons.drawn, clientX - rect.left, clientY - rect.top - HEIGHT);
  };

  const chooseRibbon = (ribbon: DrawnRibbon) => {
    console.info('dewidebug ribbon clicked', {
      key: ribbon.key,
      passes: ribbon.passes,
      loop: ribbon.loop,
    });
    onRibbon?.(ribbon);
  };

  const openMenu = (x: number, y: number): boolean => {
    const ribbon = ribbonUnder(x, y);
    if (ribbon && onRibbonContextMenu) {
      console.info('dewidebug ribbon context menu', {
        key: ribbon.key,
        x: Math.round(x),
        y: Math.round(y),
      });
      onRibbonContextMenu(ribbon, x, y);
      return true;
    }
    if (!onContextMenu) return false;
    const at = indexAt(x);
    console.info('dewidebug bar strip context menu', {
      bar: at,
      x: Math.round(x),
      y: Math.round(y),
    });
    onContextMenu(at, x, y);
    return true;
  };
  const longPress = useLongPress(openMenu);

  return (
    <div className="barstrip" ref={scroller}>
      <canvas
        ref={canvas}
        className="barstrip-canvas"
        data-testid="playalong-bars"
        data-cell-width={CELL_WIDTH}
        data-hot={hot}
        data-ribbons={ribbonText}
        data-ribbons-hidden={ribbons ? ribbons.hidden : undefined}
        data-ribbon-row-top={ribbons ? HEIGHT : undefined}
        title={
          shownRibbon
            ? shownRibbon.tooltip
            : hoveredLevel > 0
              ? tips.playAlong.heatCell(hoveredLevel, hoveredPlays)
              : undefined
        }
        aria-label={tips.playAlong.barStrip}
        style={{
          width: `${String(width)}px`,
          height: `${String(height)}px`,
          cursor: shownRibbon ? 'pointer' : undefined,
          touchAction: scrolls ? 'pan-x' : 'none',
        }}
        onPointerDown={(e) => {
          longPress.press(e);
          touched.current = null;
          if (e.button !== 0) return;
          const ribbon = ribbonUnder(e.clientX, e.clientY);
          if (ribbon) {
            if (e.pointerType === 'touch') touched.current = ribbon;
            else chooseRibbon(ribbon);
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          if (ribbons && e.clientY - rect.top >= HEIGHT) {
            console.info('dewidebug ribbon row pressed with no ribbon under it', {
              x: Math.round(e.clientX - rect.left),
              lanes: ribbons.drawn.length,
            });
            return;
          }
          e.currentTarget.setPointerCapture(e.pointerId);
          const at = indexAt(e.clientX);
          const extend = goal ?? loop;
          if (e.shiftKey && extend) {
            onLoop(
              rangeBetween(at < extend.from ? at : extend.from, at > extend.to ? at : extend.to),
            );
            return;
          }
          setDrag({
            anchor: at,
            to: at,
            moved: false,
            tapOnly: scrolls && e.pointerType === 'touch',
          });
        }}
        onContextMenu={(e) => {
          const alreadyOpen = !longPress.opensMenu();
          if (alreadyOpen || openMenu(e.clientX, e.clientY)) e.preventDefault();
        }}
        onPointerMove={(e) => {
          longPress.move(e);
          const at = indexAt(e.clientX);
          setHovered(at);
          const under = drag ? null : ribbonUnder(e.clientX, e.clientY);
          setHoveredRibbon((prev) =>
            prev?.key === under?.key && prev?.x0 === under?.x0 ? prev : under,
          );
          if (!drag || drag.tapOnly) return;
          if (at !== drag.to) setDrag({ ...drag, to: at, moved: true });
        }}
        onPointerLeave={() => {
          setHovered(null);
          setHoveredRibbon(null);
        }}
        onPointerUp={(e) => {
          const ribbon = touched.current;
          touched.current = null;
          setDrag(null);
          if (longPress.release()) return;
          if (ribbon) chooseRibbon(ribbon);
          if (!drag) return;
          const at = drag.tapOnly ? drag.anchor : indexAt(e.clientX);
          if (drag.moved || at !== drag.anchor) onLoop(rangeBetween(drag.anchor, at));
          else onSeek(at);
        }}
        onPointerCancel={() => {
          longPress.cancel();
          touched.current = null;
          setDrag(null);
        }}
      />
    </div>
  );
}
