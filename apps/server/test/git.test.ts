import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGit, GitError } from '../src/store/git.ts';
import { tempDir } from './helpers.ts';

describe('createGit timeouts', () => {
  let cleanup: () => Promise<void>;
  let dir: string;
  let originalPath: string | undefined;

  beforeEach(async () => {
    ({ path: dir, cleanup } = await tempDir('pcaa-git-'));
    const bin = join(dir, 'git');
    await writeFile(bin, '#!/bin/sh\nexec sleep 0.6\n');
    await chmod(bin, 0o755);
    originalPath = process.env['PATH'];
    process.env['PATH'] = `${dir}:${originalPath ?? ''}`;
  });

  afterEach(async () => {
    if (originalPath === undefined) delete process.env['PATH'];
    else process.env['PATH'] = originalPath;
    await cleanup();
  });

  it('cuts an ordinary command off at the exec timeout', async () => {
    const git = createGit({
      cwd: dir,
      authorName: 'tester',
      authorEmail: 'tester@example.com',
      timeoutMs: 200,
    });
    await expect(git(['fetch', '-q', 'origin'])).rejects.toBeInstanceOf(GitError);
  });

  it('lets a push run past the exec timeout, so a slow upload of a big track is not cut off', async () => {
    const git = createGit({
      cwd: dir,
      authorName: 'tester',
      authorEmail: 'tester@example.com',
      timeoutMs: 200,
    });
    await expect(git(['push', '-q', 'origin', 'HEAD:main'])).resolves.toEqual({
      stdout: '',
      stderr: '',
    });
  });

  it('gives a push its own timeout when one is set', async () => {
    const git = createGit({
      cwd: dir,
      authorName: 'tester',
      authorEmail: 'tester@example.com',
      pushTimeoutMs: 200,
    });
    await expect(git(['push', '-q', 'origin', 'HEAD:main'])).rejects.toBeInstanceOf(GitError);
  });
});
