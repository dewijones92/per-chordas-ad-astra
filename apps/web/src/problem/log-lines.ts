import { MAX_LINE_CHARS, type ProblemEvent } from '@pcaa/shared';

const LEVELS = ['info', 'warn', 'error'] as const;
const MAX_DEPTH = 3;
const MAX_ENTRIES = 24;
const MAX_RAW_CHARS = 4 * MAX_LINE_CHARS;

function shown(value: unknown, depth: number): string {
  if (typeof value === 'string') return depth === 0 ? value : JSON.stringify(value);
  if (typeof value === 'function') return '[function]';
  if (typeof value !== 'object' || value === null) return String(value);
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  if (depth >= MAX_DEPTH) return Array.isArray(value) ? '[…]' : '{…}';
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ENTRIES).map((item) => shown(item, depth + 1));
    return `[${items.join(', ')}${value.length > MAX_ENTRIES ? ', …' : ''}]`;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return Object.prototype.toString.call(value);
  const entries = Object.entries(value);
  const pairs = entries
    .slice(0, MAX_ENTRIES)
    .map(([name, held]) => `${name}: ${shown(held, depth + 1)}`);
  return `{${pairs.join(', ')}${entries.length > MAX_ENTRIES ? ', …' : ''}}`;
}

export function lineOf(args: readonly unknown[]): string {
  return args
    .map((arg) => shown(arg, 0))
    .join(' ')
    .slice(0, MAX_RAW_CHARS);
}

export class LogLines {
  private readonly held: ProblemEvent[] = [];
  private chars = 0;
  private lost = 0;

  constructor(
    private readonly maxLines: number,
    private readonly maxChars: number,
  ) {}

  get dropped(): number {
    return this.lost;
  }

  add(event: ProblemEvent): void {
    this.held.push(event);
    this.chars += event.message.length;
    while (this.held.length > this.maxLines || this.chars > this.maxChars) {
      const oldest = this.held.shift();
      if (!oldest) return;
      this.chars -= oldest.message.length;
      this.lost += 1;
    }
  }

  all(): readonly ProblemEvent[] {
    return this.held.slice();
  }
}

export class AppLog {
  private readonly recent: LogLines;
  private readonly hearers = new Set<(event: ProblemEvent) => void>();

  constructor(maxLines = 400, maxChars = 120_000) {
    this.recent = new LogLines(maxLines, maxChars);
  }

  say(tag: string, message: string): void {
    const event = { at: new Date().toISOString(), tag, message };
    this.recent.add(event);
    for (const hearer of this.hearers) hearer(event);
  }

  before(): readonly ProblemEvent[] {
    return this.recent.all();
  }

  hear(hearer: (event: ProblemEvent) => void): () => void {
    this.hearers.add(hearer);
    return () => {
      this.hearers.delete(hearer);
    };
  }

  followConsole(target: Pick<Console, (typeof LEVELS)[number]> = console): () => void {
    const undo = LEVELS.map((level) => {
      const original = target[level];
      const heard = (...args: unknown[]) => {
        original.apply(target, args);
        this.keep(level, args);
      };
      target[level] = heard;
      return () => {
        if (target[level] === heard) target[level] = original;
      };
    });
    return () => {
      for (const restore of undo) restore();
    };
  }

  private keep(level: string, args: readonly unknown[]): void {
    try {
      this.say(level, lineOf(args));
    } catch {
      this.say(level, 'a line that could not be read');
    }
  }
}

export const appLog = new AppLog();
