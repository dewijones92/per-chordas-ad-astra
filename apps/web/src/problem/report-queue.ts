import type { FileStore, ProblemReceipt } from '@pcaa/shared';
import { ApiError } from '../api/errors.ts';
import { heldBody, heldKeys, holdForNextStart, letGoOfHeld } from './last-moment.ts';

export const MAX_KEPT = 5;

type Send = (key: string, body: string) => Promise<ProblemReceipt>;
type Store = Pick<FileStore, 'readText' | 'writeText' | 'remove' | 'list'>;

export interface Waiting {
  keys: readonly string[];
  notStored: readonly string[];
  why: string | null;
  sending: boolean;
}

const NOBODY: Waiting = { keys: [], notStored: [], why: null, sending: false };

const DRAFT = /-draft-\d+$/;
const isDraft = (key: string): boolean => DRAFT.test(key);
const draftKey = (recording: string, n: number): string =>
  `${recording}-draft-${String(n).padStart(4, '0')}`;
const recordingOf = (key: string): string => key.replace(DRAFT, '');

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
  private running: string | null = null;
  private drafts = 0;
  private drafting: Promise<void> = Promise.resolve();
  private last: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: Store | null,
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

  keepDraft(recording: string, body: string): Promise<void> {
    this.running = recording;
    this.drafts += 1;
    const draft = draftKey(recording, this.drafts);
    this.drafting = this.drafting.then(async () => {
      if (await this.write(draft, body)) await this.dropDrafts(recording, (old) => old < draft);
    });
    return this.drafting;
  }

  async keep(key: string, body: string): Promise<void> {
    const isHeld = holdForNextStart(key, body);
    const isStored = await this.write(key, body);
    if (isStored) letGoOfHeld(key);
    else if (!isHeld) this.loose.set(key, body);
    await this.drafting;
    this.running = null;
    if (isStored || isHeld) await this.dropDrafts(key);
    await this.makeRoom();
    await this.show({});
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

  private async pass(): Promise<void> {
    await this.moveToStore();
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
    await this.makeRoom();
    await this.show({ why, sending: false });
  }

  private async moveToStore(): Promise<void> {
    for (const key of [...heldKeys(), ...this.loose.keys()]) {
      const body = this.nearby(key);
      if (body === null || !(await this.write(key, body))) continue;
      letGoOfHeld(key);
      this.loose.delete(key);
      await this.dropDrafts(key);
    }
  }

  private async sendOne(key: string): Promise<Error | null> {
    try {
      const body = await this.read(key);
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

  private async makeRoom(): Promise<void> {
    const kept = await this.kept();
    for (const old of kept.slice(0, Math.max(0, kept.length - MAX_KEPT))) {
      console.warn('dewidebug problem recording thrown away to make room', { key: old });
      await this.forget(old);
    }
  }

  private async read(key: string): Promise<string | null> {
    return this.nearby(key) ?? (await this.store?.readText([key])) ?? null;
  }

  private nearby(key: string): string | null {
    return this.loose.get(key) ?? heldBody(key);
  }

  private async write(key: string, body: string): Promise<boolean> {
    if (!this.store) return false;
    try {
      await this.store.writeText([key], body);
      return true;
    } catch (error) {
      console.warn('dewidebug problem recording could not be stored', {
        key,
        error: String(error),
      });
      return false;
    }
  }

  private async forget(key: string): Promise<void> {
    letGoOfHeld(key);
    this.loose.delete(key);
    await this.remove(key);
    await this.dropDrafts(recordingOf(key), (draft) => !isDraft(key) || draft <= key);
  }

  private async dropDrafts(
    recording: string,
    isOld: (draft: string) => boolean = () => true,
  ): Promise<void> {
    for (const key of await this.stored())
      if (isDraft(key) && recordingOf(key) === recording && isOld(key)) await this.remove(key);
  }

  private async remove(key: string): Promise<void> {
    try {
      await this.store?.remove([key]);
    } catch (error) {
      console.warn('dewidebug problem recording could not be taken off this device', {
        key,
        error: String(error),
      });
    }
  }

  private async stored(): Promise<string[]> {
    try {
      return (await this.store?.list([])) ?? [];
    } catch {
      return [];
    }
  }

  private async kept(): Promise<string[]> {
    const best = new Map<string, string>();
    for (const key of [...(await this.stored()), ...heldKeys(), ...this.loose.keys()].sort()) {
      const recording = recordingOf(key);
      if (isDraft(key) && (recording === this.running || best.get(recording) === recording))
        continue;
      best.set(recording, key);
    }
    return [...best.values()];
  }

  private async show(change: Partial<Pick<Waiting, 'why' | 'sending'>>): Promise<void> {
    const keys = await this.kept();
    this.state = { ...this.state, ...change, keys, notStored: [...this.loose.keys()] };
    for (const watcher of this.watchers) watcher();
  }
}
