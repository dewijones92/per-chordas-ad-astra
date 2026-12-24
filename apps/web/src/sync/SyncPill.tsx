import { useSyncExternalStore } from 'react';
import { useLocation } from 'wouter';
import { api, IS_STATIC_MODE } from '../api/client.ts';
import { CHANGED_PANEL, showPanel } from '../piece/show-panel.ts';
import { heldEdits } from '../setlists/held-edits.ts';
import { staticStorage, type StaticStorageSnapshot } from '../storage/static-backend.ts';
import { strings, tips } from '../strings.ts';
import { useUnsettled } from './changed-elsewhere.ts';
import { describeSync, isTrouble } from './describe.ts';
import { useSaves, useServerSync } from './use-sync.ts';
import './sync.css';

interface PillProps {
  testId: string;
  onlyTrouble: boolean;
}

function ServerSyncPill({ testId, onlyTrouble }: PillProps) {
  const local = useSaves();
  const { status, reachable, authExpired } = useServerSync();
  const label = describeSync(local, status, reachable, authExpired);
  if (onlyTrouble && !isTrouble(label.tone, local.placeError)) return null;
  const isAuth = label.tone === 'auth';
  const canFlush = !isAuth && status !== null && status.phase !== 'clean' && local.inFlight === 0;
  return (
    <button
      type="button"
      className={`sync-pill tone-${label.tone}`}
      title={label.detail}
      data-testid={testId}
      data-tone={label.tone}
      disabled={!isAuth && !canFlush}
      onClick={() => {
        if (isAuth) {
          console.info('dewidebug auth expired reload');
          window.location.reload();
        } else {
          void api.flush('button');
        }
      }}
    >
      <span className="dot" aria-hidden="true" />
      <span>{label.text}</span>
      <span className="visually-hidden">{label.detail}</span>
    </button>
  );
}

function isDriveSignedOut(snap: StaticStorageSnapshot, authExpired: boolean): boolean {
  if (snap.authExpired || authExpired) return true;
  return snap.backend === 'local' && snap.rememberedAccount !== null;
}

