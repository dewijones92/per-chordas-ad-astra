import { readdir, rename } from 'node:fs/promises';
import { basename } from 'node:path';
import {
  emptyResume,
  forgetPieceInResume,
  mergeResume,
  pruneResumeForPiece,
  ResumeState,
} from '@pcaa/shared';
import type { Logger } from '../log.ts';
import { SOLE_USER, type Person } from '../person.ts';
import { readJson, resolveInside, writeJson } from './files.ts';

export const STATE_DIR = '.state';
const RESUME_FILE = /^resume(-[^/]+)?\.json$/;

export class ResumeStore {
  private readonly dataDir: string;
  private readonly tmp: string;
  private readonly log: Logger;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string, log: Logger) {
    this.dataDir = dataDir;
    this.tmp = resolveInside(dataDir, STATE_DIR, 'tmp');
    this.log = log.child({ component: 'resume' });
  }

  private pathFor(person: Person): string {
    const name = person.owner || person.key === null ? 'resume.json' : `resume-${person.key}.json`;
    return resolveInside(this.dataDir, STATE_DIR, name);
  }

  private async read(path: string): Promise<ResumeState> {
    try {
      return await readJson(path, ResumeState, emptyResume);
    } catch (error) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const aside = `${path}.bad-${stamp}`;
      try {
        await rename(path, aside);
      } catch (moveError) {
        if ((moveError as NodeJS.ErrnoException).code === 'ENOENT') return emptyResume();
        this.log.error(
          { err: error, moveErr: moveError, file: basename(path) },
          'dewidebug resume state unreadable and could not be moved aside; leaving it untouched',
        );
        throw moveError;
      }
      this.log.error(
        { err: error, file: basename(path), movedTo: basename(aside) },
        'dewidebug resume state unreadable; moved aside whole and starting fresh',
      );
      return emptyResume();
    }
  }

  get(person: Person = SOLE_USER): Promise<ResumeState> {
    return this.read(this.pathFor(person));
  }

  forgetPiece(pieceId: string): Promise<number> {
    const run = this.chain.then(async () => {
      const stateDir = resolveInside(this.dataDir, STATE_DIR);
      const listed = await readdir(stateDir).catch((error: unknown): string[] => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      });
      const names = listed.filter((name) => RESUME_FILE.test(name));
      const at = Date.now();
      let changed = 0;
      for (const name of names) {
        const path = resolveInside(this.dataDir, STATE_DIR, name);
        const before = await this.read(path);
        const held =
          JSON.stringify(pruneResumeForPiece(before, pieceId)) !== JSON.stringify(before);
        await writeJson(path, forgetPieceInResume(before, pieceId, at), this.tmp);
        if (held) changed += 1;
        this.log.debug(
          { pieceId, file: name, held, at },
          'dewidebug resume state marked a piece as forgotten; older places for it are dropped from now on',
        );
      }
      this.log.info(
        { pieceId, files: names.length, changed },
        'dewidebug resume state forgot a piece for every person',
      );
      return changed;
    });
    this.chain = run.catch(() => undefined);
    return run;
  }

  merge(input: unknown, person: Person = SOLE_USER): Promise<ResumeState> {
    const incoming = ResumeState.parse(input);
    const run = this.chain.then(async () => {
      const merged = mergeResume(await this.get(person), incoming);
      await writeJson(this.pathFor(person), merged, this.tmp);
      this.log.debug(
        {
          person: person.key,
          owner: person.owner,
          lastPath: merged.lastPath?.path,
          scores: Object.keys(merged.scores).length,
        },
        'dewidebug resume state merged',
      );
      return merged;
    });
    this.chain = run.catch(() => undefined);
    return run;
  }
}
