import type { PageTurns, QuarterTurn, ViewMode } from '@pcaa/shared';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  type Dispatch,
  type Ref,
  type SetStateAction,
} from 'react';
import { flushSync } from 'react-dom';
import { itemsOn, type HistoryAction, type History } from '../annotate/history.ts';
import { useTextEditing } from '../annotate/TextEditor.tsx';
import type { ToolState } from '../annotate/tools.ts';
import { openPdf, turnedViewport, type PDFPageProxy } from './pdf.ts';
import { PageView } from './PageView.tsx';
import { gripAt, pinchedZoom, PinchPreview, scrollGripTo, type Grip } from './pinch.ts';
import { TapWatch, tapZone } from './tap.ts';
import { turnTarget } from './turn.ts';
import type { PageBarsMap } from './turn-by-bars.ts';
import { usePinch } from './use-pinch.ts';
import './score.css';
import { distractionFree } from '../ui/distraction-free.ts';
import { ownsKey } from '../ui/shortcuts.ts';
import { strings, units } from '../strings.ts';

export type { ViewMode };

export interface ScorePosition {
  page: number;
  y: number;
}

export interface ScoreViewerHandle {
  turn: (direction: 1 | -1) => void;
  position: () => ScorePosition | null;
  goTo: (position: ScorePosition) => void;
}

interface Props {
  url: string;
  history: History;
  dispatch: (action: HistoryAction) => void;
  tools: ToolState;
  zoom: number;
  mode: ViewMode;
  selected: string | null;
  onSelect: (id: string | null) => void;
  handleRef: Ref<ScoreViewerHandle>;
  initialPosition?: ScorePosition | null;
  readOnly?: boolean;
  fingerDraws?: boolean;
  onZoom?: Dispatch<SetStateAction<number>>;
  onPositionChange?: (position: ScorePosition) => void;
  hidePdfAnnotations?: boolean;
  onPages?: (opened: { url: string; pages: PDFPageProxy[] } | null) => void;
  turns?: PageTurns;
  onTurn?: (page: number) => void;
  pageBars?: { bars: PageBarsMap; onSave: (page: number, bars: number | null) => Promise<void> };
}

const PAGE_GAP = 24;
const UNDER_LAST_PAGE = 8;
const TURN_SETTLE_MS = 700;
const TAPS_OWN = 'button, input, textarea, select, a, label';

interface Room {
  width: number;
  height: number;
  gap: number;
}

function roomIn(el: HTMLElement): Room {
  const style = getComputedStyle(el);
  const side = (padding: string) => Number.parseFloat(padding) || 0;
  const top = side(style.paddingTop);
  return {
    width: el.clientWidth - side(style.paddingLeft) - side(style.paddingRight),
    height: el.clientHeight - top - side(style.paddingBottom) - UNDER_LAST_PAGE,
    gap: top,
  };
}

