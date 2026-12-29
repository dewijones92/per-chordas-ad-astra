import type { ProblemEvent, ProblemMark, ProblemSample, StoppedBy } from '@pcaa/shared';
import { bodyOf, reportOf } from './build-report.ts';
import { DeviceFacts } from './device-facts.ts';
import { LogLines, type AppLog } from './log-lines.ts';
import { rounded } from './numbers.ts';
import { PageWatch } from './page-watch.ts';
import { LAST_MOMENT_BYTES } from './last-moment.ts';
import type { ReportQueue } from './report-queue.ts';
import { Sampler } from './sampler.ts';

export const MAX_RECORDING_MS = 10 * 60_000;
export const LIMIT_MINUTES = MAX_RECORDING_MS / 60_000;
const MAX_RECORDED_LINES = 4_000;
const MAX_RECORDED_CHARS = 2_000_000;

export type RecorderState =
  | { kind: 'idle' }
  | { kind: 'recording'; startedAt: number; marks: number }
  | { kind: 'sending'; stoppedBy: StoppedBy }
  | { kind: 'sent'; stoppedBy: StoppedBy; id: string }
  | { kind: 'waiting'; stoppedBy: StoppedBy; key: string };

interface Run {
  key: string;
  startedAt: number;
  startedOn: string;
  marks: ProblemMark[];
  samples: ProblemSample[];
  lines: LogLines;
  facts: DeviceFacts;
  sampler: Sampler;
  page: PageWatch;
  finish: () => void;
}

function newKey(at: number): string {
  const when = new Date(at).toISOString().replaceAll(/[^0-9TZ]/g, '');
  const random = crypto.getRandomValues(new Uint32Array(2));
  return `piano-${when}-${[...random].map((n) => n.toString(16).padStart(8, '0')).join('')}`;
}

export class ProblemRecorder {
  private state: RecorderState = { kind: 'idle' };
  private run: Run | null = null;
  private readonly watchers = new Set<() => void>();

  constructor(
    private readonly log: AppLog,
    private readonly queue: ReportQueue,
    private readonly installId: () => string,
  ) {
    queue.watch(() => {
      this.followQueue();
    });
  }

  readonly now = (): RecorderState => this.state;

  readonly watch = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  };

  readonly start = (): void => {
    if (this.run || this.state.kind === 'sending') return;
    const startedAt = Date.now();
    const lines = new LogLines(MAX_RECORDED_LINES, MAX_RECORDED_CHARS);
    for (const event of this.log.before()) lines.add(event);
    const samples: ProblemSample[] = [];
    const page = new PageWatch((tag, message) => {
      this.log.say(tag, message);
    });
    const sampler = new Sampler((sample) => {
      samples.push(sample);
    }, page);
    const stopHearing = this.log.hear((event: ProblemEvent) => {
      lines.add(event);
    });
    const limit = setTimeout(() => {
      void this.stop('time-limit');
    }, MAX_RECORDING_MS);
    const off = new AbortController();
    this.run = {
      key: newKey(startedAt),
      startedAt,
      startedOn: window.location.pathname,
      marks: [],
      samples,
      lines,
      facts: new DeviceFacts(),
      sampler,
      page,
      finish: () => {
        clearTimeout(limit);
        off.abort();
        sampler.stop();
        page.stop();
        stopHearing();
      },
    };
    this.log.say('recording', 'recording started');
    sampler.start();
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'hidden') void this.keepDraft();
      },
      { signal: off.signal },
    );
    window.addEventListener(
      'pagehide',
      () => {
        void this.stop('page-closed');
      },
      { signal: off.signal },
    );
    this.show({ kind: 'recording', startedAt, marks: 0 });
  };

  readonly mark = (): void => {
    const { run, state } = this;
    if (!run || state.kind !== 'recording') return;
    const now = Date.now();
    run.marks.push({ at: new Date(now).toISOString(), atMs: rounded(now - run.startedAt) });
    this.log.say('mark', `it crackled now, number ${String(run.marks.length)}`);
    this.show({ ...state, marks: run.marks.length });
  };

  async stop(stoppedBy: StoppedBy): Promise<void> {
    const { run } = this;
    if (!run) return;
    this.run = null;
    this.log.say('recording', `recording stopped: ${stoppedBy}`);
    run.finish();
    this.show({ kind: 'sending', stoppedBy });
    const held =
      stoppedBy === 'page-closed' &&
      this.queue.keepAtTheLastMoment(run.key, this.bodyOf(run, stoppedBy, LAST_MOMENT_BYTES));
    if (!held) await this.queue.keep(run.key, this.bodyOf(run, stoppedBy));
    await this.queue.sendAll();
    const id = this.queue.receiptFor(run.key);
    this.show(
      id === null ? { kind: 'waiting', stoppedBy, key: run.key } : { kind: 'sent', stoppedBy, id },
    );
  }

  readonly close = (): void => {
    if (!this.run) this.show({ kind: 'idle' });
  };

  private followQueue(): void {
    if (this.state.kind !== 'waiting') return;
    const { key, stoppedBy } = this.state;
    const id = this.queue.receiptFor(key);
    if (id !== null) this.show({ kind: 'sent', stoppedBy, id });
    else if (!this.queue.now().keys.includes(key)) this.close();
  }

  private async keepDraft(): Promise<void> {
    if (this.run) await this.queue.keepDraft(this.run.key, this.bodyOf(this.run, 'page-closed'));
  }

  private bodyOf(run: Run, stoppedBy: StoppedBy, maxBytes?: number): string {
    const { startedAt, startedOn, marks, samples, lines, facts } = run;
    return bodyOf(
      reportOf({
        installId: this.installId(),
        startedAt,
        stoppedAt: Date.now(),
        stoppedBy,
        startedOn,
        marks,
        samples,
        events: lines.all(),
        droppedEvents: lines.dropped,
        facts: facts.now(),
      }),
      maxBytes,
    );
  }

  private show(state: RecorderState): void {
    this.state = state;
    for (const watcher of this.watchers) watcher();
  }
}
