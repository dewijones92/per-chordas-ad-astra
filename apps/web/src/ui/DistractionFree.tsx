import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useRoute } from 'wouter';
import { strings, tips } from '../strings.ts';
import { distractionFree } from './distraction-free.ts';
import { shortcutOf } from './shortcuts.ts';
import './distraction-free.css';

const isOn = (): boolean => distractionFree.getState().on;
const noticesSlot = (): HTMLElement | null => distractionFree.getState().notices;

const holdNotices = (slot: HTMLElement | null): void => {
  distractionFree.setNotices(slot);
};

export function useDistractionFree(): boolean {
  return useSyncExternalStore(distractionFree.subscribe, isOn);
}

export function useDistractionFreeKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const shortcut = shortcutOf(e);
      if (shortcut === 'distractionFree') {
        e.preventDefault();
        if (!e.repeat) distractionFree.toggle('key');
      } else if (shortcut === 'leaveDistractionFree' && isOn()) {
        e.preventDefault();
        distractionFree.leave('Esc');
      }
    };
    const hearLast = () => {
      window.removeEventListener('keydown', onKey);
      window.addEventListener('keydown', onKey);
    };
    window.addEventListener('keydown', hearLast, true);
    return () => {
      window.removeEventListener('keydown', hearLast, true);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
}

export function DistractionFreeEndsOffPiece() {
  const [onPiece] = useRoute('/piece/:id');
  useEffect(() => {
    if (!onPiece) distractionFree.leave('the piece was left');
  }, [onPiece]);
  return null;
}

export function DistractionFreeButton() {
  const on = useDistractionFree();
  return (
    <button
      type="button"
      className={`btn small ${on ? 'coral' : 'teal'}`}
      title={tips.distractionFree.button}
      data-testid="distraction-free-toggle"
      onClick={() => {
        distractionFree.toggle('button');
      }}
    >
      {on ? strings.distractionFree.leave : strings.distractionFree.enter}
    </button>
  );
}

export function DistractionFreeNotices({ children }: { children?: ReactNode }) {
  if (!useDistractionFree()) return null;
  return (
    <div
      ref={holdNotices}
      className="distraction-free-notices"
      data-testid="distraction-free-notices"
    >
      {children}
    </div>
  );
}

export function DistractionFreeNotice({
  children,
  testId,
}: {
  children: ReactNode;
  testId: string;
}) {
  const notices = useSyncExternalStore(distractionFree.subscribe, noticesSlot);
  if (!notices) return null;
  return createPortal(
    <div className="distraction-free-notice" role="status" data-testid={testId}>
      {children}
    </div>,
    notices,
  );
}
