import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { strings, tips } from '../strings.ts';
import { clampMenuPosition } from './loop-range.ts';

export interface LoopContextMenuProps {
  x: number;
  y: number;
  hasLoop: boolean;
  canSaveHardBit: boolean;
  showFromTo?: boolean;
  onLoopFrom: () => void;
  onLoopTo: () => void;
  onSaveHardBit: () => void;
  onClearLoop: () => void;
  onClose: () => void;
}

export function LoopContextMenu({
  x,
  y,
  hasLoop,
  canSaveHardBit,
  showFromTo = true,
  onLoopFrom,
  onLoopTo,
  onSaveHardBit,
  onClearLoop,
  onClose,
}: LoopContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(() => ({ left: x, top: y }));

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPos(clampMenuPosition(x, y, rect.width, rect.height, window.innerWidth, window.innerHeight));
  }, [x, y, hasLoop, canSaveHardBit]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current?.contains(e.target as Node | null)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Enter' && !menuRef.current?.contains(e.target as Node | null)) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const onDismiss = () => {
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onDismiss, true);
    window.addEventListener('resize', onDismiss);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onDismiss, true);
      window.removeEventListener('resize', onDismiss);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      className="loop-menu"
      aria-label={tips.playAlong.loopMenu}
      data-testid="loop-context-menu"
      style={{ left: `${String(pos.left)}px`, top: `${String(pos.top)}px` }}
    >
      {showFromTo && (
        <>
          <button
            type="button"
            role="menuitem"
            className="loop-menu-item"
            data-testid="loop-menu-from"
            onClick={() => {
              onLoopFrom();
              onClose();
            }}
          >
            {strings.playAlong.loopFromHere}
          </button>
          <button
            type="button"
            role="menuitem"
            className="loop-menu-item"
            data-testid="loop-menu-to"
            onClick={() => {
              onLoopTo();
              onClose();
            }}
          >
            {strings.playAlong.loopToHere}
          </button>
        </>
      )}
      {canSaveHardBit && (
        <button
          type="button"
          role="menuitem"
          className="loop-menu-item"
          data-testid="loop-menu-save-bit"
          onClick={() => {
            onSaveHardBit();
            onClose();
          }}
        >
          {strings.playAlong.saveAsHardBit}
        </button>
      )}
      {hasLoop && (
        <button
          type="button"
          role="menuitem"
          className="loop-menu-item"
          data-testid="loop-menu-clear"
          onClick={() => {
            onClearLoop();
            onClose();
          }}
        >
          {strings.playAlong.clearLoop}
        </button>
      )}
    </div>,
    document.body,
  );
}
