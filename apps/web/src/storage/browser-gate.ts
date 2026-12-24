import { PASSTHROUGH_GATE, type RepoGateLike } from '@pcaa/shared';

export type TabLocks = Pick<LockManager, 'request'>;

const LOCAL_STORE_LOCK = 'pcaa.local-store';

function tabLocks(): TabLocks | undefined {
  return typeof navigator === 'undefined'
    ? undefined
    : (navigator as { locks?: LockManager }).locks;
}

export function browserGate(locks: TabLocks | undefined = tabLocks()): RepoGateLike {
  if (!locks) {
    console.info('dewidebug browser store has no lock between tabs in this browser');
    return PASSTHROUGH_GATE;
  }
  return {
    write: <T>(fn: () => Promise<T>) =>
      new Promise<T>((resolve, reject) => {
        locks.request(LOCAL_STORE_LOCK, () => fn().then(resolve, reject)).catch(reject);
      }),
  };
}
