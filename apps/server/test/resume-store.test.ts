import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { emptyResume } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../src/log.ts';
import { personOf } from '../src/person.ts';
import { ResumeStore } from '../src/store/resume-store.ts';
import { silentLog, tempDir } from './helpers.ts';

const TRUNCATED = '{"lastPath": {"path": "/piece/old", "at": ';
const WRONG_SHAPE = '{"lastPath":{"path":5,"at":1}}';

function spyLog() {
  const spy = {
    child: vi.fn(() => spy),
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  };
  return spy;
}

describe('ResumeStore with a file it cannot read', () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  let state: string;

  beforeEach(async () => {
    ({ path: dir, cleanup } = await tempDir());
    state = join(dir, '.state');
    await mkdir(state, { recursive: true });
  });
  afterEach(async () => cleanup());

  const aside = async (stem: string) =>
    (await readdir(state)).filter((name) => name.startsWith(`${stem}.bad-`));

  it.each([
    ['half-written JSON', TRUNCATED],
    ['JSON of the wrong shape', WRONG_SHAPE],
  ])('moves %s aside, whole, before it saves anything over it', async (_label, bad) => {
    await writeFile(join(state, 'resume.json'), bad);
    const store = new ResumeStore(dir, silentLog);

    const merged = await store.merge({ lastPath: { path: '/piece/new', at: 5 } });

    expect(merged.lastPath?.path).toBe('/piece/new');
    const kept = await aside('resume.json');
    expect(kept).toHaveLength(1);
    expect(await readFile(join(state, kept[0] ?? ''), 'utf8')).toBe(bad);
    const now = JSON.parse(await readFile(join(state, 'resume.json'), 'utf8')) as {
      lastPath: { path: string };
    };
    expect(now.lastPath.path).toBe('/piece/new');
  });

  it("moves one person's bad file aside under its own name and leaves the others' alone", async () => {
    await writeFile(join(state, 'resume.json'), '{"lastPath":{"path":"/piece/his","at":9}}');
    await writeFile(join(state, 'resume-wife.json'), TRUNCATED);
    const store = new ResumeStore(dir, silentLog);

    const hers = await store.merge({}, personOf('wife@example.com', 'dewi'));

    expect(hers).toEqual(emptyResume());
    expect(await aside('resume-wife.json')).toHaveLength(1);
    expect(await aside('resume.json')).toHaveLength(0);
    expect((await store.get()).lastPath?.path).toBe('/piece/his');
  });

  it('reads a bad file as empty, moves it aside and logs an error, not a warning', async () => {
    await writeFile(join(state, 'resume.json'), TRUNCATED);
    const log = spyLog();
    const store = new ResumeStore(dir, log as unknown as Logger);

    expect(await store.get()).toEqual(emptyResume());

    expect(await aside('resume.json')).toHaveLength(1);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(String(log.error.mock.calls[0]?.[1])).toContain('dewidebug');
    expect(await store.get()).toEqual(emptyResume());
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it('treats a missing file as empty and moves nothing aside', async () => {
    const log = spyLog();
    const store = new ResumeStore(dir, log as unknown as Logger);

    expect(await store.get()).toEqual(emptyResume());
    await store.merge({ lastPath: { path: '/piece/first', at: 1 } });

    expect(await aside('resume.json')).toHaveLength(0);
    expect(log.error).not.toHaveBeenCalled();
  });

  it("still prunes everyone else's place when one person's file is bad", async () => {
    const opened = { gone: { at: 5 }, kept: { at: 6 } };
    await writeFile(
      join(state, 'resume.json'),
      JSON.stringify({ ...emptyResume(), opened, lastPath: { path: '/piece/gone', at: 7 } }),
    );
    await writeFile(join(state, 'resume-wife.json'), TRUNCATED);
    const store = new ResumeStore(dir, silentLog);

    const changed = await store.forgetPiece('gone');

    expect(changed).toBe(1);
    const his = await store.get();
    expect(Object.keys(his.opened)).toEqual(['kept']);
    expect(his.lastPath).toBeNull();
    const kept = await aside('resume-wife.json');
    expect(kept).toHaveLength(1);
    expect(await readFile(join(state, kept[0] ?? ''), 'utf8')).toBe(TRUNCATED);
  });
});
