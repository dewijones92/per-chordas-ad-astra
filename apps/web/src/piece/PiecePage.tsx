import { LearnKeyToggle, useLearnKey } from '../music/LearnKeyToggle.tsx';
import { startInLearnKey } from '../music/learn-key.ts';
import {
  allFolders,
  kindOfFile,
  newId,
  PIECE_VIEWS,
  VIEW_MODES,
  type BookmarkMark,
  type PieceView,
  type Piece,
  type PiecePatch,
  type NewPracticeSession,
  type PracticeSession,
  type TransposeFile,
} from '@pcaa/shared';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useSearch } from 'wouter';
import { SyncPill } from '../sync/SyncPill.tsx';
import { api, ApiError, IS_STATIC_MODE, removalReads, useFileUrl } from '../api/client.ts';
import { Toolbar } from '../annotate/Toolbar.tsx';
import { DrawingStatus, DrawingStatusSlot } from '../annotate/DrawingStatus.tsx';
import { shortcutOf } from '../ui/shortcuts.ts';
import { claimDrawing, useDrawing } from '../annotate/use-drawing.ts';
import { useRememberedZoom } from '../score/use-remembered-zoom.ts';
import { useWheelZoom } from '../score/use-wheel-zoom.ts';
import { ZoomControl } from '../score/ZoomControl.tsx';
import { useAnnotations } from '../annotate/use-annotations.ts';
import { usePdfMarks } from '../annotate/use-pdf-marks.ts';
import { Looper } from '../looper/Looper.tsx';
import { folderHref } from '../library/folder-route.ts';
import { MetronomePanel } from '../metronome/MetronomePanel.tsx';
import { MiniMetronome } from '../metronome/MiniMetronome.tsx';
import { PlayAlong } from '../music/PlayAlong.tsx';
import { StutterLine } from '../music/StutterLine.tsx';
import { PlayAlongPractice } from '../music/practice-session.ts';
import { useMetronome, useSpaceForMetronome } from '../metronome/MetronomeProvider.tsx';
import { BpmChart } from '../practice/BpmChart.tsx';
import { PracticeTimer } from '../practice/PracticeTimer.tsx';
import { useSessionBridge } from '../practice/session-bridge.ts';
import { SessionCard } from '../practice/TimedSession.tsx';
import { bestBpmByDay } from '../practice/stats.ts';
import { formatMinutes } from '../practice/timer.ts';
import { RecordProblem } from '../problem/RecordProblem.tsx';
import type { PDFPageProxy } from '../score/pdf.ts';
import { ScoreViewer, type ScoreViewerHandle, type ViewMode } from '../score/ScoreViewer.tsx';
import { TurnByBarsRun, type PageBarsMap } from '../score/turn-by-bars.ts';
import { useTurnByBars } from '../score/use-turn-by-bars.ts';
import { stepZoom, zoomKeyOf } from '../score/zoom.ts';
import {
  forgetDeadPiece,
  forgetPieceOnceLeft,
  pullResume,
  readResume,
  rememberOpened,
  rememberPieceView,
  rememberPieceScore,
  savedPieceView,
  rememberScore,
  rememberScoreFocus,
  rememberTurnByBars,
  rememberViewMode,
  savedScoreFocus,
  savedTurnByBars,
  savedViewMode,
  scoreKey,
  takeResumedTo,
} from '../resume/resume.ts';
import { useAccept, type Picked } from '../ui/accept.ts';
import { changedElsewhereStore } from '../sync/changed-elsewhere.ts';
import { membershipStatusText, useSetlistMembership } from '../setlists/membership.ts';
import {
  DistractionFreeButton,
  DistractionFreeNotices,
  useDistractionFree,
  useDistractionFreeKeys,
} from '../ui/DistractionFree.tsx';
import { useLayout, useSmallScreen, useTouch } from '../ui/layout.ts';
import { MovableSlot, useMovableHost } from '../ui/Movable.tsx';
import { useStayAwake } from '../ui/stay-awake.ts';
import { useAsync } from '../ui/use-async.ts';
import './piece.css';
import { OriginalKeyField } from './OriginalKeyField.tsx';
import { ChooseVersion } from './ChooseVersion.tsx';
import {
  AboutField,
  FolderField,
  NotesEditor,
  TagsField,
  TargetTempoField,
} from './DraftFields.tsx';
import { KeptDrafts } from './KeptDrafts.tsx';
import { NextTimeNotes } from './NextTimeNotes.tsx';
import { PieceAbout } from './PieceAbout.tsx';
import { SourceLine } from './SourceLine.tsx';
import {
  BOOKMARK_IDLE,
  bookmarkStatusText,
  type BookmarkAction,
  type BookmarkStatus,
} from './bookmark-status.ts';
import { readRemovalFacts, REMOVAL_IDLE, runRemoval, type RemovalStatus } from './file-removal.ts';
import { holdsSpotData, spotLinkOf } from './hard-spots.ts';
import { hasChoice, pieceHref, versionsHref } from './piece-href.ts';
import { shownView, viewToKeep } from './piece-view.ts';
import { SpotControls } from './SpotControls.tsx';
import { TurnByBarsControl } from './TurnByBarsControl.tsx';
import { useToolsSheet } from './use-tools-sheet.ts';
import { VersionCards } from './VersionCards.tsx';
import { fileIcons, names, strings, tips, units } from '../strings.ts';

const KEEPS_HISTORY = !IS_STATIC_MODE;

function Section({
  title,
  children,
  open = true,
  testId,
  onOpened,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
  testId?: string;
  onOpened?: () => void;
}) {
  return (
    <details
      className="dock-section"
      open={open}
      data-testid={testId}
      onToggle={(e) => {
        if (e.currentTarget.open) onOpened?.();
      }}
    >
      <summary>
        <h3>{title}</h3>
      </summary>
      <div className="dock-body">{children}</div>
    </details>
  );
}

