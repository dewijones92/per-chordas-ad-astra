import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SyncStatus } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GitError } from '../src/store/git.ts';
import { RepoGate } from '../src/store/repo-gate.ts';
import { commitMessage, type SyncEngine } from '../src/store/sync-engine.ts';
import { engineFor, gitIn, makeBareRemote, tempDir, waitFor } from './helpers.ts';

describe('commitMessage', () => {
  it('uses a lone description as the subject', () => {
    expect(commitMessage(["Add piece 'Blackbird'"])).toBe("Add piece 'Blackbird'");
  });

  it('folds repeats and lists every change in the body', () => {
    const message = commitMessage(['Annotate A', 'Annotate A', 'Edit B', 'Update setlists']);
    expect(message.split('\n')[0]).toBe('3 changes: Annotate A (×2); Edit B; …');
    expect(message).toContain('- Update setlists');
  });

  it('has a fallback subject when nothing was described', () => {
    expect(commitMessage([])).toBe('Save changes');
  });
});

describe('SyncEngine against a bare remote', () => {
  let root: string;
  let cleanup: () => Promise<void>;
  let remote: string;
  let dir: string;

  beforeEach(async () => {
    ({ path: root, cleanup } = await tempDir());
    remote = makeBareRemote(root);
    dir = join(root, 'clone');
  });
  afterEach(async () => cleanup());

  it('initialises an empty remote with a first commit and pushes it', async () => {
    const engine = engineFor(dir, remote);
    await engine.init();
    await waitFor(() => engine.status().phase === 'clean');
    expect(gitIn(remote, 'log', '--format=%s', 'main').trim().split('\n')).toEqual([
      'Ignore the server-side state folder',
      'Initialise practice library',
    ]);
    expect(gitIn(remote, 'show', 'main:.gitignore')).toBe('.state/\n');
    expect(engine.status().unpushedCommits).toBe(0);
    await engine.close();
  });

  it('batches several changes into one commit after the idle period, then pushes', async () => {
    const engine = engineFor(dir, remote, { idleMs: 80 });
    await engine.init();
    await waitFor(() => engine.status().phase === 'clean');

    await writeFile(join(dir, 'a.txt'), 'a');
    engine.markDirty('Edit A');
    await writeFile(join(dir, 'b.txt'), 'b');
    engine.markDirty('Edit B');
    expect(engine.status().phase).toBe('dirty');
    expect(engine.status().pendingChanges).toBe(2);

    await waitFor(() => engine.status().phase === 'clean' && engine.status().lastPushAt !== null);
    const subjects = gitIn(remote, 'log', '--format=%s', 'main').trim().split('\n');
    expect(subjects[0]).toBe('2 changes: Edit A; Edit B');
    await engine.close();
  });

  it('flush commits immediately without waiting for the idle timer', async () => {
    const engine = engineFor(dir, remote, { idleMs: 60_000 });
    await engine.init();
    await writeFile(join(dir, 'c.txt'), 'c');
    engine.markDirty('Edit C');
    const status = await engine.flush('test');
    expect(status.phase).toBe('clean');
    expect(gitIn(remote, 'log', '-1', '--format=%s', 'main').trim()).toBe('Edit C');
    await engine.close();
  });

  it('keeps commits locally when GitHub is unreachable and retries until it comes back', async () => {
    const engine = engineFor(dir, remote, { idleMs: 60_000, retryDelaysMs: [100] });
    await engine.init();
    await waitFor(() => engine.status().phase === 'clean');

    const parked = `${remote}.parked`;
    await rename(remote, parked);
    await writeFile(join(dir, 'd.txt'), 'd');
    engine.markDirty('Edit D');
    const failed = await engine.flush('test');
    expect(failed.phase).toBe('push-failed');
    expect(failed.unpushedCommits).toBe(1);
    expect(failed.lastError).toMatch(/Push failed/);
    expect(failed.nextRetryAt).not.toBeNull();

    await rename(parked, remote);
    await waitFor(() => engine.status().phase === 'clean', 5_000);
    expect(engine.status().lastError).toBeNull();
    expect(gitIn(remote, 'log', '-1', '--format=%s', 'main').trim()).toBe('Edit D');
    await engine.close();
  });

  it('rebases onto a commit pushed from elsewhere instead of losing either', async () => {
    const engine = engineFor(dir, remote, { idleMs: 60_000 });
    await engine.init();
    await waitFor(() => engine.status().phase === 'clean');

    const other = join(root, 'other');
    gitIn(root, 'clone', '-q', remote, other);
    await writeFile(join(other, 'elsewhere.txt'), 'x');
    gitIn(other, 'add', '-A');
    gitIn(other, 'commit', '-q', '-m', 'Edited on GitHub');
    gitIn(other, 'push', '-q', 'origin', 'main');

    await writeFile(join(dir, 'here.txt'), 'y');
    engine.markDirty('Edited in the app');
    const status = await engine.flush('test');
    expect(status.phase).toBe('clean');
    const subjects = gitIn(remote, 'log', '--format=%s', 'main').trim().split('\n');
    expect(subjects.slice(0, 2)).toEqual(['Edited in the app', 'Edited on GitHub']);
    await engine.close();
  });

  async function conflictedEngine(): Promise<{
    engine: SyncEngine;
    other: string;
    first: SyncStatus;
  }> {
    let armed = false;
    const engine: SyncEngine = engineFor(
      dir,
      remote,
      { idleMs: 60_000, retryDelaysMs: [60_000] },
      undefined,
      (git) => async (args) => {
        if (armed && args[0] === 'fetch') {
          armed = false;
          await writeFile(join(dir, 'shared.txt'), 'local edit\n');
          engine.markDirty('Edit shared locally');
        }
        return git(args);
      },
    );
    await engine.init();
    await waitFor(() => engine.status().phase === 'clean');
    await writeFile(join(dir, 'shared.txt'), 'base\n');
    engine.markDirty('Add shared');
    await engine.flush('test');

    const other = join(root, 'other');
    gitIn(root, 'clone', '-q', remote, other);
    await writeFile(join(other, 'shared.txt'), 'remote edit\n');
    gitIn(other, 'add', '-A');
    gitIn(other, 'commit', '-q', '-m', 'Edited on GitHub');
    gitIn(other, 'push', '-q', 'origin', 'main');

    await writeFile(join(dir, 'here.txt'), 'y');
    engine.markDirty('Edit here');
    armed = true;
    const first = await engine.flush('test');
    return { engine, other, first };
  }

  it('reports a conflict between an uncommitted edit and GitHub, and never commits the markers', async () => {
    const { engine, first } = await conflictedEngine();
    expect(first.lastError).toMatch(/conflict/i);
    expect(first.phase).not.toBe('clean');

    const second = await engine.flush('test again');
    expect(second.phase).toBe('commit-failed');
    expect(second.lastError).toMatch(/conflict/i);
    expect(gitIn(remote, 'show', 'main:shared.txt')).toBe('remote edit\n');
    expect(gitIn(dir, 'log', '-1', '--format=%s').trim()).not.toBe('Edit shared locally');
    await engine.close();
  });

  it('recovers once the conflicting files are resolved, added and the autostash dropped', async () => {
    const { engine, first } = await conflictedEngine();
    expect(first.lastError).toMatch(/git add/);
    expect(first.lastError).toMatch(/git stash drop/);
    expect(first.lastError).not.toMatch(/git stash pop/);

    await writeFile(join(dir, 'shared.txt'), 'merged\n');
    gitIn(dir, 'add', 'shared.txt');
    gitIn(dir, 'stash', 'drop');

    const recovered = await engine.flush('after resolving');
    expect(recovered).toMatchObject({ phase: 'clean', lastError: null, unpushedCommits: 0 });
    expect(gitIn(remote, 'show', 'main:shared.txt')).toBe('merged\n');
    await engine.close();
  });

  it('does not treat a stash made by hand as a conflict', async () => {
    const engine = engineFor(dir, remote, { idleMs: 60_000 });
    await engine.init();
    await waitFor(() => engine.status().phase === 'clean');
    await writeFile(join(dir, 'shared.txt'), 'base\n');
    engine.markDirty('Add shared');
    await engine.flush('test');

    await writeFile(join(dir, 'shared.txt'), 'parked\n');
    gitIn(dir, 'stash');
    expect(gitIn(dir, 'stash', 'list')).not.toBe('');

    await writeFile(join(dir, 'b.txt'), 'b');
    engine.markDirty('Edit B');
    const status = await engine.flush('test');
    expect(status).toMatchObject({ phase: 'clean', lastError: null });
    expect(gitIn(remote, 'log', '-1', '--format=%s', 'main').trim()).toBe('Edit B');
    await engine.close();
  });

  it('keeps the conflict message at startup instead of reporting that the copies diverged', async () => {
    const { engine, other } = await conflictedEngine();
    await engine.close();
    gitIn(other, 'pull', '-q', '--rebase', 'origin', 'main');
    await writeFile(join(other, 'more.txt'), 'more\n');
    gitIn(other, 'add', '-A');
    gitIn(other, 'commit', '-q', '-m', 'More on GitHub');
    gitIn(other, 'push', '-q', 'origin', 'main');

    const restarted = engineFor(dir, remote, { idleMs: 60_000 });
    await restarted.init();
    expect(restarted.status().lastError).toMatch(/conflict/i);
    expect(restarted.status().lastError).not.toMatch(/diverged/i);
    await restarted.close();
  });

  it('commits files left uncommitted by a crash when it restarts', async () => {
    const first = engineFor(dir, remote, { idleMs: 60_000 });
    await first.init();
    await waitFor(() => first.status().phase === 'clean');
    await writeFile(join(dir, 'unsaved.txt'), 'z');

    const second = engineFor(dir, remote);
    await second.init();
    await waitFor(() => second.status().phase === 'clean');
    expect(gitIn(remote, 'log', '-1', '--format=%s', 'main').trim()).toBe(
      'Recover changes saved before a restart',
    );
    await second.close();
  });

  it('skips the commit when the working tree has not actually changed', async () => {
    const engine = engineFor(dir, remote, { idleMs: 60_000 });
    await engine.init();
    await waitFor(() => engine.status().phase === 'clean');
    const before = gitIn(remote, 'rev-parse', 'main');
    engine.markDirty('Nothing really');
    await engine.flush('test');
    expect(gitIn(remote, 'rev-parse', 'main')).toBe(before);
    await engine.close();
  });

  it('works without a remote in local dev mode', async () => {
    const engine = engineFor(dir, '');
    await engine.init();
    await writeFile(join(dir, 'e.txt'), 'e');
    engine.markDirty('Edit E');
    const status = await engine.flush('test');
    expect(status).toMatchObject({ phase: 'clean', unpushedCommits: 0 });
    expect(gitIn(dir, 'log', '-1', '--format=%s').trim()).toBe('Edit E');
    await engine.close();
  });

  it('never commits the server-side state folder, and adds the ignore rule only once', async () => {
    const engine = engineFor(dir, remote, { idleMs: 60_000 });
    await engine.init();
    await mkdir(join(dir, '.state'), { recursive: true });
    await writeFile(join(dir, '.state', 'resume.json'), '{}');
    await writeFile(join(dir, 'real.txt'), 'r');
    engine.markDirty('Edit real');
    await engine.flush('test');
    expect(gitIn(remote, 'ls-tree', '-r', '--name-only', 'main')).not.toContain('.state');
    await engine.close();
    const again = engineFor(dir, remote);
    await again.init();
    expect(
      gitIn(dir, 'log', '--format=%s')
        .split('\n')
        .filter((l) => l.startsWith('Ignore')),
    ).toHaveLength(1);
    await again.close();
  });

  it('reports a failing commit honestly and retries it until it succeeds', async () => {
    const engine = engineFor(dir, remote, { idleMs: 60_000, retryDelaysMs: [150] });
    await engine.init();
    await writeFile(join(dir, 'f.txt'), 'f');
    await writeFile(join(dir, '.git', 'index.lock'), '');
    engine.markDirty('Edit F');
    const failed = await engine.flush('test');
    expect(failed.phase).toBe('commit-failed');
    expect(failed.lastError).toMatch(/Commit failed/);
    expect(failed.pendingChanges).toBe(1);
    await rm(join(dir, '.git', 'index.lock'));
    await waitFor(() => engine.status().phase === 'clean', 5_000);
    expect(gitIn(remote, 'log', '-1', '--format=%s', 'main').trim()).toBe('Edit F');
    await engine.close();
  });

  it('keeps retrying a failed commit when the push in the same flush succeeds', async () => {
    let failNextPush = false;
    const engine = engineFor(
      dir,
      remote,
      { idleMs: 60_000, retryDelaysMs: [1_000] },
      undefined,
      (git) => async (args) => {
        if (failNextPush && args[0] === 'push') {
          failNextPush = false;
          throw new GitError(args, 1, 'simulated network outage');
        }
        return git(args);
      },
    );
    await engine.init();
    await waitFor(() => engine.status().phase === 'clean');

    await writeFile(join(dir, 'g.txt'), 'g');
    engine.markDirty('Edit G');
    failNextPush = true;
    const outage = await engine.flush('test');
    expect(outage.phase).toBe('push-failed');
    expect(outage.unpushedCommits).toBe(1);

    await writeFile(join(dir, 'h.txt'), 'h');
    await writeFile(join(dir, '.git', 'index.lock'), '');
    engine.markDirty('Edit H');
    const failed = await engine.flush('test');
    expect(failed.phase).toBe('commit-failed');
    expect(failed.unpushedCommits).toBe(0);
    expect(failed.pendingChanges).toBe(1);
    expect(failed.nextRetryAt).not.toBeNull();

    await rm(join(dir, '.git', 'index.lock'));
    await waitFor(() => engine.status().phase === 'clean', 5_000);
    expect(gitIn(remote, 'log', '-1', '--format=%s', 'main').trim()).toBe('Edit H');
    await engine.close();
  });

  it('never folds a save into a commit that is already being made under another message', async () => {
    const gate = new RepoGate();
    let paused: (() => void) | null = null;
    let pauseNextAdd = false;
    const engine = engineFor(dir, remote, { idleMs: 60_000 }, gate, (git) => async (args) => {
      if (args[0] === 'add' && pauseNextAdd) {
        pauseNextAdd = false;
        await new Promise<void>((resume) => {
          paused = resume;
        });
      }
      return git(args);
    });
    await engine.init();
    await waitFor(() => engine.status().phase === 'clean');

    await gate.write(async () => {
      await writeFile(join(dir, 'a.txt'), 'a');
      engine.markDirty('Annotate A');
    });
    pauseNextAdd = true;
    const committing = engine.flush('test');
    const saving = gate.write(async () => {
      await writeFile(join(dir, 'b.txt'), 'b');
      engine.markDirty('Pin B');
    });
    await waitFor(() => paused !== null || !pauseNextAdd);
    await new Promise((r) => setTimeout(r, 50));
    (paused as (() => void) | null)?.();
    await Promise.all([committing, saving]);
    await engine.flush('test');

    const log = gitIn(remote, 'log', '--format=@@%s', '--name-only', 'main');
    const commits = log
      .split('@@')
      .filter(Boolean)
      .map((c) => c.split('\n').filter(Boolean));
    const withB = commits.find((c) => c.includes('b.txt'));
    expect(withB?.[0]).toContain('Pin B');
    await engine.close();
  });

  it('waits for an in-flight save before rebasing over a remote edit', async () => {
    const gate = new RepoGate();
    const engine = engineFor(dir, remote, { idleMs: 60_000 }, gate);
    await engine.init();
    await waitFor(() => engine.status().phase === 'clean');
    const other = join(root, 'other');
    gitIn(root, 'clone', '-q', remote, other);
    await writeFile(join(other, 'remote.txt'), 'r');
    gitIn(other, 'add', '-A');
    gitIn(other, 'commit', '-q', '-m', 'Edited on GitHub');
    gitIn(other, 'push', '-q', 'origin', 'main');

    await writeFile(join(dir, 'tracked.txt'), 'v1');
    engine.markDirty('Add tracked');
    const pushing = engine.flush('test');
    const saving = gate.write(async () => {
      await new Promise((r) => setTimeout(r, 150));
      await writeFile(join(dir, 'tracked.txt'), 'v2');
      engine.markDirty('Edit tracked');
    });
    await Promise.all([pushing, saving]);
    expect(await readFile(join(dir, 'tracked.txt'), 'utf8')).toBe('v2');
    const status = await engine.flush('test');
    expect(status.phase).toBe('clean');
    expect(gitIn(remote, 'show', 'main:tracked.txt')).toBe('v2');
    await engine.close();
  });

  describe('picking up commits made on GitHub', () => {
    const commitOnGitHub = async (file: string, text: string, subject: string) => {
      const other = join(root, `other-${subject.replaceAll(' ', '-')}`);
      gitIn(root, 'clone', '-q', remote, other);
      await writeFile(join(other, file), text);
      gitIn(other, 'add', '-A');
      gitIn(other, 'commit', '-q', '-m', subject);
      gitIn(other, 'push', '-q', 'origin', 'main');
    };
    const here = (file: string) => readFile(join(dir, file), 'utf8');
    const ready = async (engine: SyncEngine) => {
      await engine.init();
      await waitFor(() => engine.status().phase === 'clean');
    };

    it('brings a new commit into the working tree, and says when there is none', async () => {
      const engine = engineFor(dir, remote);
      await ready(engine);
      expect(await engine.pull('test')).toBe('nothing-new');
      await commitOnGitHub('new.txt', 'from GitHub', 'Add new');
      expect(await engine.pull('test')).toBe('updated');
      expect(await here('new.txt')).toBe('from GitHub');
      expect(engine.status()).toMatchObject({ phase: 'clean', unpushedCommits: 0 });
      await engine.close();
    });

    it('does so by itself every so often', async () => {
      const engine = engineFor(dir, remote, { pullEveryMs: 50 });
      await ready(engine);
      await commitOnGitHub('timed.txt', 'on time', 'Add timed');
      await waitFor(async () => (await here('timed.txt').catch(() => '')) === 'on time');
      await engine.close();
    });

    it('when asked again and again, asks GitHub only once in a while', async () => {
      let fetches = 0;
      const engine = engineFor(
        dir,
        remote,
        { idleMs: 60_000, pullGapMs: 60_000 },
        undefined,
        (git) => (args) => {
          if (args[0] === 'fetch') fetches += 1;
          return git(args);
        },
      );
      await ready(engine);
      engine.pullIfDue('library opened');
      engine.pullIfDue('library opened');
      await engine.flush('test');
      engine.pullIfDue('library opened');
      await engine.flush('test');
      expect(fetches).toBe(1);
      await engine.close();
    });

    it('leaves a change that is waiting to be committed alone, and both arrive later', async () => {
      const engine = engineFor(dir, remote, { idleMs: 60_000 });
      await ready(engine);
      await commitOnGitHub('theirs.txt', 'theirs', 'Add theirs');
      await writeFile(join(dir, 'mine.txt'), 'mine');
      engine.markDirty('Add mine');
      expect(await engine.pull('test')).toBe('skipped');
      expect(await here('mine.txt')).toBe('mine');
      expect(engine.status()).toMatchObject({ phase: 'dirty', pendingChanges: 1 });

      expect((await engine.flush('test')).phase).toBe('clean');
      expect(await here('theirs.txt')).toBe('theirs');
      expect(gitIn(remote, 'show', 'main:mine.txt')).toBe('mine');
      await engine.close();
    });

    it('steps aside for a save that lands while it is fetching', async () => {
      let armed = false;
      const engine: SyncEngine = engineFor(
        dir,
        remote,
        { idleMs: 60_000 },
        undefined,
        (git) => async (args) => {
          const result = await git(args);
          if (armed && args[0] === 'fetch') {
            armed = false;
            await writeFile(join(dir, 'shared.txt'), 'local edit\n');
            engine.markDirty('Edit shared locally');
          }
          return result;
        },
      );
      await ready(engine);
      await commitOnGitHub('other.txt', 'theirs', 'Add other');
      armed = true;
      expect(await engine.pull('test')).toBe('skipped');
      expect(await here('shared.txt')).toBe('local edit\n');
      expect((await engine.flush('test')).phase).toBe('clean');
      expect(await here('other.txt')).toBe('theirs');
      expect(gitIn(remote, 'show', 'main:shared.txt')).toBe('local edit\n');
      await engine.close();
    });

    it('stays quiet when GitHub cannot be reached, and catches up afterwards', async () => {
      const engine = engineFor(dir, remote);
      await ready(engine);
      await commitOnGitHub('late.txt', 'late', 'Add late');
      const parked = `${remote}.parked`;
      await rename(remote, parked);
      expect(await engine.pull('test')).toBe('failed');
      expect(engine.status()).toMatchObject({ phase: 'clean', lastError: null, nextRetryAt: null });
      await rename(parked, remote);
      expect(await engine.pull('test')).toBe('updated');
      expect(await here('late.txt')).toBe('late');
      await engine.close();
    });

    it('touches nothing when files here changed without a save, or the two copies have diverged', async () => {
      const engine = engineFor(dir, remote, { idleMs: 60_000 });
      await ready(engine);
      await commitOnGitHub('schema-version', '2\n', 'Change the version');
      await writeFile(join(dir, 'schema-version'), 'by hand\n');
      expect(await engine.pull('test')).toBe('skipped');
      expect(await here('schema-version')).toBe('by hand\n');
      expect(gitIn(dir, 'stash', 'list')).toBe('');
      await engine.close();

      const reopened = engineFor(dir, remote, { idleMs: 60_000, retryDelaysMs: [60_000] });
      await reopened.init();
      const before = await here('schema-version');
      expect(await reopened.pull('test')).toBe('skipped');
      expect(await here('schema-version')).toBe(before);
      await reopened.close();
    });

    it('does nothing without a remote, or once it is closing', async () => {
      const local = engineFor(join(root, 'local'), '');
      await local.init();
      expect(await local.pull('test')).toBe('skipped');
      await local.close();
      const engine = engineFor(dir, remote);
      await ready(engine);
      await engine.close();
      expect(await engine.pull('test')).toBe('skipped');
    });
  });
});
