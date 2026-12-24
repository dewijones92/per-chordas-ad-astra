import { FINGER_COLOUR, SUGGESTED_COLOUR } from './falling.ts';
import { pitchName } from './keys.ts';

const NAMES_WIDTH = 18;
const OPEN_WIDTH = 26;
const OFF_WIDTH = 150;
const OFF_ROW = 17;
const TOP_PAD = 12;
const NUMBERS_HEIGHT = 16;
const EDGE = 6;
const INLAYS = [3, 5, 7, 9, 15, 17, 19, 21] as const;
const DOUBLE_INLAYS = [12, 24] as const;
const NUMBERED = [...INLAYS, ...DOUBLE_INLAYS];
const FONT = 'Nunito Variable, system-ui, sans-serif';
const INK = '#1d1533';
const WOOD = '#fff3cf';
const FRET_WIRE = '#c9a95c';
const INLAY = '#f0d692';
const CAPO = '#5c5470';
const STRING_WIRE = '#8b8299';

export interface NeckDot {
  string: number;
  fret: number;
  fill: string;
  given: boolean;
  name: string;
}

export interface NeckView {
  width: number;
  height: number;
  open: readonly number[];
  frets: number;
  capo: number;
  flats: boolean;
  roomForOff: boolean;
  dots: readonly NeckDot[];
  off: readonly string[];
}

export interface NeckGeometry {
  nut: number;
  right: number;
  fretWidth: number;
  radius: number;
  xOf: (fret: number) => number;
  yOf: (string: number) => number;
}

export function neckGeometry(
  view: Pick<NeckView, 'width' | 'height' | 'open' | 'frets' | 'roomForOff'>,
): NeckGeometry {
  const nut = NAMES_WIDTH + OPEN_WIDTH;
  const right = Math.max(nut + 1, view.width - EDGE - (view.roomForOff ? OFF_WIDTH : 0));
  const fretWidth = (right - nut) / view.frets;
  const gaps = Math.max(1, view.open.length - 1);
  const gap = Math.max(1, (view.height - TOP_PAD - NUMBERS_HEIGHT - EDGE) / gaps);
  return {
    nut,
    right,
    fretWidth,
    radius: Math.max(4, Math.min(gap / 2 + 1, fretWidth / 2 - 1, 11)),
    xOf: (fret) => (fret === 0 ? nut - OPEN_WIDTH / 2 : nut + (fret - 0.5) * fretWidth),
    yOf: (string) => TOP_PAD + (view.open.length - 1 - string) * gap,
  };
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
}

function drawDot(ctx: CanvasRenderingContext2D, g: NeckGeometry, dot: NeckDot): void {
  const x = g.xOf(dot.fret);
  const y = g.yOf(dot.string);
  ctx.save();
  circle(ctx, x, y, g.radius);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  circle(ctx, x, y, Math.max(2, g.radius - 2.5));
  ctx.fillStyle = dot.fill;
  ctx.fill();
  circle(ctx, x, y, g.radius);
  ctx.strokeStyle = dot.given ? FINGER_COLOUR : SUGGESTED_COLOUR;
  ctx.lineWidth = dot.given ? 2.5 : 1.5;
  ctx.setLineDash(dot.given ? [] : [3, 2]);
  ctx.stroke();
  ctx.restore();
  if (g.radius < 6) return;
  ctx.font = `900 ${String(Math.min(11, Math.round(g.radius * 1.15)))}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(dot.name, x, y + 0.5);
}

export function drawNeck(ctx: CanvasRenderingContext2D, view: NeckView): void {
  const g = neckGeometry(view);
  const top = g.yOf(view.open.length - 1);
  const bottom = g.yOf(0);
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = WOOD;
  ctx.fillRect(g.nut, top - 4, g.right - g.nut, bottom - top + 8);

  ctx.fillStyle = INLAY;
  const middle = (top + bottom) / 2;
  const inlay = Math.min(5, g.fretWidth / 5);
  for (const fret of INLAYS) {
    if (fret > view.frets) continue;
    circle(ctx, g.xOf(fret), middle, inlay);
    ctx.fill();
  }
  for (const fret of DOUBLE_INLAYS) {
    if (fret > view.frets) continue;
    for (const y of [top + (bottom - top) * 0.3, top + (bottom - top) * 0.7]) {
      circle(ctx, g.xOf(fret), y, inlay);
      ctx.fill();
    }
  }

  ctx.strokeStyle = FRET_WIRE;
  ctx.lineWidth = 2;
  for (let fret = 1; fret <= view.frets; fret++) {
    const x = g.nut + fret * g.fretWidth;
    ctx.beginPath();
    ctx.moveTo(x, top - 4);
    ctx.lineTo(x, bottom + 4);
    ctx.stroke();
  }
  ctx.fillStyle = INK;
  ctx.fillRect(g.nut - 3, top - 5, 5, bottom - top + 10);

  ctx.font = `800 11px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  view.open.forEach((pitch, string) => {
    const y = g.yOf(string);
    ctx.strokeStyle = STRING_WIRE;
    ctx.lineWidth = 1 + (view.open.length - 1 - string) * 0.3;
    ctx.beginPath();
    ctx.moveTo(g.nut - OPEN_WIDTH + 2, y);
    ctx.lineTo(g.right, y);
    ctx.stroke();
    ctx.fillStyle = CAPO;
    ctx.fillText(pitchName(pitch, view.flats), NAMES_WIDTH / 2, y);
  });

  ctx.font = `700 11px ${FONT}`;
  for (const fret of NUMBERED) {
    if (fret > view.frets) continue;
    ctx.fillStyle = CAPO;
    ctx.fillText(String(fret), g.xOf(fret), view.height - NUMBERS_HEIGHT / 2);
  }

  if (view.capo > 0) {
    const width = Math.min(14, g.fretWidth * 0.6);
    ctx.beginPath();
    ctx.roundRect(g.xOf(view.capo) - width / 2, top - 8, width, bottom - top + 16, 5);
    ctx.fillStyle = CAPO;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  for (const dot of view.dots) drawDot(ctx, g, dot);

  ctx.font = `800 12px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = INK;
  view.off.forEach((text, i) => {
    ctx.fillText(text, g.right + 10, TOP_PAD + i * OFF_ROW, OFF_WIDTH - 14);
  });
  ctx.textAlign = 'start';
}

export function dotText(dot: NeckDot, strings: number): string {
  const from = dot.given ? 'file' : 'guess';
  return `${String(strings - dot.string)}:${String(dot.fret)}:${from}:${dot.name}:${dot.fill}`;
}

export function offRows(height: number): number {
  return Math.max(1, Math.floor((height - TOP_PAD) / OFF_ROW));
}
