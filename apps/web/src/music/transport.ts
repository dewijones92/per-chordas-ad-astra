import {
  PLAY_ALONG_MAX_SPEED,
  PLAY_ALONG_MIN_SPEED,
  speedPercentExact,
  type RampMode,
} from '@pcaa/shared';
export interface Timed {
  start: number;
  end: number;
  soundStart?: number;
  soundEnd?: number;
}

export interface Loop {
  start: number;
  end: number;
}

export interface Anchor {
  ctx: number;
  song: number;
  speed: number;
}

export interface Ramp {
  step: number;
  target: number;
  mode: RampMode;
}

export interface Scheduled<T extends Timed = Timed> {
  note: T;
  when: number;
  duration: number;
}

export interface WrapDecision {
  speed: number;
  loop: Loop;
}

export type WrapPlan = (wrapCtx: number, speed: number, loop: Loop) => WrapDecision;

export interface PassTaken {
  speed: number;
  loop: Loop;
}

export interface WrapTaken {
  ended: Loop;
  next: Loop;
}

export interface PassAhead {
  start: number;
  seconds: number;
  speed: number;
  pending: boolean;
}

export const START_LEAD_SECONDS = 0.06;
const PASS_SPEED_GRAIN = 10_000_000;
const SAME_LOOP_EPSILON = 1e-9;
const MAX_PENDING_WRAPS = 16;

export function nextPassSpeed(speed: number, ramp: Ramp): number {
  const raw = ramp.mode === 'fixed' ? speed + ramp.step : speed * (1 + ramp.step);
  const faster = Math.round(raw * PASS_SPEED_GRAIN) / PASS_SPEED_GRAIN;
  return Math.max(speed, Math.min(ramp.target, faster));
}
export function previousPassSpeed(speed: number, ramp: Ramp, floor: number): number {
  const raw = ramp.mode === 'fixed' ? speed - ramp.step : speed / (1 + ramp.step);
  const slower = Math.round(raw * PASS_SPEED_GRAIN) / PASS_SPEED_GRAIN;
  return Math.min(speed, Math.max(floor, slower));
}
export function sameLoopSpan(a: Loop | null, b: Loop | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    Math.abs(a.start - b.start) < SAME_LOOP_EPSILON && Math.abs(a.end - b.end) < SAME_LOOP_EPSILON
  );
}
export function rampAtTarget(speed: number, ramp: Ramp): boolean {
  return speed >= ramp.target - 1e-9;
}
export function rampNextPercent(speed: number, ramp: Ramp): number | null {
  if (rampAtTarget(speed, ramp)) return null;
  const next = nextPassSpeed(speed, ramp);
  if (next <= speed + 1e-9) return null;
  return speedPercentExact(next);
}
export function clampSpeed(speed: number): number {
  return Math.min(PLAY_ALONG_MAX_SPEED, Math.max(PLAY_ALONG_MIN_SPEED, speed));
}

