import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/client.ts';
import { clampMenuPosition } from '../music/loop-range.ts';
import { strings, tips } from '../strings.ts';
import { useAsync } from '../ui/use-async.ts';
import { BpmChart } from './BpmChart.tsx';
import { bitHistory, spotHistory } from './stats.ts';
import './practice.css';

export type HistoryKind = 'spot' | 'bit';

interface Props {
  pieceId: string;
  historyKey: string;
  kind: HistoryKind;
  name: string;
  target: number | null;
}

const GAP = 6;

function useDismiss(
  popover: RefObject<HTMLElement | null>,
  anchor: RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (popover.current?.contains(target) || anchor.current?.contains(target)) return;
      console.info('dewidebug history closed: a press outside it');
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      console.info('dewidebug history closed: Escape');
      onClose();
    };
    const onResize = () => {
      console.info('dewidebug history closed: the window was resized');
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [popover, anchor, onClose]);
}

function Popover({
  anchor,
  onClose,
  pieceId,
  historyKey,
  kind,
  name,
  target,
}: Props & { anchor: RefObject<HTMLElement | null>; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const loaded = useAsync(
    () =>
      api.listBests(pieceId).then(
        (marks) => {
          console.info('dewidebug history loaded', {
            piece: pieceId,
            key: historyKey,
            kind,
            lines: marks.length,
          });
          return marks;
        },
        (error: unknown) => {
          console.warn('dewidebug history could not load', {
            piece: pieceId,
            key: historyKey,
            error,
          });
          throw error;
        },
      ),
    `history:${pieceId}/${historyKey}`,
  );
  useDismiss(ref, anchor, onClose);

  useLayoutEffect(() => {
    const at = anchor.current?.getBoundingClientRect();
    const box = ref.current?.getBoundingClientRect();
    if (!at || !box) return;
    const below = at.bottom + GAP;
    const fits = below + box.height + GAP <= window.innerHeight;
    const top = fits ? below : at.top - box.height - GAP;
    setPos(
      clampMenuPosition(at.left, top, box.width, box.height, window.innerWidth, window.innerHeight),
    );
  }, [anchor, loaded.data, loaded.loading, loaded.loadError]);

  const history = loaded.data
    ? (kind === 'spot' ? spotHistory : bitHistory)(loaded.data, historyKey)
    : null;

  return createPortal(
    <div
      ref={ref}
      className="tempo-history"
      role="dialog"
      aria-label={tips.history.panel(name)}
      data-testid="history-popover"
      style={{ left: `${String(pos.left)}px`, top: `${String(pos.top)}px` }}
    >
      <div className="tempo-history-head">
        <b>{strings.history.title(name)}</b>
        <button
          type="button"
          className="btn small ghost"
          data-testid="history-close"
          onClick={onClose}
        >
          {strings.session.close}
        </button>
      </div>
      {loaded.loading && (
        <p className="muted" role="status" data-testid="history-status">
          {strings.history.loading}
        </p>
      )}
      {!loaded.loading && loaded.loadError !== null && (
        <div>
          <p className="error" role="alert" data-testid="history-failed">
            {strings.history.failed(loaded.loadError)}
          </p>
          <button
            type="button"
            className="btn small"
            data-testid="history-retry"
            onClick={loaded.reload}
          >
            {strings.common.retry}
          </button>
        </div>
      )}
      {!loaded.loading && history !== null && history.bests === 0 && (
        <p className="muted" data-testid="history-empty">
          {strings.history.empty}
        </p>
      )}
      {!loaded.loading && history !== null && history.bests > 0 && (
        <>
          <p className="muted small-print" data-testid="history-summary">
            {strings.history.summary(history.bests, history.points.length)}
          </p>
          <BpmChart
            points={history.points}
            target={kind === 'spot' ? target : null}
            unit={kind === 'spot' ? 'bpm' : 'percent'}
          />
        </>
      )}
    </div>,
    document.body,
  );
}

export function TempoHistory(props: Props) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="btn small ghost"
        data-testid="history-toggle"
        aria-expanded={open}
        title={tips.history.button(props.name)}
        onClick={() => {
          console.info('dewidebug history toggled', {
            piece: props.pieceId,
            key: props.historyKey,
            kind: props.kind,
            wasOpen: open,
          });
          setOpen(!open);
        }}
      >
        {strings.history.button}
      </button>
      {open && <Popover {...props} anchor={anchor} onClose={close} />}
    </>
  );
}
