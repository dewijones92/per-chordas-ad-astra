import { appendFile, mkdir, open, readdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  ChangedElsewhereError,
  changedPages,
  CoreRepo,
  describeHardBits,
  describeMetronomeChange,
  describeTransposition,
  InvalidDataError,
  isLibraryPath,
  isLibraryTextPath,
  kindOf,
  musicHeadProblem,
  NotFoundError,
  RejectedError,
  scoreHeadProblem,
  type ChangeRecorder,
  type FileName,
  type FileStore,
  type Slug,
  type StoredEntry,
  type UploadRules,
  type UploadSource,
} from '@pcaa/shared';
import type { Logger } from '../log.ts';
import { atomicWrite, resolveInside, writeUpload } from './files.ts';
import { RepoGate } from './repo-gate.ts';

export interface DataRepoOptions {
  dir: string;
  changes: ChangeRecorder;
  log: Logger;
  now?: () => Date;
  gate?: RepoGate;
}

class NodeFileStore implements FileStore {
  private readonly dir: string;
  private readonly tmp: string;
  private readonly log: Logger;

  constructor(dir: string, tmp: string, log: Logger) {
    this.dir = dir;
    this.tmp = tmp;
    this.log = log;
  }

  path(parts: readonly string[]): string {
    return resolveInside(this.dir, ...parts);
  }

  async readText(parts: readonly string[]): Promise<string | null> {
    try {
      return await readFile(this.path(parts), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async writeText(parts: readonly string[], text: string): Promise<void> {
    await atomicWrite(this.path(parts), text, this.tmp);
  }

  async appendLine(parts: readonly string[], line: string): Promise<void> {
    const file = this.path(parts);
    await mkdir(dirname(file), { recursive: true });
    const lead = (await this.endsWithoutNewline(file)) ? '\n' : '';
    if (lead) this.log.warn({ file }, 'dewidebug repo log did not end with a newline; repairing');
    await appendFile(file, `${lead}${line}\n`);
  }

  async readBytes(parts: readonly string[]): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.path(parts)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async writeUpload(
    parts: readonly string[],
    source: UploadSource,
    rules: UploadRules,
  ): Promise<number> {
    const upload = source instanceof Uint8Array ? new Blob([source]) : source;
    return writeUpload(this.path(parts), upload, rules, this.tmp);
  }

  async remove(parts: readonly string[]): Promise<void> {
    await rm(this.path(parts), { force: true });
  }

  async removeTree(parts: readonly string[]): Promise<void> {
    await rm(this.path(parts), { recursive: true, force: true });
  }

  async list(parts: readonly string[]): Promise<string[]> {
    try {
      return await readdir(this.path(parts));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  private async endsWithoutNewline(file: string): Promise<boolean> {
    let size: number;
    try {
      size = (await stat(file)).size;
    } catch {
      return false;
    }
    if (size === 0) return false;
    const handle = await open(file, 'r');
    try {
      const last = Buffer.alloc(1);
      await handle.read(last, 0, 1, size - 1);
      return last[0] !== 0x0a;
    } finally {
      await handle.close();
    }
  }
}

export class DataRepo extends CoreRepo {
  private readonly dir: string;
  private readonly writeGate: RepoGate;

  constructor(opts: DataRepoOptions) {
    const log = opts.log.child({ component: 'repo' });
    const tmp = resolveInside(opts.dir, '.state', 'tmp');
    const gate = opts.gate ?? new RepoGate();
    super({
      store: new NodeFileStore(opts.dir, tmp, log),
      changes: opts.changes,
      log,
      gate,
      ...(opts.now ? { now: opts.now } : {}),
    });
    this.dir = opts.dir;
    this.writeGate = gate;
  }

  libraryEntries(): Promise<StoredEntry[]> {
    return this.writeGate.write(async () => {
      const entries: StoredEntry[] = [];
      const walk = async (folder: string[]): Promise<void> => {
        for (const item of await readdir(this.path(...folder), { withFileTypes: true })) {
          const parts = [...folder, item.name];
          const path = parts.join('/');
          if (!isLibraryPath(path)) continue;
          if (item.isDirectory()) await walk(parts);
          else if (item.isFile()) {
            const file = this.path(...parts);
            entries.push(
              isLibraryTextPath(path)
                ? { path, kind: 'text', text: await readFile(file, 'utf8') }
                : { path, kind: 'bytes', bytes: new Uint8Array(await readFile(file)) },
            );
          }
        }
      };
      await walk([]);
      return entries;
    });
  }

  path(...parts: string[]): string {
    return resolveInside(this.dir, ...parts);
  }

  async filePath(id: Slug, file: FileName): Promise<string> {
    const parts = await this.readableParts(id, file);
    return this.path(...parts);
  }
}

export {
  ChangedElsewhereError,
  changedPages,
  describeHardBits,
  describeMetronomeChange,
  describeTransposition,
  InvalidDataError,
  kindOf,
  musicHeadProblem,
  NotFoundError,
  RejectedError,
  scoreHeadProblem,
  type ChangeRecorder,
};
