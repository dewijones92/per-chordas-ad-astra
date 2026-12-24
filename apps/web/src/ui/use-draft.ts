import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';

const RETRY_CAP_MS = 30_000;
export const DRAFT_PAUSE_MS = 900;

export function useDraft<T>(
  value: T,
  save: (value: T, keepalive: boolean) => Promise<void>,
  delayMs = DRAFT_PAUSE_MS,
  held = false,
): readonly [T, (next: T) => void, boolean] {
  const [draft, setDraft] = useState(value);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(draft);
  const pending = useRef(false);
  useLayoutEffect(() => {
    latest.current = draft;
  }, [draft]);

  const flush = useEffectEvent((keepalive: boolean) => {
    if (held || !pending.current) return;
    pending.current = false;
    Promise.resolve(save(latest.current, keepalive)).then(
      () => {
        setFailed(false);
        setAttempt(0);
      },
      (error: unknown) => {
        pending.current = true;
        setFailed(true);
        setAttempt((n) => n + 1);
        console.warn('dewidebug draft save failed; keeping the edit to try again', {
          keepalive,
          error: error instanceof Error ? error.message : String(error),
        });
      },
    );
  });

  useEffect(() => {
    if (held || !pending.current) return;
    const wait = Math.min(delayMs * 2 ** attempt, RETRY_CAP_MS);
    const timer = window.setTimeout(() => {
      flush(false);
    }, wait);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draft, delayMs, attempt, held]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush(true);
    };
    const onPageHide = () => {
      flush(true);
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      flush(true);
    };
  }, []);

  const change = (next: T) => {
    pending.current = true;
    setAttempt(0);
    setDraft(next);
  };
  return [draft, change, failed] as const;
}
