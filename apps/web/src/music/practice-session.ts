import { Slug, speedPercent, type NewPracticeSession } from '@pcaa/shared';
import { units } from '../strings/en.ts';

export const LOG_MIN_MS = 60_000;
export const LOG_IDLE_MS = 120_000;

export class PlayAlongLog {
  private startedAt: number | null = null;
  private runningSince: number | null = null;
  private playedMs = 0;
  private lastActivity = 0;
  private maxSpeed = 0;
  private readonly loops = new Map<string, number>();

  play(now: number, speed: number): void {
    this.startedAt ??= now;
    this.runningSince ??= now;
    this.lastActivity = now;
    this.noteSpeed(speed);
  }

  pause(now: number): void {
    if (this.runningSince !== null) this.playedMs += Math.max(0, now - this.runningSince);
    this.runningSince = null;
    this.lastActivity = now;
  }

  get running(): boolean {
    return this.runningSince !== null;
  }

  noteSpeed(speed: number): void {
    this.maxSpeed = Math.max(this.maxSpeed, speed);
  }

  noteLoop(label: string): void {
    if (!this.loops.has(label)) this.loops.set(label, 0);
  }

  notePass(label: string): void {
    this.loops.set(label, (this.loops.get(label) ?? 0) + 1);
  }

  played(now: number): number {
    return this.playedMs + (this.runningSince === null ? 0 : Math.max(0, now - this.runningSince));
  }

  due(now: number): boolean {
    return (
      this.runningSince === null &&
      this.played(now) >= LOG_MIN_MS &&
      now - this.lastActivity >= LOG_IDLE_MS
    );
  }

  take(
    now: number,
    target: { pieceId: string; name: string; baseBpm: number | null },
  ): NewPracticeSession | null {
    const played = this.played(now);
    const startedAt = this.startedAt;
    const speed = this.maxSpeed;
    const loops = [...this.loops].map(([label, passes]) =>
      passes > 0 ? units.loopedTimes(label, passes) : label,
    );
    this.startedAt = null;
    this.runningSince = null;
    this.playedMs = 0;
    this.maxSpeed = 0;
    this.loops.clear();
    if (played < LOG_MIN_MS || startedAt === null) return null;
    const bpm = target.baseBpm === null ? null : Math.round(target.baseBpm * speed);
    const looped = loops.length > 0 ? `, looped ${loops.join(', ')}` : '';
    return {
      pieceId: Slug.parse(target.pieceId),
      startedAt: new Date(startedAt).toISOString(),
      durationSec: Math.max(1, Math.round(played / 1000)),
      bpm: bpm !== null && bpm >= 20 && bpm <= 400 ? bpm : null,
      note: `Play-along: ${target.name}${looped}, up to ${String(speedPercent(speed))}% speed`.slice(
        0,
        2000,
      ),
    };
  }
}

export interface PracticeTarget {
  pieceId: string;
  file: string;
  name: string;
  baseBpm: number | null;
}

export class PlayAlongPractice {
  private readonly log = new PlayAlongLog();
  private target: PracticeTarget | null = null;
  private speed = 1;
  private readonly unsent: NewPracticeSession[] = [];

  restore(session: NewPracticeSession): void {
    this.unsent.push(session);
    console.info('dewidebug play-along practice kept to send again', {
      durationSec: session.durationSec,
      startedAt: session.startedAt,
      waiting: this.unsent.length,
    });
  }

  hasUnsent(): boolean {
    return this.unsent.length > 0;
  }

  drainUnsent(): NewPracticeSession[] {
    return this.unsent.splice(0);
  }

  attach(next: PracticeTarget, now: number): NewPracticeSession | null {
    const switched = this.target !== null && this.target.file !== next.file;
    const flushed = switched ? this.flush(now) : null;
    this.target = next;
    return flushed;
  }

  play(now: number, speed: number): void {
    this.speed = speed;
    this.log.play(now, speed);
  }

  pause(now: number): void {
    this.log.pause(now);
  }

  noteLoop(label: string): void {
    this.log.noteLoop(label);
  }

  notePass(label: string): void {
    this.log.notePass(label);
  }

  due(now: number): boolean {
    return this.target !== null && this.log.due(now);
  }

  flush(now: number): NewPracticeSession | null {
    const wasPlaying = this.log.running;
    this.log.pause(now);
    const session = this.target ? this.log.take(now, this.target) : null;
    if (wasPlaying) this.log.play(now, this.speed);
    console.info('dewidebug play-along practice flushed', {
      logged: session !== null,
      durationSec: session?.durationSec ?? null,
      resumed: wasPlaying,
      speed: this.speed,
    });
    return session;
  }
}
