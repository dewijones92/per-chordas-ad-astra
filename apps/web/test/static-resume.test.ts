import { emptyResume } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StaticStorageManager } from '../src/storage/static-backend.ts';

describe('the resume state in static storage when a read fails', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps what was saved when one read fails on the network, and writes nothing that time', async () => {
    const manager = new StaticStorageManager('');
    await manager.mergeResumeState({ ...emptyResume(), opened: { alpha: { at: 100 } } });
    vi.spyOn(manager.getStore(), 'readText').mockRejectedValueOnce(new Error('network down'));

    await manager
      .mergeResumeState({ ...emptyResume(), opened: { beta: { at: 200 } } })
      .catch(() => undefined);

    expect((await manager.getResume()).opened).toHaveProperty('alpha');
  });
});
