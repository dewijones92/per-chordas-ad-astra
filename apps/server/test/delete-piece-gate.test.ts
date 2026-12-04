import { CoreRepo, type FileStore, type UploadSource } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { RepoGate } from '../src/store/repo-gate.ts';

class MemoryStore implements FileStore {
  private readonly files = new Map<string, string>();
  private release: (() => void) | null = null;
  private held: Promise<void> | null = null;
  private entered: (() => void) | null = null;

  holdNextTreeRemoval(): Promise<void> {
    this.held = new Promise((resolve) => {
      this.release = resolve;
    });
    return new Promise((resolve) => {
      this.entered = resolve;
    });
  }

  resumeTreeRemoval(): void {
    this.release?.();
  }

  readText(parts: readonly string[]): Promise<string | null> {
    return Promise.resolve(this.files.get(parts.join('/')) ?? null);
  }

  writeText(parts: readonly string[], text: string): Promise<void> {
    this.files.set(parts.join('/'), text);
    return Promise.resolve();
  }

  async appendLine(parts: readonly string[], line: string): Promise<void> {
    const existing = (await this.readText(parts)) ?? '';
    await this.writeText(parts, `${existing}${line}\n`);
  }

  async readBytes(parts: readonly string[]): Promise<Uint8Array | null> {
    const text = await this.readText(parts);
    return text === null ? null : new TextEncoder().encode(text);
  }

  writeUpload(_parts: readonly string[], _source: UploadSource): Promise<number> {
    return Promise.reject(new Error('uploads are not part of this test'));
  }

  remove(parts: readonly string[]): Promise<void> {
    this.files.delete(parts.join('/'));
    return Promise.resolve();
  }

  async removeTree(parts: readonly string[]): Promise<void> {
    const gate = this.held;
    if (gate) {
      this.held = null;
      this.entered?.();
      await gate;
    }
    const prefix = `${parts.join('/')}/`;
    for (const key of [...this.files.keys()]) if (key.startsWith(prefix)) this.files.delete(key);
  }

  list(parts: readonly string[]): Promise<string[]> {
    const prefix = parts.length === 0 ? '' : `${parts.join('/')}/`;
    const names = new Set<string>();
    for (const key of this.files.keys()) {
      if (key.startsWith(prefix)) names.add(key.slice(prefix.length).split('/')[0] ?? '');
    }
    return Promise.resolve([...names]);
  }
}

const outcomeWithin = async (ms: number, work: Promise<unknown>): Promise<'settled' | 'hung'> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hung = new Promise<'hung'>((resolve) => {
    timer = setTimeout(() => {
      resolve('hung');
    }, ms);
  });
  const outcome = await Promise.race([work.then(() => 'settled' as const), hung]);
  clearTimeout(timer);
  return outcome;
};

describe('deleting a piece while a commit waits for the repo gate', () => {
  it('never holds the gate twice, so the commit and the delete both finish', async () => {
    const store = new MemoryStore();
    const gate = new RepoGate();
    const repo = new CoreRepo({ store, gate });
    const piece = await repo.createPiece({ title: 'Etude' });
    await repo.putSetlists({ setlists: [{ id: 's', name: 'Recital', pieceIds: [piece.id] }] });

    const removing = store.holdNextTreeRemoval();
    const deleting = repo.deletePiece(piece.id);
    await removing;
    const committing = gate.exclusive(() => Promise.resolve('committed'));
    store.resumeTreeRemoval();

    expect(await outcomeWithin(1000, Promise.all([deleting, committing]))).toBe('settled');
    expect((await repo.listPieces()).map((p) => p.id)).toEqual([]);
    expect((await repo.getSetlists()).setlists[0]?.pieceIds).toEqual([]);
  });
});
