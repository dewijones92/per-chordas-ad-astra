import type { SyncStatus } from '@pcaa/shared';
import { describe, expect, it, vi } from 'vitest';
import { AuthExpiredError } from '../src/api/client.ts';
import { describeSync, isTrouble } from '../src/sync/describe.ts';
import { strings, tips } from '../src/strings.ts';
import { saves } from '../src/sync/saves.ts';

const status = (over: Partial<SyncStatus> = {}): SyncStatus => ({
  phase: 'clean',
  pendingChanges: 0,
  unpushedCommits: 0,
  lastCommitAt: null,
  lastPushAt: '2026-10-07T10:00:00.000Z',
  lastError: null,
  nextRetryAt: null,
  ...over,
});
const idle = {
  inFlight: 0,
  lastError: null,
  lastSettledAt: 0,
  authExpired: false,
  placeError: null,
};

describe('isTrouble', () => {
  it('is a failed save, no connection, a lost sign-in or a place that could not be sent', () => {
    for (const tone of ['error', 'offline', 'auth'] as const)
      expect(isTrouble(tone, null)).toBe(true);
    for (const tone of ['busy', 'pi', 'github'] as const) {
      expect(isTrouble(tone, null)).toBe(false);
      expect(isTrouble(tone, 'boom')).toBe(true);
    }
  });
});

describe('describeSync', () => {
  it('reports the strongest problem first', () => {
    expect(describeSync({ ...idle, lastError: 'boom' }, status(), false, true)).toEqual({
      tone: 'auth',
      text: strings.sync.authExpired,
      detail: tips.sync.authExpired,
    });
    expect(describeSync({ ...idle, authExpired: true }, status(), true)).toEqual({
      tone: 'auth',
      text: strings.sync.authExpired,
      detail: tips.sync.authExpired,
    });
    expect(describeSync({ ...idle, lastError: 'boom' }, status(), true).tone).toBe('error');
    expect(describeSync(idle, status(), false).tone).toBe('offline');
    expect(describeSync({ ...idle, inFlight: 1 }, status(), true).text).toBe(strings.sync.saving);
    expect(describeSync(idle, null, true).text).toBe(strings.sync.checking);
  });

  it('shows a place that could not be sent as a quiet pill, below every real problem', () => {
    const unsent = { ...idle, placeError: '502 Bad Gateway' };
    const quiet = describeSync(unsent, status(), true);
    expect(quiet).toMatchObject({ tone: 'pi', text: strings.sync.placeNotSynced });
    expect(quiet.text.startsWith('📍')).toBe(true);
    expect(quiet.detail).toContain('502 Bad Gateway');
    expect(describeSync({ ...unsent, lastError: 'boom' }, status(), true).tone).toBe('error');
    expect(describeSync({ ...unsent, authExpired: true }, status(), true).tone).toBe('auth');
    expect(describeSync(unsent, status(), false).tone).toBe('offline');
    expect(describeSync({ ...unsent, inFlight: 1 }, status(), true).text).toBe(strings.sync.saving);
    expect(describeSync(idle, status(), true).text).toBe(strings.sync.github);
  });

  it('maps every server phase to a pill', () => {
    expect(describeSync(idle, status(), true)).toMatchObject({
      tone: 'github',
      text: strings.sync.github,
    });
    expect(describeSync(idle, status({ lastPushAt: null }), true).detail).toBe(
      'Everything is in GitHub.',
    );
    for (const phase of ['dirty', 'committing', 'pushing'] as const) {
      expect(describeSync(idle, status({ phase, pendingChanges: 2 }), true)).toMatchObject({
        tone: 'pi',
        text: strings.sync.savedOnPi,
      });
    }
    expect(
      describeSync(
        idle,
        status({
          phase: 'commit-failed',
          pendingChanges: 1,
          lastError: 'Commit failed: index.lock',
        }),
        true,
      ),
    ).toMatchObject({ tone: 'error', text: strings.sync.notCommitted });
    const failed = describeSync(
      idle,
      status({
        phase: 'push-failed',
        unpushedCommits: 3,
        lastError: 'no route',
        nextRetryAt: '2026-10-07T10:05:00.000Z',
      }),
      true,
    );
    expect(failed).toMatchObject({ tone: 'error', text: strings.sync.githubUnreachable });
    expect(failed.detail).toContain('3 commit(s) waiting');
    expect(failed.detail).toContain('no route');
  });
});

describe('saves tracker', () => {
  it('counts in-flight saves and records the last failure', async () => {
    const seen: number[] = [];
    const unsubscribe = saves.subscribe(() => seen.push(saves.getSnapshot().inFlight));
    await saves.track('ok', Promise.resolve(1));
    expect(saves.getSnapshot()).toMatchObject({ inFlight: 0, lastError: null });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await expect(saves.track('drawing', Promise.reject(new Error('offline')))).rejects.toThrow(
      'offline',
    );
    expect(saves.getSnapshot().lastError).toBe('Could not save drawing: offline');
    await saves.track('another kind', Promise.resolve(2));
    expect(saves.getSnapshot().lastError).toBe('Could not save drawing: offline');
    await saves.track('drawing', Promise.resolve(3));
    expect(saves.getSnapshot().lastError).toBeNull();
    expect(seen).toEqual([1, 0, 1, 0, 1, 0, 1, 0]);
    unsubscribe();
  });

  it('shows the newest failure while several are outstanding and clears each on its own success', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await expect(saves.track('practice log', Promise.reject(new Error('a')))).rejects.toThrow();
    await expect(saves.track('metronome', Promise.reject(new Error('b')))).rejects.toThrow();
    expect(saves.getSnapshot().lastError).toBe('Could not save metronome: b');
    await saves.track('metronome', Promise.resolve(1));
    expect(saves.getSnapshot().lastError).toBe('Could not save practice log: a');
    await saves.track('practice log', Promise.resolve(1));
    expect(saves.getSnapshot().lastError).toBeNull();
  });

  it('marks authExpired instead of a generic save error on AuthExpiredError', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await expect(saves.track('piece', Promise.reject(new AuthExpiredError()))).rejects.toThrow(
      AuthExpiredError,
    );
    expect(saves.getSnapshot()).toMatchObject({ authExpired: true, lastError: null });
    await saves.track('piece', Promise.resolve(1));
    expect(saves.getSnapshot()).toMatchObject({ authExpired: false, lastError: null });
  });
});
