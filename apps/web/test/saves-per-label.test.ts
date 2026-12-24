import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChangedApiError } from '../src/api/errors.ts';
import { saves } from '../src/sync/saves.ts';

describe('the saves tracker with several kinds of save', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps showing a failed save after a different kind of save succeeds', async () => {
    await expect(saves.track('practice log', Promise.reject(new Error('offline')))).rejects.toThrow(
      'offline',
    );
    await saves.track('metronome', Promise.resolve(1));

    expect(saves.getSnapshot().lastError).toBe('Could not save practice log: offline');
  });

  it('does not call a save that was changed elsewhere a failed one', async () => {
    await saves.track('practice log', Promise.resolve(1));
    const refused = new ChangedApiError('Etude changed', { notes: 'theirs' });
    await expect(saves.track('piece', Promise.reject(refused))).rejects.toBe(refused);

    expect(saves.getSnapshot()).toMatchObject({ lastError: null, inFlight: 0 });
  });
});
