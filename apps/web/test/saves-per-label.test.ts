import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saves } from '../src/sync/saves.ts';

describe('the saves tracker with several kinds of save', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps showing a failed save after a different kind of save succeeds', async () => {
    await expect(
      saves.track('practice log', Promise.reject(new Error('offline'))),
    ).rejects.toThrow('offline');
    await saves.track('metronome', Promise.resolve(1));

    expect(saves.getSnapshot().lastError).toBe('Could not save practice log: offline');
  });
});
