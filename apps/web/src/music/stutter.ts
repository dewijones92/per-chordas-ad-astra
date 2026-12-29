interface Underruns {
  events: number;
  seconds: number;
}

export const LOOK_EVERY_SECONDS = 3;

export function underrunsOf(ctx: object): Underruns | null {
  if (!('playbackStats' in ctx)) return null;
  const stats: unknown = ctx.playbackStats;
  if (typeof stats !== 'object' || stats === null) return null;
  if (!('underrunEvents' in stats) || !('underrunDuration' in stats)) return null;
  const { underrunEvents: events, underrunDuration: seconds } = stats;
  return typeof events === 'number' && typeof seconds === 'number' ? { events, seconds } : null;
}

export class StutterWatch {
  private seen: Underruns | null = null;
  private lookedAt = 0;
  private times = 0;

  constructor(private readonly onStutter: (times: number) => void) {}

  forget(): void {
    if (this.times === 0) return;
    this.times = 0;
    this.onStutter(0);
  }

  begin(ctx: AudioContext): void {
    this.seen = underrunsOf(ctx);
    this.lookedAt = ctx.currentTime;
  }

  look(ctx: AudioContext, isLast = false): void {
    if (!this.seen || (!isLast && ctx.currentTime - this.lookedAt < LOOK_EVERY_SECONDS)) return;
    this.lookedAt = ctx.currentTime;
    const before = this.seen;
    const now = underrunsOf(ctx);
    if (!now || now.events <= before.events) return;
    this.seen = now;
    this.times += now.events - before.events;
    console.info('dewidebug sound stutter', {
      underrunEvents: now.events - before.events,
      underrunDuration: now.seconds - before.seconds,
      times: this.times,
      baseLatency: ctx.baseLatency,
      sampleRate: ctx.sampleRate,
    });
    this.onStutter(this.times);
  }
}
