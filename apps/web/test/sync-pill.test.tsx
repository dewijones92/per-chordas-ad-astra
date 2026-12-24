import { versionOf } from '@pcaa/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaticStorageSnapshot } from '../src/storage/static-backend.ts';
import { strings } from '../src/strings.ts';

const drive = vi.hoisted(() => {
  const snapshot: unknown = null;
  return { snapshot, connectDrive: vi.fn(() => Promise.resolve()) };
});

vi.mock('../src/api/client.ts', () => ({
  api: {},
  AuthExpiredError: class AuthExpiredError extends Error {},
  IS_STATIC_MODE: true,
}));

vi.mock('../src/storage/static-backend.ts', () => ({
  staticStorage: {
    subscribe: () => () => undefined,
    getSnapshot: () => drive.snapshot,
    connectDrive: drive.connectDrive,
  },
}));

import { changedElsewhereStore } from '../src/sync/changed-elsewhere.ts';
import { SyncPill } from '../src/sync/SyncPill.tsx';

const account = { email: 'pianist@example.com', displayName: 'Pianist' };
const connected: StaticStorageSnapshot = {
  backend: 'drive',
  driveConfigured: true,
  account,
  rememberedAccount: account,
  connecting: false,
  authExpired: false,
  error: null,
  notice: null,
  version: 0,
};
const signedOut: StaticStorageSnapshot = { ...connected, backend: 'local', account: null };

describe('the sync pill while something typed here is not saved', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    drive.connectDrive.mockClear();
    changedElsewhereStore.put({
      pieceId: 'etude',
      field: 'notes',
      mine: 'my notes',
      theirs: 'their notes',
      version: versionOf('their notes'),
    });
  });
  afterEach(() => {
    changedElsewhereStore.forgetPiece('etude');
    vi.restoreAllMocks();
  });

  it('leads to the choice while Google Drive is connected', () => {
    drive.snapshot = connected;
    render(<SyncPill />);
    expect(screen.getByTestId('sync-pill')).toHaveTextContent(strings.sync.changedElsewhere);
  });

  it('offers to reconnect Google Drive first when it is signed out', () => {
    drive.snapshot = signedOut;
    render(<SyncPill />);
    const pill = screen.getByTestId('sync-pill');
    expect(pill).toHaveTextContent(strings.storage.reconnectDrive);
    fireEvent.click(pill);
    expect(drive.connectDrive).toHaveBeenCalledTimes(1);
  });

  it('offers to reconnect in distraction-free mode too', () => {
    drive.snapshot = signedOut;
    render(<SyncPill onlyTrouble />);
    expect(screen.getByTestId('sync-pill')).toHaveTextContent(strings.storage.reconnectDrive);
  });

  it('says that Google Drive is connecting until it is', () => {
    drive.snapshot = { ...signedOut, connecting: true };
    render(<SyncPill />);
    expect(screen.getByTestId('sync-pill')).toHaveTextContent(strings.storage.connecting);
  });
});
