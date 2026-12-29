import type { PumpMeter } from '../sound/open-sounds.ts';

export interface PumpTally {
  ticks: number;
  worstLateMs: number;
  scheduled: number;
  inThePast: number;
  leastAheadMs: number | null;
}

const nothing = (): PumpTally => ({
  ticks: 0,
  worstLateMs: 0,
  scheduled: 0,
  inThePast: 0,
  leastAheadMs: null,
});

export class PumpCounts implements PumpMeter {
  private tally = nothing();
  private lastTickAt: number | null = null;

  constructor(private readonly now: () => number) {}

  begin(): void {
    this.lastTickAt = null;
  }

  tick(everyMs: number): void {
    const now = this.now();
    if (this.lastTickAt !== null)
      this.tally.worstLateMs = Math.max(this.tally.worstLateMs, now - this.lastTickAt - everyMs);
    this.lastTickAt = now;
    this.tally.ticks += 1;
  }

  scheduled(secondsAhead: number): void {
    const aheadMs = secondsAhead * 1000;
    this.tally.scheduled += 1;
    if (aheadMs < 0) this.tally.inThePast += 1;
    this.tally.leastAheadMs = Math.min(this.tally.leastAheadMs ?? aheadMs, aheadMs);
  }

  take(): PumpTally {
    const { tally } = this;
    this.tally = nothing();
    return tally;
  }
}
