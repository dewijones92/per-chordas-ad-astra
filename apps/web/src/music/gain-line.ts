export type GainPoint = readonly [seconds: number, gain: number];

type LevelAt = (songSeconds: number) => number;

interface Planned {
  wanted: LevelAt;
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

function drawTheRest(
  param: AudioParam,
  points: readonly GainPoint[],
  from: number,
  at: number,
  share: number,
): void {
  points.forEach(([seconds, gain], i) => {
    if (seconds <= from) return;
    const when = at + seconds - from;
    if (i === 0) param.setValueAtTime(gain * share, when);
    else param.linearRampToValueAtTime(gain * share, when);
  });
}

export function followGain(
  param: AudioParam,
  points: readonly GainPoint[],
  from: number,
  at: number,
  share = 1,
): void {
  param.cancelScheduledValues(at);
  param.setValueAtTime(gainAt(points, from) * share, at);
  drawTheRest(param, points, from, at, share);
}

export class GainLine {
  private planned: Planned | null = null;

  constructor(private readonly param: AudioParam) {}

  follow(points: readonly GainPoint[], from: number, at: number, now: number, share = 1): void {
    const wanted: LevelAt = (seconds) => gainAt(points, seconds) * share;
    if (this.planned) {
      const { song, end } = this.glide(wanted, from, at, now);
      drawTheRest(this.param, points, song, end, share);
      return;
    }
    followGain(this.param, points, from, at, share);
    this.planned = { wanted, song: from, start: at, end: at, leaving: 1 };
  }

  hold(level: number, at: number, now: number): void {
    const wanted: LevelAt = () => level;
    if (this.planned) {
      this.glide(wanted, 0, at, now);
      return;
    }
    this.param.cancelScheduledValues(at);
    this.param.setValueAtTime(level, at);
    this.planned = { wanted, song: 0, start: at, end: at, leaving: 1 };
  }

  levelAt(at: number): number {
    const { planned } = this;
    if (!planned) return 1;
    const { wanted, song, start, end, leaving } = planned;
    if (at >= end) return wanted(song + at - end);
    if (at <= start) return leaving;
    return leaving + ((wanted(song) - leaving) * (at - start)) / (end - start);
  }

  private glide(wanted: LevelAt, from: number, at: number, now: number): Planned {
    const start = Math.max(now, at - GLIDE_SECONDS);
    const end = Math.max(at, start + GLIDE_SECONDS);
    const song = from + end - at;
    const leaving = this.levelAt(start);
    this.param.cancelScheduledValues(start);
    this.param.linearRampToValueAtTime(leaving, start);
    this.param.linearRampToValueAtTime(wanted(song), end);
    this.planned = { wanted, song, start, end, leaving };
    return this.planned;
  }
}
