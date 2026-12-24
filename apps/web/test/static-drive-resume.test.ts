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

const PIECE_PATH = ['pieces', 'gone', 'piece.json'];
const OLD = '2026-10-07T12:00:00.000Z';

const pieceJson = (createdAt: string): string =>
  JSON.stringify({ id: 'gone', title: 'Gone', createdAt, updatedAt: createdAt });

const backup = (places: readonly string[], forgotten: Record<string, number> = {}): Uint8Array =>
  zipLibrary([
    { path: PIECE_PATH.join('/'), kind: 'text', text: pieceJson(OLD) },
    {
      path: 'resume.json',
      kind: 'text',
      text: JSON.stringify({ ...opened(places, 10), forgotten }),
    },
  ]);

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

    await laptop.importLibrary(backup(['gone', 'other'], { kept: 99 }));
    await laptop.mergeResumeState(opened(['kept'], 20));

    expect(await openedOnDrive()).toEqual(['gone', 'kept']);
  });

  it('gives it back too when an import that stopped halfway is tried again', async () => {
    const laptop = await onDrive();
    await laptop.forgetPieceResume('gone');
    await laptop.getStore().writeText(PIECE_PATH, pieceJson(OLD));

    await laptop.importLibrary(backup(['gone']));

    expect(await openedOnDrive()).toEqual(['gone']);
  });

  it('keeps the old place out of a new piece with the same name when an older zip is imported', async () => {
    const laptop = await onDrive();
    await laptop.forgetPieceResume('gone');
    await laptop.getStore().writeText(PIECE_PATH, pieceJson('2026-12-20T12:00:00.000Z'));

    await laptop.importLibrary(backup(['gone']));

    expect(await openedOnDrive()).toEqual([]);
  });
});