export function ScoreViewer(props: Props) {
  const { url, history, dispatch, tools, zoom, mode, selected, onSelect, pageBars } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const pendingTurn = useRef<{ top: number; until: number } | null>(null);
  const headingTo = useRef<ScorePosition | null>(null);
  const lastPosition = useRef<ScorePosition | null>(null);
  const placedFor = useRef<number | null>(null);
  const userDriven = useRef(false);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const attachScroller = useCallback((el: HTMLDivElement | null) => {
    scroller.current = el;
    setScrollRoot(el);
  }, []);
  const [opened, setOpened] = useState<{
    url: string;
    pages: PDFPageProxy[] | null;
    error: string | null;
  } | null>(null);
  const [available, setAvailable] = useState<Room>({ width: 800, height: 900, gap: PAGE_GAP });
  const [measured, setMeasured] = useState(false);
  const pageGap = available.gap;
  const pinching = useRef<{ preview: PinchPreview; grip: Grip } | null>(null);
  const placedByPinch = useRef(false);
  const [taps] = useState(() => new TapWatch());
  const textEditing = useTextEditing(dispatch, tools);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | null = null;
    openPdf(url).then(
      ({ doc, pages: loaded }) => {
        destroy = () => {
          void doc.loadingTask.destroy();
          console.info('dewidebug pdf closed', { url, pages: loaded.length });
        };
        if (cancelled) {
          destroy();
          return;
        }
        setOpened({ url, pages: loaded, error: null });
      },
      (e: unknown) => {
        if (!cancelled)
          setOpened({ url, pages: null, error: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [url]);
  const pages = opened?.url === url ? opened.pages : null;
  const { onPages } = props;
  useEffect(() => {
    onPages?.(pages ? { url, pages } : null);
  }, [onPages, url, pages]);
  const error = opened?.url === url ? opened.error : null;

  const turnOf = (number: number): QuarterTurn => props.turns?.[String(number)] ?? 0;
  const shownSize = (page: PDFPageProxy, number: number) => turnedViewport(page, turnOf(number), 1);
  const firstPage = pages?.[0] ? shownSize(pages[0], 1) : undefined;
  const aspect = firstPage ? firstPage.height / firstPage.width : Math.SQRT2;
  const fitted =
    mode === 'width'
      ? Math.min(available.width, 1100)
      : mode === 'spread'
        ? Math.min((available.width - pageGap) / 2, available.height / aspect)
        : Math.min(available.width, available.height / aspect);
  const cssWidth = Math.max(200, Math.round(fitted * zoom));

  const pageElements = (): HTMLElement[] =>
    scroller.current ? [...scroller.current.querySelectorAll<HTMLElement>('.page')] : [];

  const turnInFlight = (): number | null => {
    const pending = pendingTurn.current;
    return pending !== null && performance.now() < pending.until ? pending.top : null;
  };

  const positionOf = (from = scroller.current?.scrollTop ?? 0): ScorePosition | null => {
    const el = scroller.current;
    if (!el || !pages) return null;
    const atBottom = from >= el.scrollHeight - el.clientHeight - 2;
    const top = from + (atBottom ? el.clientHeight / 2 : pageGap);
    const elements = pageElements();
    const current = [...elements].reverse().find((p) => p.offsetTop <= top) ?? elements[0];
    if (!current) return null;
    const number = Number(current.dataset['page']);
    const page = pages[number - 1];
    if (!page) return null;
    const scale = cssWidth / shownSize(page, number).width;
    const anchor = from + pageGap;
    return { page: number, y: Math.max(0, Math.round((anchor - current.offsetTop) / scale)) };
  };

  const topOf = ({ page, y }: ScorePosition): number | null => {
    const el = scroller.current;
    const target = pageElements().find((p) => Number(p.dataset['page']) === page);
    const proxy = pages?.[page - 1];
    if (!el || !target || !proxy) return null;
    const scale = cssWidth / shownSize(proxy, page).width;
    const top = target.offsetTop + y * scale - pageGap;
    return Math.max(0, Math.min(el.scrollHeight - el.clientHeight, top));
  };

  const scrollToPosition = (position: ScorePosition, behavior: ScrollBehavior): boolean => {
    const top = topOf(position);
    if (top === null) return false;
    scroller.current?.scrollTo({ top, behavior });
    return true;
  };

  const headFor = (position: ScorePosition | null, top: number | null) => {
    const el = scroller.current;
    if (!el || top === null) return;
    const moves = Math.abs(top - el.scrollTop) >= 1;
    if (moves || headingTo.current !== null) headingTo.current = position;
  };

  const turn = (direction: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    const rows = pageElements().map((p) => ({ top: p.offsetTop, height: p.offsetHeight }));
    const pendingTop = turnInFlight();
    const inFlight = pendingTop !== null;
    const from = pendingTop ?? el.scrollTop;
    const view = { top: from, height: el.clientHeight, scrollHeight: el.scrollHeight };
    const top = turnTarget(rows, view, direction, pageGap);
    pendingTurn.current = { top, until: performance.now() + TURN_SETTLE_MS };
    headFor(positionOf(top), top);
    userDriven.current = true;
    console.info('dewidebug score turn', { direction, from, to: top, inFlight, mode });
    el.scrollTo({ top, behavior: 'smooth' });
  };

  useImperativeHandle(props.handleRef, () => ({
    turn,
    position: () => positionOf(),
    goTo({ page, y }) {
      userDriven.current = true;
      headFor({ page, y }, topOf({ page, y }));
      scrollToPosition({ page, y }, 'smooth');
    },
  }));

  const restoreTo = useEffectEvent(() => {
    placedFor.current = cssWidth;
    if (placedByPinch.current) {
      placedByPinch.current = false;
      const position = positionOf();
      if (!position) return;
      lastPosition.current = position;
      props.onPositionChange?.(position);
      return;
    }
    const target = lastPosition.current ?? props.initialPosition ?? null;
    if (!target) return;
    userDriven.current = false;
    const done = scrollToPosition(target, 'instant');
    console.info('dewidebug score restore position', { target, done, cssWidth, mode });
  });
  const report = useEffectEvent(() => {
    if (placedFor.current !== cssWidth) return;
    const position = positionOf();
    if (!position) return;
    headingTo.current = null;
    const previous = lastPosition.current;
    lastPosition.current = position;
    if (!userDriven.current) return;
    if (previous?.page === position.page && Math.abs(previous.y - position.y) < 2) return;
    props.onPositionChange?.(position);
  });

  const arriveBeforeResize = useEffectEvent(() => {
    const position = headingTo.current;
    pendingTurn.current = null;
    headingTo.current = null;
    if (!position) return;
    console.info('dewidebug score resized before the new place was noted', position);
    lastPosition.current = position;
    props.onPositionChange?.(position);
  });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      arriveBeforeResize();
      setAvailable(roomIn(el));
      setMeasured(true);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  const ready = pages !== null && measured;
  useEffect(() => {
    if (!ready) return;
    const frame = requestAnimationFrame(() => {
      restoreTo();
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [ready, cssWidth]);

  useEffect(() => {
    const el = scroller.current;
    if (!el || !ready) return;
    let timer: number | undefined;
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        report();
      }, 300);
    };
    const onIntent = () => {
      userDriven.current = true;
    };
    const intents = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const;
    el.addEventListener('scroll', onScroll, { passive: true });
    for (const name of intents) el.addEventListener(name, onIntent, { passive: true });
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('scroll', onScroll);
      for (const name of intents) el.removeEventListener(name, onIntent);
    };
  }, [ready]);

  usePinch(scrollRoot, 'score', {
    begin(middle) {
      const el = scroller.current;
      const elements = pageElements();
      const grip = gripAt(elements, middle);
      if (!el || !grip || !props.onZoom) return false;
      taps.drop();
      pinching.current = { preview: new PinchPreview(el, elements, middle), grip };
      return true;
    },
    move(middle, ratio) {
      pinching.current?.preview.show(middle, pinchedZoom(zoom, ratio) / zoom);
    },
    end(middle, ratio) {
      const el = scroller.current;
      const pinched = pinching.current;
      pinching.current = null;
      if (!el || !pinched) return;
      const { preview, grip } = pinched;
      const before = grip.el.style.width;
      flushSync(() => {
        props.onZoom?.(pinchedZoom(zoom, ratio));
      });
      preview.clear();
      userDriven.current = true;
      placedByPinch.current = grip.el.style.width !== before;
      scrollGripTo(el, grip, middle);
    },
  });

  const onTap = (x: number) => {
    const box = scroller.current?.getBoundingClientRect();
    if (!box) return;
    const zone = tapZone(x - box.left, box.width);
    console.info('dewidebug score tapped', { zone });
    if (zone === 'middle') distractionFree.tapped();
    else turn(zone === 'next' ? 1 : -1);
  };

  if (error)
    return (
      <div className="score-message error">
        {strings.score.openFailed} {units.message(error)}
      </div>
    );

  return (
    <div
      className={`score-scroller mode-${mode}`}
      ref={attachScroller}
      data-testid="score-scroller"
      data-mode={mode}
      onPointerDown={(e) => {
        const onControl = e.target instanceof Element && e.target.closest(TAPS_OWN) !== null;
        if (props.fingerDraws || onControl || ownsKey(document.activeElement, 'a')) taps.drop();
        else taps.press(e);
      }}
      onPointerUp={(e) => {
        const at = taps.release(e);
        if (at) onTap(at.x);
      }}
      onPointerCancel={() => {
        taps.drop();
      }}
    >
      {!pages && <div className="score-message">{strings.score.opening}</div>}
      {pages?.map((page, index) => {
        const number = index + 1;
        const scale = cssWidth / shownSize(page, number).width;
        return (
          <PageView
            key={number}
            page={page}
            number={number}
            cssWidth={cssWidth}
            items={itemsOn(history.present, number)}
            tools={tools}
            dispatch={dispatch}
            selected={selected}
            onSelect={onSelect}
            readOnly={props.readOnly ?? false}
            fingerDraws={props.fingerDraws ?? false}
            hidePdfAnnotations={props.hidePdfAnnotations ?? false}
            scrollRoot={scrollRoot}
            onEditText={textEditing.start}
            turn={turnOf(number)}
            {...(props.onTurn ? { onTurn: props.onTurn } : {})}
            {...(pageBars
              ? {
                  bars: {
                    value: pageBars.bars[String(number)] ?? null,
                    onSave: (bars: number | null) => pageBars.onSave(number, bars),
                  },
                }
              : {})}
          >
            {textEditing.editor(number, (x, y) => ({ left: x * scale, top: y * scale }), scale)}
          </PageView>
        );
      })}
    </div>
  );
}
