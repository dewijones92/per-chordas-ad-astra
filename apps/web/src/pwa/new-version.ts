let ready = false;
const watchers = new Set<() => void>();

export function newerBuild(message: unknown, running: string): boolean {
  if (typeof message !== 'object' || message === null) return false;
  const { kind, entry } = message as { kind?: unknown; entry?: unknown };
  return kind === 'build-ready' && typeof entry === 'string' && !running.endsWith(entry);
}

export function announceNewVersion(): void {
  if (ready) return;
  ready = true;
  console.info('dewidebug a newer build is ready; waiting for the person to reload');
  for (const watcher of watchers) watcher();
}

export const newVersionReady = (): boolean => ready;

export function watchNewVersion(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}
