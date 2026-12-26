import { useCallback, useEffect, useState } from 'react';
import { useCloseRequest } from '../ui/close-request.ts';
import { SHOW_PANEL } from './show-panel.ts';

export function useToolsSheet(small: boolean) {
  const [wanted, setWanted] = useState(false);
  const open = small && wanted;
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  const [button, setButton] = useState<HTMLElement | null>(null);

  const close = useCallback(
    (why: string) => {
      console.info('dewidebug piece tools closed', { why });
      if (sheet?.contains(document.activeElement)) button?.focus();
      setWanted(false);
    },
    [sheet, button],
  );
  const toggle = useCallback(() => {
    if (open) {
      close('button');
      return;
    }
    console.info('dewidebug piece tools opened');
    setWanted(true);
  }, [open, close]);
  const closeFirst = useCallback((): boolean => {
    if (open) close('Esc');
    return open;
  }, [open, close]);

  useCloseRequest(open, close);
  useEffect(() => {
    if (!sheet) return;
    const onShow = () => {
      setWanted(true);
    };
    sheet.addEventListener(SHOW_PANEL, onShow);
    return () => {
      sheet.removeEventListener(SHOW_PANEL, onShow);
    };
  }, [sheet]);

  return { open, setSheet, setButton, toggle, close, closeFirst };
}
