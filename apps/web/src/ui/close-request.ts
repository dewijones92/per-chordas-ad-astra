import { useEffect, useEffectEvent } from 'react';

interface CloseWatcherLike {
  onclose: (() => void) | null;
  destroy: () => void;
}

type WithCloseWatcher = Window & { CloseWatcher?: new () => CloseWatcherLike };

export function useCloseRequest(open: boolean, close: (why: string) => void): void {
  const asked = useEffectEvent(() => {
    close('the back gesture');
  });
  useEffect(() => {
    if (!open) return;
    const { CloseWatcher } = window as unknown as WithCloseWatcher;
    if (!CloseWatcher) return;
    const watcher = new CloseWatcher();
    watcher.onclose = () => {
      asked();
    };
    return () => {
      watcher.onclose = null;
      watcher.destroy();
    };
  }, [open]);
}