function StaticStoragePill({ testId, onlyTrouble }: PillProps) {
  const local = useSaves();
  const snap = useSyncExternalStore(staticStorage.subscribe, staticStorage.getSnapshot);

  const signedOut = isDriveSignedOut(snap, local.authExpired);
  const failed = snap.error !== null || local.lastError !== null;
  if (onlyTrouble && !isTrouble(signedOut ? 'auth' : failed ? 'error' : 'pi', local.placeError))
    return null;

  if (snap.connecting || local.inFlight > 0) {
    const text = snap.connecting ? strings.storage.connecting : strings.sync.saving;
    return (
      <span
        className="sync-pill tone-busy"
        data-testid={testId}
        data-tone="busy"
        title={tips.sync.saving}
      >
        <span className="dot" aria-hidden="true" />
        <span>{text}</span>
      </span>
    );
  }

  if (signedOut) {
    return (
      <button
        type="button"
        className="sync-pill tone-auth"
        data-testid={testId}
        data-tone="auth"
        title={tips.storage.reconnectDrive}
        onClick={() => {
          void staticStorage.connectDrive();
        }}
      >
        <span className="dot" aria-hidden="true" />
        <span>{strings.storage.reconnectDrive}</span>
      </button>
    );
  }

  if (snap.backend === 'drive') {
    const who = snap.account?.email ?? snap.account?.displayName ?? null;
    return (
      <details className="drive-menu" data-testid="drive-menu">
        <summary
          className={`sync-pill ${local.lastError || snap.error ? 'tone-error' : 'tone-github'}`}
          data-testid={testId}
          data-tone={local.lastError || snap.error ? 'error' : 'github'}
          title={local.lastError ?? snap.error ?? snap.notice ?? tips.storage.driveConnected}
        >
          <span className="dot" aria-hidden="true" />
          <span>{strings.storage.driveConnected}</span>
        </summary>
        <div className="drive-popover card stack">
          {who && <p className="small-print">{strings.storage.driveAccount(who)}</p>}
          <p className="muted small-print">{strings.storage.driveFolder}</p>
          {snap.notice && (
            <p className="small-print" data-testid="drive-copied">
              {snap.notice}
            </p>
          )}
          {(local.lastError ?? snap.error) && (
            <p className="error small-print">
              {strings.storage.error(local.lastError ?? snap.error ?? '')}
            </p>
          )}
          <div className="row">
            <button
              type="button"
              className="btn small"
              data-testid="drive-refresh"
              title={tips.storage.refreshDrive}
              onClick={() => {
                staticStorage.refresh();
              }}
            >
              {strings.storage.refreshDrive}
            </button>
            <button
              type="button"
              className="btn small ghost"
              data-testid="drive-disconnect"
              title={tips.storage.disconnectDrive}
              onClick={() => {
                staticStorage.disconnectDrive();
              }}
            >
              {strings.storage.disconnectDrive}
            </button>
          </div>
        </div>
      </details>
    );
  }

  if (snap.driveConfigured) {
    return (
      <button
        type="button"
        className={`sync-pill ${snap.error || local.lastError ? 'tone-error' : 'tone-pi'}`}
        data-testid={testId}
        data-tone={snap.error || local.lastError ? 'error' : 'pi'}
        title={snap.error ?? local.lastError ?? tips.storage.connectDrive}
        onClick={() => {
          void staticStorage.connectDrive();
        }}
      >
        <span className="dot" aria-hidden="true" />
        <span>{strings.storage.connectDrive}</span>
      </button>
    );
  }

  return (
    <span
      className={`sync-pill ${local.lastError ? 'tone-error' : 'tone-pi'}`}
      data-testid={testId}
      data-tone={local.lastError ? 'error' : 'pi'}
      title={local.lastError ?? tips.storage.localOnly}
    >
      <span className="dot" aria-hidden="true" />
      <span>{strings.storage.localOnly}</span>
    </span>
  );
}

function useWhereToSettle(): string | null {
  const unsettled = useUnsettled()[0];
  const held = useSyncExternalStore(heldEdits.subscribe, heldEdits.getSnapshot);
  if (unsettled) return `/piece/${unsettled.pieceId}`;
  return held.length > 0 ? '/' : null;
}

function ChangedElsewherePill({ testId, where }: { testId: string; where: string }) {
  const [, navigate] = useLocation();
  const { lastError } = useSaves();
  const detail = tips.sync.changedElsewhere(lastError ?? '');
  return (
    <button
      type="button"
      className="sync-pill tone-error"
      title={detail}
      data-testid={testId}
      data-tone="error"
      onClick={() => {
        const panel = document.querySelector<HTMLElement>(CHANGED_PANEL);
        console.info('dewidebug changed elsewhere pill pressed', { where, open: panel !== null });
        if (panel) showPanel(panel);
        else navigate(where);
      }}
    >
      <span className="dot" aria-hidden="true" />
      <span>{strings.sync.changedElsewhere}</span>
      <span className="visually-hidden">{detail}</span>
    </button>
  );
}

export function SyncPill({ testId = 'sync-pill', onlyTrouble = false }: Partial<PillProps> = {}) {
  const where = useWhereToSettle();
  const { authExpired } = useSaves();
  const drive = useSyncExternalStore(staticStorage.subscribe, staticStorage.getSnapshot);
  const isDriveFirst = IS_STATIC_MODE && (drive.connecting || isDriveSignedOut(drive, false));
  if (where !== null && !authExpired && !isDriveFirst)
    return <ChangedElsewherePill testId={testId} where={where} />;
  return IS_STATIC_MODE ? (
    <StaticStoragePill testId={testId} onlyTrouble={onlyTrouble} />
  ) : (
    <ServerSyncPill testId={testId} onlyTrouble={onlyTrouble} />
  );
}
