import type { Waiting } from './report-queue.ts';

export const FIRST_RETRY_MS = 30_000;
export const LONGEST_RETRY_MS = 10 * 60_000;

export class Retry {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waitMs = FIRST_RETRY_MS;
  private isOver = false;

  constructor(
    private readonly waiting: () => Waiting,
    private readonly attempt: () => Promise<void>,
  ) {}

  readonly follow = (): void => {
    const { keys, sending } = this.waiting();
    if (keys.length === 0) {
      this.forgetTimer();
      this.waitMs = FIRST_RETRY_MS;
      return;
    }
    if (this.isOver || sending || this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.waitMs = Math.min(this.waitMs * 2, LONGEST_RETRY_MS);
      void this.attempt().then(this.follow);
    }, this.waitMs);
  };

  stop(): void {
    this.isOver = true;
    this.forgetTimer();
  }

  private forgetTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
