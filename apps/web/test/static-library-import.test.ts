import { zipLibrary, type StoredEntry } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthExpiredError } from '../src/api/errors.ts';
import * as DriveAuth from '../src/storage/drive-auth.ts';
import { StaticStorageManager } from '../src/storage/static-backend.ts';
import { createFakeDriveFetch } from './fake-drive.ts';

vi.mock('../src/storage/drive-auth.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof DriveAuth>()),
  requestDriveToken: vi.fn(),
  refreshDriveToken: vi.fn(),
  revokeSealedKey: vi.fn(() => Promise.resolve()),
  fetchDriveAccount: vi.fn(() =>
    Promise.resolve({ email: 'pianist@example.com', displayName: 'Pianist' }),
  ),
}));

const requestDriveToken = vi.mocked(DriveAuth.requestDriveToken);
const refreshDriveToken = vi.mocked(DriveAuth.refreshDriveToken);
const revokeSealedKey = vi.mocked(DriveAuth.revokeSealedKey);

const HELPER = 'https://helper.example';
const PIECES = ['alpha', 'bravo', 'charlie', 'delta'];

function libraryZip(): Uint8Array {
  const entries: StoredEntry[] = PIECES.flatMap((id) => [
    { path: `pieces/${id}/score.pdf`, kind: 'bytes' as const, bytes: new Uint8Array([1, 2, 3]) },
    {
      path: `pieces/${id}/piece.json`,
      kind: 'text' as const,
      text: JSON.stringify({ id, title: id }),
    },
  ]);
  return zipLibrary(entries);
}

function driveWhereTheFirstPassRunsOutAfter(calls: number) {
  const fake = createFakeDriveFetch();
  let firstPassCalls = 0;
  const fetchImpl: typeof fetch = (input, init = {}) => {
    const auth = new Headers(init.headers).get('authorization');
    if (auth === 'Bearer first') {
      firstPassCalls += 1;
      if (firstPassCalls > calls) return Promise.resolve(new Response('', { status: 401 }));
    }
    return fake.fetchImpl(input, init);
  };
  return { fake, fetchImpl };
}

const pieceFiles = (fake: ReturnType<typeof createFakeDriveFetch>) =>
  [...fake.nodes.values()].filter((n) => n.name === 'piece.json');

function signedInToStay(): void {
  DriveAuth.writeCachedDriveAccount({ email: 'pianist@example.com', displayName: 'Pianist' });
  DriveAuth.writeCachedToken('first', 3600);
  DriveAuth.writeSealedKey('sealed-key');
}

describe('staying signed in to Google Drive', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.location.hash = '';
    requestDriveToken.mockReset();
    refreshDriveToken.mockReset();
    revokeSealedKey.mockClear();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens on Drive with no pass at all when the sealed key is kept, renewing on first use', async () => {
    DriveAuth.writeCachedDriveAccount({ email: 'pianist@example.com', displayName: 'Pianist' });
    DriveAuth.writeSealedKey('sealed-key');
    vi.stubGlobal('fetch', createFakeDriveFetch().fetchImpl);
    refreshDriveToken.mockResolvedValue({ accessToken: 'second', expiresInSec: 3600 });
    const manager = new StaticStorageManager('client-id', HELPER);
    expect(manager.getSnapshot().backend).toBe('drive');

    await manager.getRepo().createPiece({ title: 'Kept' });
    expect(refreshDriveToken).toHaveBeenCalledTimes(1);
    expect(refreshDriveToken).toHaveBeenCalledWith(HELPER, 'sealed-key');
    expect(manager.getSnapshot().authExpired).toBe(false);
  });

  it('finishes an import that outlasts its pass, renewing it quietly halfway', async () => {
    signedInToStay();
    const drive = driveWhereTheFirstPassRunsOutAfter(14);
    vi.stubGlobal('fetch', drive.fetchImpl);
    refreshDriveToken.mockResolvedValue({ accessToken: 'second', expiresInSec: 3600 });
    const manager = new StaticStorageManager('client-id', HELPER);

    const report = await manager.importLibrary(libraryZip());
    expect(report.copied).toBe(PIECES.length);
    expect(pieceFiles(drive.fake)).toHaveLength(PIECES.length);
    expect(refreshDriveToken).toHaveBeenCalledTimes(1);
    expect(manager.getSnapshot().authExpired).toBe(false);
  });

  it('asks to sign in again, keeping what was copied, when Google no longer honours the key', async () => {
    signedInToStay();
    const drive = driveWhereTheFirstPassRunsOutAfter(14);
    vi.stubGlobal('fetch', drive.fetchImpl);
    refreshDriveToken.mockRejectedValue(new AuthExpiredError('Google Drive sign-in expired'));
    const manager = new StaticStorageManager('client-id', HELPER);

    await expect(manager.importLibrary(libraryZip())).rejects.toThrow(/import the same zip again/);
    expect(manager.getSnapshot().authExpired).toBe(true);
    expect(DriveAuth.readSealedKey()).toBeNull();
    expect(pieceFiles(drive.fake).length).toBeGreaterThan(0);
  });

  it('keeps the sealed key from a sign-in this tab started and returns to where it was', async () => {
    vi.stubGlobal('fetch', createFakeDriveFetch().fetchImpl);
    DriveAuth.beginDriveSignIn(HELPER, '#/tools', () => undefined);
    const pending = JSON.parse(sessionStorage.getItem('pcaa.drive.signin.v1') ?? '{}') as {
      state: string;
    };
    window.location.hash = `#/drive-signed-in?state=${pending.state}&token=first&expires=3599&sealed=sealed-key`;

    const manager = new StaticStorageManager('client-id', HELPER);
    expect(window.location.hash).toBe('#/tools');
    expect(DriveAuth.readSealedKey()).toBe('sealed-key');
    await vi.waitFor(() => {
      expect(manager.getSnapshot().backend).toBe('drive');
    });
    expect(manager.getSnapshot().account?.email).toBe('pianist@example.com');
  });

  it('ignores a sign-in return this tab did not start', () => {
    window.location.hash = '#/drive-signed-in?state=someone-elses&token=t&expires=3599&sealed=s';
    const manager = new StaticStorageManager('client-id', HELPER);
    expect(DriveAuth.readSealedKey()).toBeNull();
    expect(manager.getSnapshot().backend).toBe('local');
    expect(manager.getSnapshot().error).toContain('did not finish');
    expect(window.location.hash).toBe('#/');
  });

  it('forgets the sealed key and asks the helper to revoke it on sign-out', () => {
    signedInToStay();
    vi.stubGlobal('fetch', createFakeDriveFetch().fetchImpl);
    const manager = new StaticStorageManager('client-id', HELPER);
    manager.disconnectDrive();
    expect(revokeSealedKey).toHaveBeenCalledWith(HELPER, 'sealed-key');
    expect(DriveAuth.readSealedKey()).toBeNull();
    expect(manager.getSnapshot().backend).toBe('local');
  });

  it('says how far an import has got, piece by piece', async () => {
    vi.stubGlobal('fetch', createFakeDriveFetch().fetchImpl);
    requestDriveToken.mockResolvedValueOnce({ accessToken: 'first', expiresInSec: 3600 });
    const manager = new StaticStorageManager('client-id', '');
    await manager.connectDrive();
    const seen: string[] = [];

    await manager.importLibrary(libraryZip(), (done, total) => {
      seen.push(`${String(done)}/${String(total)}`);
    });
    expect(seen).toEqual(['0/4', '1/4', '2/4', '3/4', '4/4']);
  });
});