function FocusBody({ on }: { on: boolean }) {
  useEffect(() => {
    document.body.classList.toggle('notes-focus', on);
    console.info('dewidebug piece notes focus', { on });
    return () => {
      document.body.classList.remove('notes-focus');
    };
  }, [on]);
  return null;
}

const NO_BARS: PageBarsMap = {};
const TOOLS_ID = 'piece-tools';

function ScoreArea({
  piece,
  file,
  onPiece,
  openSpot,
  onSpotOpened,
  focus,
  onFocus,
  turnRun,
  turnOn,
  viewSlot,
}: {
  piece: Piece;
  file: string;
  onPiece: (next: Piece) => void;
  openSpot: string | null;
  onSpotOpened: () => void;
  focus: boolean | null;
  onFocus: (on: boolean) => void;
  turnRun: TurnByBarsRun;
  turnOn: boolean;
  viewSlot: HTMLElement | null;
}) {
  const { history, dispatch, load, error, reload, adopt, turns, turnPage } = useAnnotations(
    piece.id,
    file,
  );
  const scoreUrl = useFileUrl(piece.id, file);
  const [opened, setOpened] = useState<{ url: string; pages: PDFPageProxy[] } | null>(null);
  const pdfMarks = usePdfMarks({
    pieceId: piece.id,
    file,
    pages: scoreUrl !== null && opened?.url === scoreUrl ? opened.pages : null,
    load,
    doc: history.present,
    adopt,
  });
  const { tools, selected, setSelected, toolbar } = useDrawing('score', history, dispatch);
  const spot = scoreKey(piece.id, file);
  const [zoom, setZoom] = useRememberedZoom(spot);
  const layout = useLayout();
  const small = useSmallScreen();
  const touch = useTouch();
  const [fingerDraws, setFingerDraws] = useState(false);
  const [savedMode, setSavedMode] = useState<ViewMode>(savedViewMode);
  const [phoneMode, setPhoneMode] = useState<ViewMode>('width');
  const mode = layout === 'phone' ? phoneMode : savedMode;
  const chooseMode = (next: ViewMode) => {
    if (layout === 'phone') {
      setPhoneMode(next);
      return;
    }
    setSavedMode(next);
    rememberViewMode(next);
  };
  const chooseFingerDraws = (on: boolean) => {
    console.info('dewidebug score finger drawing', { on });
    setFingerDraws(on);
  };
  const [initialPosition] = useState(() => {
    const linked = openSpot === null ? undefined : piece.bookmarks.find((b) => b.id === openSpot);
    const target = linked?.score === file ? { page: linked.page, y: linked.y } : null;
    console.info('dewidebug score opening', {
      id: piece.id,
      file,
      linkedSpot: openSpot,
      found: linked?.name ?? null,
      onThisScore: target !== null,
    });
    return target ?? readResume().scores[spot] ?? null;
  });
  const viewer = useRef<ScoreViewerHandle>(null);
  const metronome = useMetronome();
  useSpaceForMetronome();
  const pageBars = piece.pageBars?.[file] ?? NO_BARS;
  useTurnByBars(turnRun, {
    enabled: turnOn,
    pageBars,
    pageCount: opened?.url === scoreUrl ? opened.pages.length : 0,
    viewer,
  });
  const savePageBars = async (page: number, bars: number | null): Promise<void> => {
    onPiece(await api.putPageBars(piece.id, file, page, bars));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const zoomKey = zoomKeyOf(e);
      if (zoomKey) {
        e.preventDefault();
        setZoom((from) => {
          const to = zoomKey === 'reset' ? 1 : stepZoom(from, zoomKey === 'in' ? 1 : -1);
          console.info('dewidebug score zoom by key', { key: e.key, action: zoomKey, from, to });
          return to;
        });
        return;
      }
      const shortcut = shortcutOf(e);
      if (shortcut === 'nextPage') {
        e.preventDefault();
        viewer.current?.turn(1);
      } else if (shortcut === 'previousPage') {
        e.preventDefault();
        viewer.current?.turn(-1);
      } else if (shortcut === 'tempoUp') {
        metronome.setBpm(metronome.settings.bpm + 1);
      } else if (shortcut === 'tempoDown') {
        metronome.setBpm(metronome.settings.bpm - 1);
      } else if (shortcut === 'toggleCompact' && focus !== null) {
        if (e.repeat) return;
        onFocus(!focus);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [metronome, setZoom, focus, onFocus]);

  useWheelZoom(window, setZoom, 'score');

  useEffect(() => {
    if (openSpot === null) return;
    onSpotOpened();
  }, [openSpot, onSpotOpened]);

  const viewModes = (
    <span className="view-modes" role="group" aria-label={tips.piece.layoutGroup}>
      {VIEW_MODES.filter((view) => layout !== 'phone' || view !== 'spread').map((view) => (
        <button
          key={view}
          type="button"
          className="btn small"
          aria-pressed={mode === view}
          title={tips.piece.layouts[view]}
          data-view={view}
          onClick={() => {
            chooseMode(view);
          }}
        >
          {strings.piece.layouts[view]}
        </button>
      ))}
      {focus !== null && (
        <button
          type="button"
          className="btn small ghost"
          aria-pressed={focus}
          title={tips.piece.scoreCompact}
          data-testid="score-compact"
          onClick={() => {
            onFocus(!focus);
          }}
        >
          {focus ? strings.playAlong.moreControls : strings.playAlong.fewerControls}
        </button>
      )}
    </span>
  );
  const drawToggle = (small || touch) && (
    <button
      type="button"
      className="btn small ghost"
      aria-pressed={fingerDraws}
      title={tips.piece.fingerDraws}
      data-testid="score-draw"
      onClick={() => {
        chooseFingerDraws(!fingerDraws);
      }}
    >
      {strings.notation.draw}
    </button>
  );
  const drawDone = (
    <button
      type="button"
      className="btn small primary"
      data-testid="score-draw-done"
      onClick={() => {
        chooseFingerDraws(false);
      }}
    >
      {strings.common.done}
    </button>
  );

  return (
    <div
      className="score-area"
      onPointerDownCapture={() => {
        claimDrawing('score');
      }}
    >
      {small &&
        viewSlot &&
        createPortal(
          <>
            {!fingerDraws && <ZoomControl zoom={zoom} onZoom={setZoom} />}
            {viewModes}
          </>,
          viewSlot,
        )}
      <div className="distraction-free-top">
        {(!small || fingerDraws) && (
          <Toolbar
            {...toolbar}
            zoom={zoom}
            onZoom={setZoom}
            extra={
              small ? (
                drawDone
              ) : (
                <>
                  {viewModes}
                  {drawToggle}
                </>
              )
            }
          />
        )}
        <DrawingStatusSlot>
          <DrawingStatus load={load} error={error} reload={reload} />
        </DrawingStatusSlot>
      </div>
      <div className="score-frame" data-pdf-marks={pdfMarks.importing ? 'checking' : 'checked'}>
        {scoreUrl === null ? (
          <p className="muted">{strings.score.opening}</p>
        ) : (
          <ScoreViewer
            readOnly={load !== 'ready'}
            fingerDraws={fingerDraws}
            onZoom={setZoom}
            hidePdfAnnotations={pdfMarks.hidePdfAnnotations}
            turns={turns}
            {...(load === 'ready' ? { onTurn: turnPage } : {})}
            {...(turnOn ? { pageBars: { bars: pageBars, onSave: savePageBars } } : {})}
            onPages={setOpened}
            url={scoreUrl}
            history={history}
            dispatch={dispatch}
            tools={tools}
            zoom={zoom}
            mode={mode}
            selected={selected}
            onSelect={setSelected}
            handleRef={viewer}
            initialPosition={initialPosition}
            onPositionChange={(position) => {
              rememberScore(scoreKey(piece.id, file), position);
            }}
          />
        )}
      </div>
      <JumpTargets
        lead={small && drawToggle}
        piece={piece}
        file={file}
        tempo={metronome.settings.bpm}
        onPiece={onPiece}
        onJump={(p) => viewer.current?.goTo(p)}
        getPosition={() => viewer.current?.position() ?? null}
      />
    </div>
  );
}

function PieceFileLink({ pieceId, file, name }: { pieceId: string; file: string; name: string }) {
  const url = useFileUrl(pieceId, file);
  if (url === null) return <span>{name}</span>;
  return (
    <a href={url} download={file} target="_blank" rel="noreferrer">
      {name}
    </a>
  );
}

function RemoveFileButton({
  current,
  file,
  name,
  onRemoved,
}: {
  current: Piece;
  file: string;
  name: string;
  onRemoved: (next: Piece) => void;
}) {
  const [status, setStatus] = useState<RemovalStatus>(REMOVAL_IDLE);
  const ask = async (): Promise<string> =>
    strings.piece.removeConfirm(
      name,
      await readRemovalFacts(removalReads, current.id, file),
      KEEPS_HISTORY,
    );
  const busy = status.kind === 'checking' || status.kind === 'removing';
  return (
    <>
      <button
        type="button"
        className="btn small ghost"
        aria-label={tips.piece.remove(name)}
        disabled={busy}
        onClick={() => {
          void runRemoval({
            file,
            ask,
            confirm: (question) => window.confirm(question),
            remove: () => api.removeFile(current.id, file),
            report: setStatus,
          }).then((next) => {
            if (next) onRemoved(next);
          });
        }}
      >
        {busy ? strings.piece.removeChecking : '✕'}
      </button>
      {status.kind === 'failed' && (
        <span className="error" role="status" data-testid="file-remove-error">
          {strings.piece.removeFileFailed(name, status.why)}
        </span>
      )}
    </>
  );
}

function BookmarkButton({
  file,
  onAdd,
  getPosition,
}: {
  file: string;
  onAdd: (mark: BookmarkMark) => void;
  getPosition: () => { page: number; y: number } | null;
}) {
  return (
    <button
      type="button"
      className="btn small sun"
      data-testid="add-bookmark"
      title={tips.piece.bookmark}
      onClick={() => {
        const position = getPosition();
        if (!position) return;
        const name = window.prompt(strings.piece.bookmarkPrompt, units.bookmarkName(position.page));
        if (!name?.trim()) return;
        onAdd({
          id: newId(),
          name: name.trim(),
          score: file as BookmarkMark['score'],
          ...position,
        });
      }}
    >
      {strings.piece.bookmark}
    </button>
  );
}

function JumpTargets({
  lead,
  piece,
  file,
  tempo,
  onPiece,
  onJump,
  getPosition,
}: {
  lead: ReactNode;
  piece: Piece;
  file: string;
  tempo: number;
  onPiece: (next: Piece) => void;
  onJump: (p: { page: number; y: number }) => void;
  getPosition: () => { page: number; y: number } | null;
}) {
  const marks = piece.bookmarks.filter((b) => b.score === file);
  const [status, setStatus] = useState<BookmarkStatus>(BOOKMARK_IDLE);
  const save = (
    action: BookmarkAction,
    name: string,
    bookmark: string,
    work: () => Promise<Piece>,
  ) => {
    console.info('dewidebug bookmark saving', { piece: piece.id, action, bookmark });
    setStatus({ kind: 'saving', action, name });
    work().then(
      (next) => {
        console.info('dewidebug bookmark saved', {
          piece: piece.id,
          action,
          bookmark,
          bookmarks: next.bookmarks.length,
        });
        onPiece(next);
        setStatus({ kind: 'done', action, name });
      },
      (error: unknown) => {
        const why = error instanceof Error ? error.message : String(error);
        console.warn('dewidebug bookmark save failed', { piece: piece.id, action, bookmark, why });
        setStatus({ kind: 'failed', action, name, why });
      },
    );
  };
  const statusText = bookmarkStatusText(status);
  return (
    <div
      className="jump-bar row distraction-free-part"
      aria-label={tips.piece.bookmarks}
      data-testid="jump-bar"
    >
      {lead}
      <BookmarkButton
        file={file}
        onAdd={(mark) => {
          save('add', mark.name, mark.id, () => api.addBookmark(piece.id, mark));
        }}
        getPosition={getPosition}
      />
      {marks.length > 0 && <span className="muted">{strings.piece.jumpTo}</span>}
      {marks.map((b) => (
        <span key={b.id} className="jump">
          <SpotControls
            piece={piece}
            mark={b}
            tempo={tempo}
            onJump={() => {
              onJump(b);
            }}
            onPiece={onPiece}
          />
          <button
            type="button"
            className="btn small ghost"
            aria-label={tips.piece.deleteBookmark(b.name)}
            onClick={() => {
              if (
                holdsSpotData(b) &&
                !window.confirm(strings.piece.deleteSpotConfirm(b.name, KEEPS_HISTORY))
              ) {
                console.info('dewidebug bookmark delete cancelled: it is a hard spot', {
                  piece: piece.id,
                  bookmark: b.id,
                });
                return;
              }
              save('remove', b.name, b.id, () => api.deleteBookmark(piece.id, b.id));
            }}
          >
            ✕
          </button>
        </span>
      ))}
      {statusText !== null && (
        <span
          className={status.kind === 'failed' ? 'error' : 'muted'}
          role="status"
          data-testid="bookmark-status"
        >
          {statusText}
        </span>
      )}
    </div>
  );
}

function UploadButton({
  label,
  picks,
  onFile,
  testId,
}: {
  label: string;
  picks: Picked;
  onFile: (f: File) => Promise<void>;
  testId: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const accept = useAccept(picks);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        data-testid={testId}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setBusy(true);
          setError(null);
          onFile(f)
            .catch((err: unknown) => {
              setError(err instanceof Error ? err.message : String(err));
            })
            .finally(() => {
              setBusy(false);
            });
        }}
      />
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy ? strings.piece.uploading : label}
      </button>
      {error && <span className="error">{units.message(error)}</span>}
    </>
  );
}

