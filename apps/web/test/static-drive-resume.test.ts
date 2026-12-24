import { emptyResume, zipLibrary, type ResumeState } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as DriveAuth from '../src/storage/drive-auth.ts';
import { StaticStorageManager } from '../src/storage/static-backend.ts';
import { createFakeDriveFetch } from './fake-drive.ts';

vi.mock('../src/storage/drive-auth.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof DriveAuth>()),
  requestDriveToken: vi.fn(() => Promise.resolve({ accessToken: 'tok', expiresInSec: 3600 })),
  fetchDriveAccount: vi.fn(() =>
    Promise.resolve({ email: 'pianist@example.com', displayName: 'Pianist' }),
  ),
}));

const opened = (ids: readonly string[], at: number): ResumeState => ({
  ...emptyResume(),
  opened: Object.fromEntries(ids.map((id) => [id, { at }])),
});

async function onDrive(): Promise<StaticStorageManager> {
  const manager = new StaticStorageManager('client-id');
  await manager.connectDrive();
  expect(manager.getSnapshot().backend).toBe('drive');
  return manager;
}

const openedOnDrive = async (): Promise<string[]> =>
  Object.keys((await (await onDrive()).getResume()).opened).sort();

describe('the place kept on Google Drive, written by two devices', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', createFakeDriveFetch().fetchImpl);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps what another device saved after this one last read the file', async () => {
    const laptop = await onDrive();
    const phone = await onDrive();
    await laptop.mergeResumeState(opened(['one'], 10));
    await phone.getResume();

    await laptop.mergeResumeState(opened(['two'], 20));
    await phone.mergeResumeState(opened(['three'], 30));

    expect(await openedOnDrive()).toEqual(['one', 'three', 'two']);
  });

  it('does not bring back a piece another device deleted after this one last read the file', async () => {
    const laptop = await onDrive();
    const phone = await onDrive();
    await laptop.mergeResumeState(opened(['gone', 'kept'], 10));
    const held = await phone.getResume();

    await laptop.forgetPieceResume('gone');
    await phone.mergeResumeState(held);

    expect(await openedOnDrive()).toEqual(['kept']);
  });

  it('loses neither when a place is saved while a deleted piece is being forgotten', async () => {
    const laptop = await onDrive();
    await laptop.mergeResumeState(opened(['gone', 'kept'], 10));

    await Promise.all([
      laptop.mergeResumeState(opened(['gone', 'new'], 20)),
      laptop.forgetPieceResume('gone'),
      laptop.mergeResumeState(opened(['gone', 'newer'], 30)),
    ]);

    expect(await openedOnDrive()).toEqual(['kept', 'new', 'newer']);
  });

  it('writes once for places that pile up while Drive is busy, and keeps them all', async () => {
    const laptop = await onDrive();
    const written = vi.spyOn(laptop.getStore(), 'writeText');

    await Promise.all(
      ['one', 'two', 'three'].map((id, i) => laptop.mergeResumeState(opened([id], 10 + i))),
    );

    expect(written).toHaveBeenCalledTimes(1);
    expect(await openedOnDrive()).toEqual(['one', 'three', 'two']);
  });

  it('gives a deleted piece its place back when a library zip brings the piece back', async () => {
    const laptop = await onDrive();
    await laptop.mergeResumeState(opened(['gone', 'other'], 10));
    await laptop.forgetPieceResume('gone');
    await laptop.forgetPieceResume('other');

    await laptop.importLibrary(
      zipLibrary([
        { path: 'pieces/gone/piece.json', kind: 'text', text: '{"id":"gone","title":"Gone"}' },
        {
          path: 'resume.json',
          kind: 'text',
          text: JSON.stringify({ ...opened(['gone', 'other'], 10), forgotten: { kept: 99 } }),
        },
      ]),
    );
    await laptop.mergeResumeState(opened(['kept'], 20));

    expect(await openedOnDrive()).toEqual(['gone', 'kept']);
  });
});
