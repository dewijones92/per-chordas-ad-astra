export type GainPoint = readonly [seconds: number, gain: number];

type Wanted = number | readonly GainPoint[];

interface Planned {
  wanted: Wanted;
  song: number;
  start: number;
  end: number;
  leaving: number;
}

export const GLIDE_SECONDS = 0.02;

function gainAt(points: readonly GainPoint[], seconds: number): number {
  const next = points.findIndex(([at]) => at > seconds);
  const before = points[next - 1];
  const after = points[next];
  if (!before || !after) return 1;
  const share = (seconds - before[0]) / (after[0] - before[0]);
  return before[1] + (after[1] - before[1]) * share;
}

function levelOf(wanted: Wanted, seconds: number): number {
  return typeof wanted === 'number' ? wanted : gainAt(wanted, seconds);
}

function drawTheRest(
  param: AudioParam,
  points: readonly GainPoint[],
  from: number,
  at: number,
): void {
  points.forEach(([seconds, gain], i) => {
    if (seconds <= from) return;
    const when = at + seconds - from;
    if (i === 0) param.setValueAtTime(gain, when);
    else param.linearRampToValueAtTime(gain, when);
  });
}

export function followGain(
  param: AudioParam,
  points: readonly GainPoint[],
  from: number,
  at: number,
): void {
  param.cancelScheduledValues(at);
  param.setValueAtTime(gainAt(points, from), at);
  drawTheRest(param, points, from, at);
}

export class GainLine {
  private planned: Planned | null = null;

  constructor(private readonly param: AudioParam) {}

  follow(points: readonly GainPoint[], from: number, at: number, now: number): void {
    if (this.planned) {
      const { song, end } = this.glide(points, from, at, now);
      drawTheRest(this.param, points, song, end);
      return;
    }
    followGain(this.param, points, from, at);
    this.planned = { wanted: points, song: from, start: at, end: at, leaving: 1 };
  }

  hold(level: number, at: number, now: number): void {
    if (this.planned) {
      this.glide(level, 0, at, now);
      return;
    }
    this.param.cancelScheduledValues(at);
    this.param.setValueAtTime(level, at);
    this.planned = { wanted: level, song: 0, start: at, end: at, leaving: 1 };
  }

  levelAt(at: number): number {
    const { planned } = this;
    if (!planned) return 1;
    const { wanted, song, start, end, leaving } = planned;
    if (at >= end) return levelOf(wanted, song + at - end);
    if (at <= start) return leaving;
    return leaving + ((levelOf(wanted, song) - leaving) * (at - start)) / (end - start);
  }

  private glide(wanted: Wanted, from: number, at: number, now: number): Planned {
    const start = Math.max(now, at - GLIDE_SECONDS);
    const end = Math.max(at, start + GLIDE_SECONDS);
    const song = from + end - at;
    const leaving = this.levelAt(start);
    this.param.cancelScheduledValues(start);
    this.param.linearRampToValueAtTime(leaving, start);
    this.param.linearRampToValueAtTime(levelOf(wanted, song), end);
    this.planned = { wanted, song, start, end, leaving };
    return this.planned;
  }
}