export function PiecePage({ id, versions = false }: { id: string; versions?: boolean }) {
  const [, navigate] = useLocation();
  const piece = useAsync(
    () =>
      api.getPiece(id).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) {
          const resumed = takeResumedTo(versions ? versionsHref(id) : pieceHref(id));
          console.info('dewidebug piece is gone; forgetting its place', { id, resumed });
          void forgetDeadPiece(id);
          if (resumed) navigate('/', { replace: true });
        }
        throw error instanceof Error ? error : new Error(String(error));
      }),
    `piece:${id}`,
  );
  const [learnKey, setLearnKey] = useLearnKey();
  const freshResume = useAsync(() => pullResume(800), `resume:${id}`);
  const sessions = useAsync(() => api.listSessions(id), `sessions:${id}`);
  const [tagsOpened, setTagsOpened] = useState(false);
  const library = useAsync<Piece[]>(
    () => (tagsOpened ? api.listPieces() : Promise.resolve([])),
    `folders:${String(tagsOpened)}`,
  );
  const setlists = useAsync(() => api.getSetlists(), 'setlists');
  const membership = useSetlistMembership(setlists);
  const [chosenScore, setChosenScore] = useState<string | null>(null);
  const [chosenView, setChosenView] = useState<{ mode: PieceView; file: string | null } | null>(
    null,
  );
  const setScoreFile = useCallback(
    (file: string) => {
      setChosenScore(file);
      rememberPieceScore(id, file);
    },
    [id],
  );
  const search = useSearch();
  const [playBarSlot, setPlayBarSlot] = useState<HTMLDivElement | null>(null);
  const [playAlongFocus, setPlayAlongFocus] = useState(false);
  const [stutters, setStutters] = useState(0);
  const [scoreFocus, setScoreFocus] = useState(savedScoreFocus);
  const distractionFree = useDistractionFree();
  const layout = useLayout();
  const small = useSmallScreen();
  const {
    open: toolsOpen,
    setSheet,
    setButton: setToolsButton,
    toggle: toggleTools,
    close: closeTools,
    closeFirst,
  } = useToolsSheet(small);
  useDistractionFreeKeys(closeFirst);
  const [viewSlot, setViewSlot] = useState<HTMLDivElement | null>(null);
  const [essentialsSlot, setEssentialsSlot] = useState<HTMLDivElement | null>(null);
  const headExtras = useMovableHost();
  const chooseScoreFocus = useCallback((on: boolean) => {
    console.info('dewidebug piece score fewer controls', { on });
    setScoreFocus(on);
    rememberScoreFocus(on);
  }, []);
  const [turnRun] = useState(() => new TurnByBarsRun());
  const [turnChoice, setTurnChoice] = useState<boolean | null>(null);
  const turnOn = turnChoice ?? (freshResume.loading ? false : savedTurnByBars(id));
  const chooseTurn = useCallback(
    (on: boolean) => {
      console.info('dewidebug piece turn by bars', { id, on });
      setTurnChoice(on);
      rememberTurnByBars(id, on);
    },
    [id],
  );
  const [linkedBit, setLinkedBit] = useState(() => {
    const params = new URLSearchParams(search);
    const bit = params.get('bit');
    const file = params.get('file');
    return bit && file ? { bit, file } : null;
  });
  const [linkedSpot, setLinkedSpot] = useState(() => spotLinkOf(search));
  const spotOpened = useCallback(() => {
    if (!linkedSpot) return;
    const musicFile = savedPieceView(id)?.file ?? null;
    console.info('dewidebug piece opened on a hard spot; keeping the score view', {
      id,
      spot: linkedSpot.spot,
      file: linkedSpot.file,
    });
    setScoreFile(linkedSpot.file);
    setChosenView({ mode: 'score', file: musicFile });
    rememberPieceView(id, 'score', musicFile);
    setLinkedSpot(null);
    navigate(`/piece/${id}`, { replace: true });
  }, [id, linkedSpot, navigate, setScoreFile]);
  const metronome = useMetronome();
  const sessionBridge = useSessionBridge();
  const [playAlongPractice] = useState(() => new PlayAlongPractice());
  const { setData: setSessionsData } = sessions;
  const recordPlayAlongSession = useCallback(
    (session: NewPracticeSession, keepalive = false) => {
      console.info('dewidebug play-along practice logged', session);
      api.addSession(session, keepalive).then(
        (saved) => {
          if (!keepalive) setSessionsData((list) => [...(list ?? []), saved]);
        },
        (error: unknown) => {
          console.warn('dewidebug play-along practice log failed; keeping it to send again', {
            error: String(error),
            durationSec: session.durationSec,
          });
          playAlongPractice.restore(session);
        },
      );
    },
    [setSessionsData, playAlongPractice],
  );
  useEffect(() => {
    const sendUnsent = (keepalive: boolean) => {
      if (!playAlongPractice.hasUnsent()) return;
      for (const session of playAlongPractice.drainUnsent())
        recordPlayAlongSession(session, keepalive);
    };
    const flush = (keepalive: boolean) => {
      sendUnsent(keepalive);
      const session = playAlongPractice.flush(Date.now());
      if (session) recordPlayAlongSession(session, keepalive);
    };
    const timer = window.setInterval(() => {
      sendUnsent(false);
      if (playAlongPractice.due(Date.now())) flush(false);
    }, 15_000);
    const onHide = () => {
      flush(true);
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', onHide);
      flush(true);
    };
  }, [playAlongPractice, recordPlayAlongSession]);
  const current = piece.data;

  const { setData, reload } = piece;
  const patchPiece = useCallback(
    (p: PiecePatch, keepalive = false): Promise<void> =>
      api.patchPiece(id, p, keepalive).then(
        (next) => {
          setData(() => next);
        },
        (e: unknown) => {
          console.warn('dewidebug piece patch failed', { id, error: String(e) });
          reload();
          throw e;
        },
      ),
    [id, setData, reload],
  );
  const stablePatch = useCallback(
    (p: PiecePatch, keepalive = false) => {
      patchPiece(p, keepalive).catch(() => undefined);
    },
    [patchPiece],
  );

  const loaded = current !== undefined;
  useStayAwake('open', loaded);
  useEffect(() => {
    if (!loaded) return;
    rememberOpened(id);
    console.info('dewidebug piece opened; stamped for the library', { id });
  }, [id, loaded]);

  const failed = piece.loadError !== null;
  const refreshError = piece.error;
  useEffect(() => {
    if (refreshError === null || !loaded) return;
    console.info('dewidebug piece refresh failed; keeping the page and its work', {
      id,
      error: refreshError,
    });
  }, [refreshError, loaded, id]);
  const spotGone =
    current !== undefined &&
    linkedSpot !== null &&
    !current.bookmarks.some((b) => b.id === linkedSpot.spot && b.score === linkedSpot.file);
  const bitFileGone =
    current !== undefined &&
    linkedBit !== null &&
    !current.music.some((m) => m.file === linkedBit.file);
  const itemGone = failed || spotGone || bitFileGone;
  useEffect(() => {
    if (!itemGone) return;
    console.info('dewidebug piece opened on something that is gone', {
      id,
      failed,
      spotGone,
      bitFileGone,
    });
    sessionBridge.itemGone(`/piece/${id}`);
  }, [itemGone, failed, spotGone, bitFileGone, id, sessionBridge]);

  const choosing = versions && current !== undefined && hasChoice(current);
  const nothingToChoose = versions && current !== undefined && !hasChoice(current);
  useEffect(() => {
    if (!nothingToChoose) return;
    console.info('dewidebug piece has no versions to choose from; opening it', { id });
    navigate(pieceHref(id), { replace: true });
  }, [nothingToChoose, navigate, id]);

  if (failed) {
    return (
      <div className="piece-missing">
        <p className="error">{piece.loadError && units.message(piece.loadError)}</p>
        <KeptDrafts pieceId={id} />
        <Link href="/">{strings.nav.backToLibrary}</Link>
        <SessionCard variant="float" />
      </div>
    );
  }
  if (!current || freshResume.loading)
    return <p className="muted piece-missing">{strings.common.loading}</p>;

  const spotFile = current.scores.some((s) => s.file === linkedSpot?.file)
    ? (linkedSpot?.file ?? null)
    : null;
  const preferredScore = spotFile ?? chosenScore ?? readResume().pieceScore[id]?.file ?? null;
  const scoreFile = current.scores.some((s) => s.file === preferredScore)
    ? preferredScore
    : (current.scores[0]?.file ?? null);
  const lists = setlists.data?.setlists ?? [];
  const backTo = folderHref(current.folder ?? '');
  const membershipText = membershipStatusText(membership.status);
  const pieceSessions = sessions.data ?? [];
  const totalSec = pieceSessions.reduce((sum, s) => sum + s.durationSec, 0);
  const settledView = chosenView ?? savedPieceView(id);
  const wantedView = linkedBit
    ? {
        mode: settledView?.mode === 'notes' ? ('notes' as const) : ('split' as const),
        file: linkedBit.file,
      }
    : settledView;
  const musicRef =
    current.music.find((m) => m.file === wantedView?.file) ?? current.music[0] ?? null;
  const wantedMode: PieceView = !musicRef
    ? 'score'
    : !scoreFile
      ? 'notes'
      : spotFile !== null
        ? 'score'
        : (wantedView?.mode ?? 'split');
  const viewMode = shownView(wantedMode, layout);
  const lastOpened =
    settledView === null
      ? null
      : viewMode === 'score'
        ? (current.scores.find((s) => s.file === scoreFile)?.name ?? null)
        : (musicRef?.name ?? null);
  const notesFocus =
    !choosing &&
    (distractionFree || (!small && (viewMode === 'score' ? scoreFocus : playAlongFocus)));
  const headInDock = small || notesFocus;
  const chooseView = (mode: PieceView, file: string | null) => {
    const kept = viewToKeep(mode, savedPieceView(id)?.mode ?? null, layout);
    console.info('dewidebug piece view chosen', { id, mode, file, kept });
    setChosenView({ mode, file });
    rememberPieceView(id, kept, file);
    if (versions) navigate(pieceHref(id));
  };
  const openVersion = (file: string) => {
    chooseView(wantedMode === 'score' ? (scoreFile ? 'split' : 'notes') : wantedMode, file);
  };
  const transposeMusic = (file: string, semitones: number) => {
    const music = current.music.map((m) => (m.file === file ? { ...m, transpose: semitones } : m));
    console.info('dewidebug transpose', { id, file, semitones });
    setData((p) => (p ? { ...p, music } : p));
    stablePatch({ transposeFile: { file, transpose: semitones } });
  };
  const transposeTogether = (moves: TransposeFile[]) => {
    const wanted = new Map(moves.map(({ file, transpose }) => [file, transpose]));
    const music = current.music.map((m) => ({
      ...m,
      transpose: wanted.get(m.file) ?? m.transpose,
    }));
    setData((p) => (p ? { ...p, music } : p));
    stablePatch({ transposeFiles: moves });
  };

  const viewsOffered = PIECE_VIEWS.filter(
    (view) => (scoreFile !== null || view === 'notes') && (view !== 'split' || layout !== 'phone'),
  );
  const viewButtons =
    musicRef &&
    viewsOffered.map((view) => (
      <button
        key={view}
        type="button"
        className="btn small"
        aria-pressed={!choosing && viewMode === view}
        data-piece-view={view}
        title={tips.piece.views[view]}
        onClick={() => {
          if (small && !choosing && view === viewMode) return;
          chooseView(view, musicRef.file);
        }}
      >
        {strings.piece.views[view]}
      </button>
    ));
  const musicChoice = musicRef && hasChoice(current) && !choosing && (
    <select
      className="input mini"
      aria-label={tips.piece.musicFile}
      value={musicRef.file}
      onChange={(e) => {
        chooseView(wantedMode === 'score' ? 'split' : wantedMode, e.target.value);
      }}
    >
      {current.music.map((m) => (
        <option key={m.file} value={m.file}>
          {m.name}
        </option>
      ))}
    </select>
  );
  const viewSwitch = musicRef && (
    <div className="row piece-views" role="group" aria-label={tips.piece.viewGroup}>
      {viewButtons}
      {hasChoice(current) && (
        <button
          type="button"
          className="btn small"
          aria-pressed={choosing}
          title={tips.versions.all}
          data-testid="piece-versions"
          onClick={() => {
            if (!choosing) navigate(versionsHref(id));
          }}
        >
          {strings.versions.all}
        </button>
      )}
      {!small && musicChoice}
    </div>
  );
  const scoreTabs = current.scores.length > 1 && !choosing && (
    <div className="row score-tabs" role="tablist">
      {current.scores.map((s) => (
        <button
          key={s.file}
          type="button"
          role="tab"
          aria-selected={s.file === scoreFile}
          className="btn small"
          aria-pressed={s.file === scoreFile}
          onClick={() => {
            setScoreFile(s.file);
          }}
        >
          {s.name}
        </button>
      ))}
    </div>
  );

  return (
    <div className="piece-page">
      <header className="piece-head">
        <Link href={backTo} className="btn small ghost">
          {strings.piece.library}
        </Link>
        <div className="piece-title">
          <h1
            data-testid="piece-title"
            title={tips.piece.rename}
            onClick={() => {
              const title = window.prompt(strings.piece.renamePrompt, current.title);
              if (title?.trim()) stablePatch({ title: title.trim() });
            }}
          >
            {current.title}
          </h1>
          {current.artist && <span className="muted">{current.artist}</span>}
          {!small && <MovableSlot host={headExtras} />}
        </div>
        {!small && scoreTabs}
        {!headInDock && viewSwitch}
        {!headInDock && !choosing && <DistractionFreeButton />}
      </header>
      {createPortal(
        <>
          <button
            type="button"
            className="btn small ghost pin-toggle"
            aria-pressed={current.pinned}
            data-testid="piece-pin"
            title={current.pinned ? tips.piece.unpin : tips.piece.pin}
            onClick={() => {
              stablePatch({ pinned: !current.pinned });
            }}
          >
            {current.pinned ? strings.piece.pinned : strings.piece.pin}
          </button>
          <PieceAbout about={current.about} small={small} />
          <SourceLine
            piece={current}
            onSaved={(next) => {
              setData(() => next);
            }}
          />
        </>,
        headExtras,
      )}

      <div className="piece-body">
        {choosing ? (
          <ChooseVersion
            piece={current}
            lastOpened={lastOpened}
            onCarryOn={() => {
              navigate(pieceHref(id));
            }}
            onTranspose={transposeTogether}
            onOpen={openVersion}
            onOpenScore={(file) => {
              setScoreFile(file);
              chooseView('score', musicRef?.file ?? null);
            }}
            onSaved={(next) => {
              setData(() => next);
            }}
          />
        ) : (
          <div className={`piece-main view-${viewMode}`}>
            {viewMode !== 'notes' &&
              (scoreFile ? (
                <ScoreArea
                  key={scoreFile}
                  piece={current}
                  file={scoreFile}
                  onPiece={(next) => {
                    setData(() => next);
                  }}
                  openSpot={spotFile === scoreFile ? (linkedSpot?.spot ?? null) : null}
                  onSpotOpened={spotOpened}
                  focus={viewMode === 'score' && !distractionFree && !small ? scoreFocus : null}
                  onFocus={chooseScoreFocus}
                  turnRun={turnRun}
                  turnOn={turnOn}
                  viewSlot={viewSlot}
                />
              ) : (
                <div className="no-score">
                  <div className="card empty-state">
                    <h2>{strings.piece.addScore}</h2>
                    <p>{strings.piece.addScoreHint}</p>
                    <UploadButton
                      label={strings.piece.uploadPdf}
                      picks="score"
                      testId="upload-score-empty"
                      onFile={async (f) => {
                        await api.uploadScore(current.id, f);
                        piece.reload();
                      }}
                    />
                  </div>
                </div>
              ))}
            {viewMode !== 'score' && musicRef && (
              <PlayAlong
                key={musicRef.file}
                pieceId={current.id}
                music={musicRef}
                originalKey={current.originalKey}
                practice={playAlongPractice}
                onPracticeFlushed={recordPlayAlongSession}
                onTranspose={(semitones) => {
                  transposeMusic(musicRef.file, semitones);
                }}
                openBit={linkedBit?.bit ?? null}
                controlsSlot={playBarSlot}
                essentialsSlot={essentialsSlot}
                onCompactChange={setPlayAlongFocus}
                onStutter={setStutters}
                distractionFree={distractionFree}
                scoreBeside={viewMode === 'split'}
                onBitOpened={() => {
                  console.info('dewidebug piece opened on a hard bit; keeping the view', {
                    id,
                    file: musicRef.file,
                    mode: viewMode,
                  });
                  chooseView(wantedMode, musicRef.file);
                  setLinkedBit(null);
                  navigate(`/piece/${id}`, { replace: true });
                }}
              />
            )}
          </div>
        )}

        <FocusBody on={notesFocus} />
        <div className="distraction-free-side">
          <DistractionFreeNotices>
            <SyncPill testId="distraction-free-sync" onlyTrouble />
            {small && <MiniMetronome />}
          </DistractionFreeNotices>
          <aside
            ref={setSheet}
            id={TOOLS_ID}
            className={small ? 'dock dock-sheet' : 'dock distraction-free-part'}
            aria-label={tips.piece.dock}
            data-testid="piece-tools"
            data-open={small ? toolsOpen : undefined}
            inert={small && !toolsOpen}
          >
            {headInDock && (
              <div className="dock-head row" data-testid="dock-head">
                {small ? (
                  <button
                    type="button"
                    className="btn small ghost"
                    data-testid="piece-tools-close"
                    onClick={() => {
                      closeTools('its own button');
                    }}
                  >
                    {strings.piece.closeTools}
                  </button>
                ) : (
                  <>
                    <Link href={backTo} className="btn small ghost">
                      {strings.piece.library}
                    </Link>
                    {viewSwitch}
                  </>
                )}
                <SyncPill testId="sync-pill-docked" />
                {!small && !choosing && <DistractionFreeButton />}
              </div>
            )}
            {small && (
              <div className="dock-piece row">
                {!choosing && <DistractionFreeButton />}
                <MovableSlot host={headExtras} />
                {scoreTabs}
                {musicChoice}
              </div>
            )}
            {small && <div ref={setViewSlot} className="dock-view row" />}
            <div ref={setPlayBarSlot} className="dock-playbar" data-testid="dock-playbar" />
            {small && (
              <RecordProblem
                onStart={() => {
                  closeTools('a recording started');
                }}
              />
            )}
            <SessionCard variant="dock" />
            <NextTimeNotes pieceId={current.id} />
            <Section title={strings.common.metronome} testId="dock-metronome">
              <MetronomePanel compact />
              {scoreFile && viewMode !== 'notes' && !choosing && (
                <TurnByBarsControl on={turnOn} onChange={chooseTurn} run={turnRun} />
              )}
              {current.targetBpm !== null && (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    metronome.setBpm(current.targetBpm ?? metronome.settings.bpm);
                  }}
                >
                  {strings.piece.useTarget(current.targetBpm)}
                </button>
              )}
            </Section>

            <Section title={strings.piece.sections.practise} testId="dock-practice">
              <PracticeTimer
                pieceId={current.id}
                onLogged={(s: PracticeSession) => {
                  sessions.setData((list) => [...(list ?? []), s]);
                }}
              />
              <p className="muted small-print">
                {strings.piece.sessionsTotal(pieceSessions.length, formatMinutes(totalSec))}
              </p>
              <TargetTempoField piece={current} onPatch={patchPiece} />
              <BpmChart points={bestBpmByDay(pieceSessions)} target={current.targetBpm} />
            </Section>

            <Section title={strings.piece.sections.looper} testId="dock-looper">
              <Looper pieceId={current.id} tracks={current.tracks} onTrackAdded={piece.reload} />
              <div className="row">
                <UploadButton
                  label={strings.piece.addTrack}
                  picks="audio"
                  testId="upload-track"
                  onFile={async (f) => {
                    await api.uploadTrack(current.id, f);
                    piece.reload();
                  }}
                />
              </div>
            </Section>

            <Section
              title={strings.piece.sections.playAlong}
              testId="dock-playalong"
              open={current.music.length > 0}
            >
              {current.music.length === 0 && (
                <p className="muted">{strings.piece.playAlongEmpty}</p>
              )}
              {current.music.length > 0 && !choosing && (
                <VersionCards
                  piece={current}
                  openFile={viewMode === 'score' ? null : (musicRef?.file ?? null)}
                  onOpen={(file) => {
                    chooseView(scoreFile ? 'split' : 'notes', file);
                  }}
                  onSaved={(next) => {
                    setData(() => next);
                  }}
                />
              )}
              <div className="row">
                <UploadButton
                  label={strings.piece.addMusic}
                  picks="music"
                  testId="upload-music"
                  onFile={async (f) => {
                    const ref = await api.uploadMusic(current.id, f);
                    if (learnKey)
                      await startInLearnKey(
                        current.id,
                        ref.file,
                        new Uint8Array(await f.arrayBuffer()),
                      );
                    piece.reload();
                    chooseView(scoreFile ? 'split' : 'notes', ref.file);
                  }}
                />
                <LearnKeyToggle on={learnKey} onChange={setLearnKey} />
              </div>
              <StutterLine times={stutters} testId="playalong-stutter" />
              {!small && <RecordProblem />}
              <p className="muted small-print">
                {names.pianoCredit}{' '}
                <a
                  href="https://creativecommons.org/licenses/by/3.0/"
                  target="_blank"
                  rel="noreferrer"
                >
                  {names.pianoLicence}
                </a>
              </p>
            </Section>

            <Section title={strings.piece.sections.notes} open={current.notes !== ''}>
              <NotesEditor piece={current} onPatch={patchPiece} />
            </Section>

            <Section
              title={strings.piece.sections.tags}
              testId="dock-tags"
              open={false}
              onOpened={() => {
                setTagsOpened(true);
              }}
            >
              <AboutField piece={current} onPatch={patchPiece} />
              <OriginalKeyField piece={current} onPatch={patchPiece} />
              <FolderField
                piece={current}
                onPatch={patchPiece}
                folders={allFolders([...(library.data ?? []), current])}
              />
              {library.error !== null && <p className="error">{units.message(library.error)}</p>}
              <TagsField piece={current} onPatch={patchPiece} />
              {lists.length === 0 && <p className="muted">{strings.piece.noSetlists}</p>}
              {lists.map((s) => (
                <label key={s.id} className="row small-field">
                  <input
                    type="checkbox"
                    checked={s.pieceIds.includes(current.id)}
                    onChange={(e) => {
                      membership.change(s.id, s.name, current.id, e.target.checked);
                    }}
                  />
                  {s.name}
                </label>
              ))}
              {membershipText !== null && (
                <p
                  role="status"
                  data-testid="setlist-status"
                  className={membership.status.kind === 'failed' ? 'error' : 'muted'}
                >
                  {membershipText}
                </p>
              )}
            </Section>

            <Section title={strings.piece.sections.files} open={false}>
              <ul className="file-list">
                {[...current.scores, ...current.tracks, ...current.music].map((f) => (
                  <li key={f.file} className="row">
                    <span>{fileIcons[kindOfFile(f.file) ?? 'tracks']}</span>
                    <PieceFileLink pieceId={current.id} file={f.file} name={f.name} />
                    <span className="spacer" />
                    <RemoveFileButton
                      current={current}
                      file={f.file}
                      name={f.name}
                      onRemoved={(next) => {
                        piece.setData(() => next);
                      }}
                    />
                  </li>
                ))}
              </ul>
              <div className="row">
                <UploadButton
                  label={strings.piece.addPdf}
                  picks="score"
                  testId="upload-score"
                  onFile={async (f) => {
                    const ref = await api.uploadScore(current.id, f);
                    piece.reload();
                    setScoreFile(ref.file);
                  }}
                />
              </div>
              <button
                type="button"
                className="btn small coral"
                onClick={() => {
                  if (!window.confirm(strings.piece.deleteConfirm(current.title, KEEPS_HISTORY)))
                    return;
                  void api.deletePiece(current.id).then(() => {
                    changedElsewhereStore.forgetPiece(current.id);
                    navigate('/');
                    forgetPieceOnceLeft(current.id);
                  });
                }}
              >
                {strings.piece.deletePiece}
              </button>
            </Section>
          </aside>
        </div>
      </div>
      {small && (
        <div
          className="piece-bar distraction-free-part"
          role="toolbar"
          aria-label={tips.piece.bar}
          data-testid="piece-bar"
        >
          <button
            ref={setToolsButton}
            type="button"
            className="btn small sun"
            aria-expanded={toolsOpen}
            aria-controls={TOOLS_ID}
            title={tips.piece.tools}
            data-testid="piece-tools-button"
            onClick={toggleTools}
          >
            {strings.tools.title}
          </button>
          {viewSwitch}
          <div ref={setEssentialsSlot} className="piece-bar-play" />
        </div>
      )}
    </div>
  );
}