function firstAtOrAfter(notes: readonly Timed[], song: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((notes[mid]?.start ?? Infinity) < song - 1e-6) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export class Transport<T extends Timed = Timed> {
  private anchors: Anchor[] = [];
  private paused = 0;
  private cursor = 0;
  private scheduledUntil = 0;
  private startsAt = 0;
  private wholePass: number | null = null;
  private passes: { ctx: number; speed: number; loop: Loop }[] = [];
  private wraps: { ctx: number; loop: Loop; next: Loop; lead: number; before: number }[] = [];
  playing = false;
  speed = 1;
  loop: Loop | null = null;
  ramp: Ramp | null = null;
  wrapPlan: WrapPlan | null = null;
  limit: (() => number | null) | null = null;
  onWrap: ((at: number, lead: number, ended: Loop, next: Loop) => void) | null = null;
  loopLead: ((song: number, speed: number) => number) | null = null;

  constructor(
    private notes: readonly T[],
    private readonly duration: number,
  ) {}

  setNotes(notes: readonly T[]): boolean {
    if (notes === this.notes) return false;
    this.notes = notes;
    return true;
  }

  songAt(ctx: number): number {
    if (!this.playing) return this.paused;
    let anchor = this.anchors[0];
    for (const a of this.anchors) if (a.ctx <= ctx) anchor = a;
    if (!anchor) return this.paused;
    const song = anchor.song + Math.max(0, ctx - anchor.ctx) * anchor.speed;
    return this.loop ? song : Math.min(song, this.duration);
  }

  startPoint(): number {
    let from = this.paused >= this.duration - 1e-3 ? 0 : this.paused;
    if (this.loop && (from < this.loop.start || from >= this.loop.end)) from = this.loop.start;
    return from;
  }

  play(ctx: number): void {
    if (this.playing) return;
    const from = this.startPoint();
    this.playing = true;
    this.startsAt = ctx + START_LEAD_SECONDS;
    this.restartAt(from, this.startsAt, ctx);
  }

  running(ctx: number): boolean {
    return this.playing && ctx >= this.resumesAt(ctx) - 1e-9;
  }

  pause(ctx: number, song?: number): void {
    if (!this.playing) return;
    this.paused = song ?? this.songAt(ctx);
    this.playing = false;
    this.anchors = [];
    this.passes = [];
    this.dropWraps('pause', ctx);
    this.wholePass = null;
  }

  get wrapScheduled(): boolean {
    return this.wraps.length > 0;
  }

  seek(song: number, ctx: number): void {
    const target = Math.min(Math.max(0, song), this.duration);
    if (!this.playing) {
      this.paused = target;
      return;
    }
    this.dropWraps('seek', ctx);
    this.restartAt(target, Math.max(ctx + START_LEAD_SECONDS, this.resumesAt(ctx)), ctx);
  }

  speedAt(ctx: number): number {
    const coming = this.anchors
      .slice(Math.max(0, this.anchorIndexAt(ctx)))
      .find((a) => a.speed > 0);
    return coming?.speed ?? this.speed;
  }

  private anchorIndexAt(ctx: number): number {
    let index = -1;
    this.anchors.forEach((a, i) => {
      if (a.ctx <= ctx) index = i;
    });
    return index;
  }

  resumesAt(ctx: number): number {
    const index = this.anchorIndexAt(ctx);
    const here = this.anchors[index];
    const held = here?.speed === 0 ? (this.anchors[index + 1]?.ctx ?? ctx) : ctx;
    const pending = index < 0 ? (this.anchors[0]?.ctx ?? ctx) : ctx;
    return Math.max(ctx, this.startsAt, held, pending);
  }

  setSpeed(speed: number, ctx: number): boolean {
    const next = clampSpeed(speed);
    if (Math.abs(next - this.speed) < 1e-9) return false;
    const now = this.songAt(ctx);
    this.speed = next;
    if (this.playing) this.restartAt(now, this.resumesAt(ctx), ctx);
    return true;
  }

  defaultWrapPlan(speed: number, loop: Loop): WrapDecision {
    const next = this.ramp ? nextPassSpeed(speed, this.ramp) : speed;
    if (this.ramp)
      console.info('dewidebug ramp next pass', {
        from: speed,
        to: next,
        mode: this.ramp.mode,
        step: this.ramp.step,
        target: this.ramp.target,
      });
    return { speed: next, loop };
  }

  setLoop(loop: Loop | null, ctx: number): boolean {
    const next = loop && loop.end > loop.start ? loop : null;
    if (sameLoopSpan(next, this.loop)) return false;
    this.loop = next;
    if (!this.playing) {
      if (this.loop && (this.paused < this.loop.start || this.paused >= this.loop.end)) {
        this.paused = this.loop.start;
      }
      return true;
    }
    const now = this.songAt(ctx);
    const inside = this.loop ? now >= this.loop.start && now < this.loop.end : true;
    this.dropWraps('loop change', ctx);
    this.restartAt(inside ? now : (this.loop?.start ?? now), this.resumesAt(ctx), ctx);
    return true;
  }

  finished(ctx: number): boolean {
    return this.playing && !this.loop && this.songAt(ctx) >= this.duration;
  }

  pump(ctx: number, horizon: number, include: (note: T) => boolean): Scheduled<T>[] {
    if (!this.playing) return [];
    const out: Scheduled<T>[] = [];
    const until = ctx + horizon;
    let guard = 0;
    while (this.scheduledUntil < until && guard++ < 64) {
      const anchor = this.anchors.at(-1);
      if (!anchor || anchor.speed <= 0) break;
      const songFrom = anchor.song + (this.scheduledUntil - anchor.ctx) * anchor.speed;
      let songTo = anchor.song + (until - anchor.ctx) * anchor.speed;
      const cap = this.limit?.() ?? null;
      const capped = cap !== null && cap >= songFrom - 1e-6 && cap < songTo;
      if (capped) songTo = cap;
      const loop = this.loop;
      const wraps = loop !== null && songTo >= loop.end;
      if (wraps) songTo = loop.end;
      while (this.cursor < this.notes.length) {
        const note = this.notes[this.cursor];
        if (!note || note.start >= songTo - 1e-9) break;
        this.cursor += 1;
        if (note.start < songFrom - 1e-9 || !include(note)) continue;
        const from = note.soundStart ?? note.start;
        const to = note.soundEnd ?? note.end;
        if (loop && from >= loop.end) continue;
        const end = loop ? Math.min(to, loop.end) : to;
        out.push({
          note,
          when: anchor.ctx + (from - anchor.song) / anchor.speed,
          duration: Math.max(0.02, (end - from) / anchor.speed),
        });
      }
      if (wraps) {
        const wrapCtx = anchor.ctx + (loop.end - anchor.song) / anchor.speed;
        const plan = this.wrapPlan
          ? this.wrapPlan(wrapCtx, anchor.speed, loop)
          : this.defaultWrapPlan(anchor.speed, loop);
        const speed = plan.speed;
        const next = plan.loop;
        if (this.ramp && !rampAtTarget(anchor.speed, this.ramp) && rampAtTarget(speed, this.ramp))
          console.info('dewidebug ramp reached target', {
            from: anchor.speed,
            to: speed,
            target: this.ramp.target,
            mode: this.ramp.mode,
            step: this.ramp.step,
          });
        this.speed = speed;
        this.loop = next;
        if (this.wholePass !== null)
          this.passes = [...this.passes, { ctx: wrapCtx, speed: this.wholePass, loop }].slice(
            -MAX_PENDING_WRAPS,
          );
        this.wholePass = speed;
        const lead = Math.max(0, this.loopLead?.(next.start, speed) ?? 0);
        this.wraps = [
          ...this.wraps,
          { ctx: wrapCtx, loop, next, lead, before: anchor.speed },
        ].slice(-MAX_PENDING_WRAPS);
        if (lead > 0) this.anchors.push({ ctx: wrapCtx, song: next.start, speed: 0 });
        this.anchors.push({ ctx: wrapCtx + lead, song: next.start, speed });
        this.anchors = this.anchors.filter((a, i, all) => i >= all.length - 4 || a.ctx > ctx - 1);
        this.cursor = firstAtOrAfter(this.notes, next.start);
        this.scheduledUntil = wrapCtx + lead;
        this.onWrap?.(wrapCtx, lead, loop, next);
      } else if (capped) {
        this.scheduledUntil = anchor.ctx + (songTo - anchor.song) / anchor.speed;
        break;
      } else {
        this.scheduledUntil = until;
      }
    }
    return out;
  }

  takePasses(ctx: number): PassTaken[] {
    const done = this.passes.filter((p) => p.ctx <= ctx);
    this.passes = this.passes.filter((p) => p.ctx > ctx);
    return done.map(({ speed, loop }) => ({ speed, loop }));
  }

  takeWrapped(ctx: number): WrapTaken[] {
    const done = this.wraps.filter((w) => w.ctx <= ctx);
    this.wraps = this.wraps.filter((w) => w.ctx > ctx);
    return done.map((w) => ({ ended: w.loop, next: w.next }));
  }

  passAhead(ctx: number): PassAhead | null {
    if (!this.playing) return null;
    const startsIn = this.resumesAt(ctx) - ctx;
    if (startsIn > 1e-9)
      return {
        start: this.songAt(ctx),
        seconds: startsIn,
        speed: this.speedAt(ctx),
        pending: false,
      };
    const wrap = this.wraps.find((w) => w.ctx > ctx);
    if (wrap)
      return {
        start: wrap.next.start,
        seconds: wrap.ctx + wrap.lead - ctx,
        speed: this.speed,
        pending: true,
      };
    const loop = this.loop;
    if (!loop) return null;
    const speed = this.speedAt(ctx);
    const lead = Math.max(0, this.loopLead?.(loop.start, speed) ?? 0);
    return {
      start: loop.start,
      seconds: Math.max(0, (loop.end - this.songAt(ctx)) / speed) + lead,
      speed,
      pending: true,
    };
  }

  takeWraps(ctx: number): Loop[] {
    return this.takeWrapped(ctx).map((w) => w.ended);
  }

  private dropWraps(why: string, ctx: number): void {
    const first = this.wraps.find((w) => w.ctx > ctx);
    if (first) {
      console.info('dewidebug transport scheduled wrap dropped, speed back to the ending pass', {
        why,
        speed: this.speed,
        back: first.before,
        wrapAt: first.ctx.toFixed(3),
        at: ctx.toFixed(3),
      });
      this.speed = first.before;
    }
    this.wraps = [];
  }

  private restartAt(song: number, ctx: number, now: number): void {
    this.passes = this.passes.filter((p) => p.ctx <= now);
    this.wraps = [];
    this.wholePass = this.loop && Math.abs(song - this.loop.start) < 1e-9 ? this.speed : null;
    this.anchors = [{ ctx, song, speed: this.speed }];
    this.cursor = firstAtOrAfter(this.notes, song);
    this.scheduledUntil = ctx;
    this.paused = song;
  }
}
