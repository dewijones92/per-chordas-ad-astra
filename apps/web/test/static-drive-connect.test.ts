import { makePdf } from '@pcaa/fixtures';
import { CoreRepo } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoogleDriveFileStore } from '../src/storage/drive-store.ts';
import { StaticStorageManager } from '../src/storage/static-backend.ts';
import { createFakeDriveFetch } from './fake-drive.ts';

vi.mock('../src/storage/drive-auth.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/storage/drive-auth.ts')>()),
  requestDriveToken: vi.fn(() => Promise.resolve({ accessToken: 'tok', expiresInSec: 3600 })),
  fetchDriveAccount: vi.fn(() =>
    Promise.resolve({ email: 'pianist@example.com', displayName: 'Pianist' }),
  ),
}));

const TITLES = ['Alpha', 'Bravo', 'Charlie'];

async function seedLocalPieces(manager: StaticStorageManager): Promise<void> {
  const repo = manager.getRepo();
  for (const title of TITLES) {
    const piece = await repo.createPiece({ title });
    await repo.addScore(piece.id, `${title.toLowerCase()}.pdf`, makePdf([title]));
  }
}

const pieceFilesIn = (fake: ReturnType<typeof createFakeDriveFetch>) =>
  [...fake.nodes.values()].filter((n) => n.name === 'piece.json');

describe('connecting Google Drive with pieces already in this browser', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('carries on where a copy that failed halfway stopped, the next time it connects', async () => {
    const fake = createFakeDriveFetch({ failUploadNumber: 4 });
    vi.stubGlobal('fetch', fake.fetchImpl);
    const manager = new StaticStorageManager('client-id');
    await seedLocalPieces(manager);

    await manager.connectDrive();
    expect(manager.getSnapshot().error).not.toBeNull();
    expect(manager.getSnapshot().backend).toBe('local');

    await manager.connectDrive();
    expect(manager.getSnapshot().backend).toBe('drive');
    expect(pieceFilesIn(fake)).toHaveLength(TITLES.length);
  });

  it('copies the pieces in this browser into a Drive that already holds another device’s pieces', async () => {
    const fake = createFakeDriveFetch();
    vi.stubGlobal('fetch', fake.fetchImpl);
    const elsewhere = new CoreRepo({
      store: new GoogleDriveFileStore({
        getToken: () => Promise.resolve('tok'),
        fetchImpl: fake.fetchImpl,
      }),
    });
    await elsewhere.createPiece({ title: 'Delta' });
    const manager = new StaticStorageManager('client-id');
    await seedLocalPieces(manager);

    await manager.connectDrive();
    expect(manager.getSnapshot().error).toBeNull();
    expect(pieceFilesIn(fake)).toHaveLength(TITLES.length + 1);
  });
});
