import type { FileStore, ProblemReceipt } from '@pcaa/shared';
import { ApiError } from '../api/errors.ts';
import { heldFromLastTime, holdForNextStart, letGoOfHeld } from './last-moment.ts';

export const MAX_KEPT = 5;

type Send = (key: string, body: string) => Promise<ProblemReceipt>;
type Store = Pick<FileStore, 'readText' | 'writeText' | 'remove' | 'list'>;

export interface Waiting {
  keys: readonly string[];
  why: string | null;
  sending: boolean;
}

const draftOf = (key: string): string => `${key}-draft`;

const NOBODY: Waiting = { keys: [], why: null, sending: false };
const TRY_LATER = new Set([401, 404, 408, 425, 429]);

const wasRefused = (error: Error): boolean =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  !TRY_LATER.has(error.status);

export class ReportQueue {
  private state = NOBODY;
  private readonly watchers = new Set<() => void>();
  private readonly loose = new Map<string, string>();
  private readonly receipts = new Map<string, string>();
  private draft: string | null = null;
  private drafting: Promise<unknown> = Promise.resolve();
  private last: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: Store,
    private readonly send: Send,
  ) {}

  readonly now = (): Waiting => this.state;

  readonly watch = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  };

  receiptFor(key: string): string | null {
    return this.receipts.get(key) ?? null;
  }

  async keepDraft(key: string, body: string): Promise<void> {
    this.draft = draftOf(key);
    this.drafting = this.write(this.draft, body);
    await this.drafting;
  }

  async keep(key: string, body: string): Promise<void> {
    await this.write(key, body);
    await this.dropDraft(key);
    this.draft = null;
    const kept = await this.kept();
    for (const old of kept.slice(0, Math.max(0, kept.length - MAX_KEPT))) {
      console.warn('dewidebug problem recording thrown away to make room', { key: old });
      await this.forget(old);
    }
    await this.show({});
  }

  keepAtTheLastMoment(key: string, body: string): boolean {
    if (!holdForNextStart({ key, body })) return false;
    this.draft = null;
    return true;
  }

  sendAll(): Promise<void> {
    this.last = this.last.then(() => this.pass());
    return this.last;
  }

  async throwAway(): Promise<void> {
    for (const key of await this.kept()) await this.forget(key);
    console.info('dewidebug problem recordings thrown away by the person');
    await this.show({ why: null });
  }

  private async takeOverHeld(): Promise<void> {
    const held = heldFromLastTime();
    if (!held) return;
    const isStored = await this.write(held.key, held.body);
    await this.dropDraft(held.key);
    if (isStored) letGoOfHeld(held.key);
  }

  private async dropDraft(key: string): Promise<void> {
    await this.drafting;
    await this.forget(draftOf(key));
  }

  private async pass(): Promise<void> {
    await this.takeOverHeld();
    const keys = await this.kept();
    if (keys.length === 0) {
      await this.show({ why: null });
      return;
    }
    await this.show({ sending: true });
    let why: string | null = null;
    for (const key of keys) {
      const failed = await this.sendOne(key);
      if (failed === null) continue;
      why = failed.message;
      if (!wasRefused(failed)) break;
    }
    await this.show({ why, sending: false });
  }

  private async sendOne(key: string): Promise<Error | null> {
    try {
      const body = this.loose.get(key) ?? (await this.store.readText([key]));
      if (body === null) return null;
      const { id } = await this.send(key, body);
      this.receipts.set(key, id);
      await this.forget(key);
      console.info('dewidebug problem recording sent', { key, id, chars: body.length });
      return null;
    } catch (error) {
      console.warn('dewidebug problem recording not sent; keeping it', {
        key,
        error: String(error),
      });
      return error instanceof Error ? error : new Error(String(error));
    }
  }

  private async write(key: string, body: string): Promise<boolean> {
    try {
      await this.store.writeText([key], body);
      this.loose.delete(key);
      return true;
    } catch (error) {
      this.loose.set(key, body);
      console.warn('dewidebug problem recording kept only while this page is open', {
        key,
        error: String(error),
      });
      return false;
    }
  }

  private async forget(key: string): Promise<void> {
    letGoOfHeld(key);
    this.loose.delete(key);
    await this.store.remove([key]).catch((error: unknown) => {
      console.warn('dewidebug problem recording could not be taken off this device', {
        key,
        error: String(error),
      });
    });
  }

  private async kept(): Promise<string[]> {
    const stored = await this.store.list([]).catch(() => []);
    return [...new Set([...stored, ...this.loose.keys()])]
      .filter((key) => key !== this.draft)
      .sort();
  }

  private async show(change: Partial<Omit<Waiting, 'keys'>>): Promise<void> {
    const keys = await this.kept();
    this.state = { ...this.state, ...change, keys };
    for (const watcher of this.watchers) watcher();
  }
}
