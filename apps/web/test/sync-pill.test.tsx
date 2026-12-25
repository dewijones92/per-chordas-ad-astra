import { versionOf } from '@pcaa/shared';
import { act, fireEvent, render, screen } from '@testing-library/react';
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

import { HeldEdits } from '../src/library/HeldEdits.tsx';
import { ChangedElsewhere } from '../src/piece/ChangedElsewhere.tsx';
import { heldEdits } from '../src/setlists/held-edits.ts';
import { changedElsewhereStore } from '../src/sync/changed-elsewhere.ts';
import type { Backend } from '../src/sync/kept-list.ts';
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

  it('leads to the choice while Drive is signed out when the browser’s own store refused the save', () => {
    changedElsewhereStore.put({
      pieceId: 'browser-only',
      field: 'notes',
      mine: 'my notes',
      theirs: 'their notes',
      version: versionOf('their notes'),
      backend: 'local',
    });
    drive.snapshot = signedOut;
    render(<SyncPill />);
    expect(screen.getByTestId('sync-pill')).toHaveTextContent(strings.sync.changedElsewhere);
    act(() => {
      changedElsewhereStore.forgetPiece('browser-only');
    });
    expect(screen.getByTestId('sync-pill')).toHaveTextContent(strings.storage.reconnectDrive);
  });

  it('leads to work that can be settled now, past the panel of a piece that waits for Drive', () => {
    changedElsewhereStore.put({
      pieceId: 'browser-only',
      field: 'notes',
      mine: 'my notes',
      theirs: 'their notes',
      version: versionOf('their notes'),
      backend: 'local',
    });
    drive.snapshot = signedOut;
    window.history.pushState(null, '', '/piece/etude');
    render(
      <>
        <SyncPill />
        <div data-testid="changed-elsewhere" />
      </>,
    );
    fireEvent.click(screen.getByTestId('sync-pill'));
    expect(window.location.pathname).toBe('/piece/browser-only');
    act(() => {
      changedElsewhereStore.forgetPiece('browser-only');
      window.history.pushState(null, '', '/');
    });
  });

  it('stays on the open piece when that can be settled, although another one is waiting too', () => {
    changedElsewhereStore.put({
      pieceId: 'nocturne',
      field: 'notes',
      mine: 'my notes',
      theirs: 'their notes',
      version: versionOf('their notes'),
    });
    drive.snapshot = connected;
    window.history.pushState(null, '', '/piece/nocturne');
    render(
      <>
        <SyncPill />
        <div data-testid="changed-elsewhere" />
      </>,
    );
    fireEvent.click(screen.getByTestId('sync-pill'));
    expect(window.location.pathname).toBe('/piece/nocturne');
    act(() => {
      changedElsewhereStore.forgetPiece('nocturne');
      window.history.pushState(null, '', '/');
    });
  });

  it('says that Google Drive is connecting until it is', () => {
    drive.snapshot = { ...signedOut, connecting: true };
    render(<SyncPill />);
    expect(screen.getByTestId('sync-pill')).toHaveTextContent(strings.storage.connecting);
  });
});

describe('the choices about unsaved work while Google Drive is signed out', () => {
  beforeEach(() => {
    heldEdits.add({ kind: 'delete', list: { id: 'warm', name: 'Warm-ups', pieceIds: [] } });
  });
  afterEach(() => {
    heldEdits.clear();
  });

  const choices = [
    'setlists-held-again',
    'changed-elsewhere-mine',
    'changed-elsewhere-take',
    'changed-elsewhere-both',
  ];
  const showChoices = (backend?: Backend) => {
    const onDoAgain = vi.fn(() => Promise.resolve([]));
    render(
      <>
        <HeldEdits ready onDoAgain={onDoAgain} />
        <ChangedElsewhere
          field="notes"
          theirs="their notes"
          earlier={[]}
          both="both notes"
          backend={backend}
          onPutBack={vi.fn()}
          onKeepMine={vi.fn()}
          onTake={vi.fn()}
        />
      </>,
    );
    return onDoAgain;
  };

  it.each([
    ['signed out', signedOut],
    ['connecting', { ...signedOut, connecting: true }],
  ])('are off, and say why, while Drive is %s', (_state, snapshot) => {
    drive.snapshot = snapshot;
    const onDoAgain = showChoices();
    for (const choice of choices) expect(screen.getByTestId(choice)).toBeDisabled();
    for (const why of screen.getAllByTestId('drive-first'))
      expect(why).toHaveTextContent(strings.storage.driveFirst);
    expect(screen.getAllByTestId('drive-first')).toHaveLength(2);
    fireEvent.click(screen.getByTestId('setlists-held-again'));
    expect(onDoAgain).not.toHaveBeenCalled();
    expect(heldEdits.getSnapshot()).toHaveLength(1);
  });

  it('are on once Drive is connected', () => {
    drive.snapshot = connected;
    showChoices();
    for (const choice of choices) expect(screen.getByTestId(choice)).toBeEnabled();
    expect(screen.queryByTestId('drive-first')).toBeNull();
  });

  it('stay on while signed out when the browser’s own store refused the save', () => {
    heldEdits.clear();
    heldEdits.add({
      kind: 'delete',
      list: { id: 'warm', name: 'Warm-ups', pieceIds: [] },
      backend: 'local',
    });
    drive.snapshot = signedOut;
    showChoices('local');
    for (const choice of choices) expect(screen.getByTestId(choice)).toBeEnabled();
    expect(screen.queryByTestId('drive-first')).toBeNull();
  });

  it.each([
    ['the pass for Drive has expired', { ...connected, authExpired: true }],
    ['Drive is connecting and pieces are being copied there', { ...signedOut, connecting: true }],
  ])('are off, whichever store refused the save, while %s', (_state, snapshot) => {
    drive.snapshot = snapshot;
    showChoices('local');
    for (const choice of choices) expect(screen.getByTestId(choice)).toBeDisabled();
  });

  it('say which held change could not be saved after all', async () => {
    drive.snapshot = connected;
    const why = 'Unknown piece(s): gone';
    const list = { id: 'warm', name: 'Warm-ups', pieceIds: [] };
    const left = [{ edit: { kind: 'delete' as const, list }, why }];
    render(<HeldEdits ready onDoAgain={() => Promise.resolve(left)} />);
    fireEvent.click(screen.getByTestId('setlists-held-again'));
    expect(await screen.findByTestId('setlists-held-problem')).toHaveTextContent(
      strings.setlistEdits.notSaved(strings.setlistEdits.remove('Warm-ups'), why),
    );
    expect(screen.getByTestId('setlists-held-again')).toBeEnabled();
  });
});
