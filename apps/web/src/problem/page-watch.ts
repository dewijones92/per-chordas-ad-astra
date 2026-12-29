import { NOT_SUPPORTED, type Slow } from '@pcaa/shared';
import { lineOf } from './log-lines.ts';
import { rounded, type NotSupported } from './numbers.ts';

type Say = (tag: string, message: string) => void;

export interface SlowSpells {
  takeTasks(): Slow | NotSupported;
  takeFrames(): Slow | NotSupported;
}

interface Tally {
  take: () => Slow | NotSupported;
  stop: () => void;
}

const FRAME_WORTH_A_LINE_MS = 100;

function longestScript(entry: PerformanceEntry): string {
  const scripts: unknown = Reflect.get(entry, 'scripts');
  if (!Array.isArray(scripts)) return '';
  const longest = (scripts as PerformanceEntry[]).reduce<PerformanceEntry | null>(
    (most, script) => (most === null || script.duration > most.duration ? script : most),
    null,
  );
  if (!longest) return '';
  const source: unknown = Reflect.get(longest, 'sourceURL');
  const called: unknown = Reflect.get(longest, 'invoker');
  return `, most of it ${String(rounded(longest.duration))} ms in ${String(called)} ${String(source)}`;
}

function tallyOf(type: string, onLongest: (entry: PerformanceEntry) => void): Tally {
  const known =
    typeof PerformanceObserver === 'undefined'
      ? []
      : (PerformanceObserver.supportedEntryTypes as readonly string[] | undefined);
  if (!known?.includes(type)) return { take: () => NOT_SUPPORTED, stop: () => undefined };
  let slow: Slow = { count: 0, longestMs: 0 };
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const { count, longestMs } = slow;
      const ms = rounded(entry.duration);
      slow = { count: count + 1, longestMs: Math.max(longestMs, ms) };
      if (ms > longestMs) onLongest(entry);
    }
  });
  observer.observe({ type });
  return {
    take: () => {
      const taken = slow;
      slow = { count: 0, longestMs: 0 };
      return taken;
    },
    stop: () => {
      observer.disconnect();
    },
  };
}

export class PageWatch implements SlowSpells {
  private readonly tasks: Tally;
  private readonly frames: Tally;
  private readonly off = new AbortController();

  constructor(say: Say) {
    this.tasks = tallyOf('longtask', () => undefined);
    this.frames = tallyOf('long-animation-frame', (entry) => {
      if (entry.duration >= FRAME_WORTH_A_LINE_MS)
        say('page', `a frame took ${String(rounded(entry.duration))} ms${longestScript(entry)}`);
    });
    const { signal } = this.off;
    document.addEventListener(
      'visibilitychange',
      () => {
        say('page', `the page is now ${document.visibilityState}`);
      },
      { signal },
    );
    window.addEventListener(
      'error',
      ({ message, filename, lineno, error }) => {
        const thrown: unknown = error;
        say('crash', lineOf([message, `${filename}:${String(lineno)}`, thrown]));
      },
      { signal },
    );
    window.addEventListener(
      'unhandledrejection',
      ({ reason }) => {
        const why: unknown = reason;
        say('crash', lineOf(['a promise failed and nobody caught it', why]));
      },
      { signal },
    );
  }

  takeTasks(): Slow | NotSupported {
    return this.tasks.take();
  }

  takeFrames(): Slow | NotSupported {
    return this.frames.take();
  }

  stop(): void {
    this.tasks.stop();
    this.frames.stop();
    this.off.abort();
  }
}
