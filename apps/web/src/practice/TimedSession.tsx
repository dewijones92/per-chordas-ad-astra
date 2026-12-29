import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useRoute } from 'wouter';
import { useMetronome } from '../metronome/MetronomeProvider.tsx';
import { rememberNextTime, savedNextTime } from '../resume/resume.ts';
import { strings, tips, units } from '../strings.ts';
import {
  describeNoteStatus,
  editNote,
  finishNote,
  type NoteAction,
  type NoteStatus,
} from './next-time.ts';
import {
  SessionBridgeContext,
  type PlayAlongHandle,
  type SessionBridge,
} from './session-bridge.ts';
import { NoteField, SummaryNote } from './SessionNotes.tsx';
import {
  currentItem,
  endSession,
  EXTRA_MINUTES,
  extend,
  finishedItems,
  isLastItem,
  markGone,
  nextItem,
  remainingMs,
  roundOf,
  settle,
  startSession,
  summaryOf,
  tick,
  type SessionItem,
  type SessionRounds,
  type SessionState,
} from './timed-session.ts';
import { formatDuration } from './timer.ts';
import { DistractionFreeNotice } from '../ui/DistractionFree.tsx';
import { useSmallScreen } from '../ui/layout.ts';
import './practice.css';

const EXPIRY_CHECK_MS = 250;
const DISPLAY_TICK_MS = 250;

export interface TimedSessionApi {
  state: SessionState | null;
  start: (items: readonly SessionItem[], minutes: number, rounds?: SessionRounds) => void;
  next: () => void;
  more: () => void;
  end: () => void;
  dismiss: () => void;
  draft: string;
  setDraft: (text: string) => void;
  noteStatus: NoteStatus | null;
  notesVersion: number;
  saveNote: (item: SessionItem, typed: string) => NoteStatus | null;
}

const SessionContext = createContext<TimedSessionApi | null>(null);
const OpenNonceContext = createContext(0);

const isLive = (state: SessionState | null): state is SessionState =>
  state !== null && state.phase !== 'summary';

export function TimedSessionProvider({ children }: { children: ReactNode }) {
  const { chime, unlockAudio } = useMetronome();
  const [, navigate] = useLocation();
  const [state, setState] = useState<SessionState | null>(null);
  const [openNonce, setOpenNonce] = useState(0);
  const [draft, setDraftText] = useState('');
  const [noteStatus, setNoteStatus] = useState<NoteStatus | null>(null);
  const [notesVersion, setNotesVersion] = useState(0);
  const draftRef = useRef('');
  const stateRef = useRef<SessionState | null>(null);
  const handleRef = useRef<PlayAlongHandle | null>(null);
  const unkeptTakeRef = useRef(false);
  const live = isLive(state);

  const commit = useCallback((next: SessionState | null, why: string) => {
    stateRef.current = next;
    setState(next);
    console.info('dewidebug timed session', {
      why,
      phase: next?.phase ?? null,
      index: next?.index ?? null,
      items: next?.items.length ?? null,
      allowedMs: next?.allowedMs ?? null,
      done: next?.done ?? null,
    });
  }, []);

  const setDraft = useCallback((text: string) => {
    draftRef.current = text;
    setDraftText(text);
  }, []);

  const applyNote = useCallback(
    (item: SessionItem, action: NoteAction, why: string): NoteStatus | null => {
      console.info('dewidebug timed session next-time note', {
        why,
        key: item.key,
        action: action.kind,
        length: action.kind === 'save' ? action.text.length : 0,
      });
      if (action.kind === 'none') return null;
      rememberNextTime(item.key, item.name, action.kind === 'save' ? action.text : '');
      setNotesVersion((n) => n + 1);
      return { name: item.name, cleared: action.kind === 'clear' };
    },
    [],
  );

  const saveNote = useCallback(
    (item: SessionItem, typed: string): NoteStatus | null =>
      applyNote(item, editNote(savedNextTime()[item.key], typed), 'summary save'),
    [applyNote],
  );

  const finishItem = useCallback(
    (s: SessionState, why: string) => {
      const item = currentItem(s);
      const typed = draftRef.current;
      setDraft('');
      if (!item) return;
      const action = finishNote(savedNextTime()[item.key], typed, s.startedAt);
      setNoteStatus(applyNote(item, action, why));
    },
    [applyNote, setDraft],
  );

  const open = useCallback(
    (item: SessionItem) => {
      console.info('dewidebug timed session opens an item', { key: item.key, href: item.href });
      setOpenNonce((n) => n + 1);
      navigate(item.href);
    },
    [navigate],
  );

  const start = useCallback(
    (items: readonly SessionItem[], minutes: number, rounds: SessionRounds = 1) => {
      if (isLive(stateRef.current)) {
        console.info('dewidebug timed session not started: one is already running');
        return;
      }
      const first = startSession(items, minutes, Date.now(), rounds);
      console.info('dewidebug timed session start', {
        items: items.length,
        minutes,
        rounds,
        minutesPerItem: first?.minutes ?? null,
      });
      if (!first) {
        console.info('dewidebug timed session not started: nothing to practise');
        return;
      }
      unlockAudio();
      setDraft('');
      setNoteStatus(null);
      commit(first, 'start');
      const item = currentItem(first);
      if (item) open(item);
    },
    [commit, open, unlockAudio, setDraft],
  );

  const next = useCallback(() => {
    const s = stateRef.current;
    if (!s) return;
    const navigates = s.phase !== 'summary' && !isLastItem(s);
    if (navigates && unkeptTakeRef.current) {
      const leave = window.confirm(strings.session.unkeptTakeConfirm);
      console.info('dewidebug timed session Next with an unkept take', {
        answer: leave ? 'open the next item' : 'stay',
        index: s.index,
      });
      if (!leave) return;
    }
    if (s.phase !== 'summary') finishItem(s, 'next item');
    const moved = nextItem(s, Date.now());
    commit(moved, 'next item');
    const item = moved.phase === 'summary' ? null : currentItem(moved);
    if (item) open(item);
  }, [commit, open, finishItem]);

  const more = useCallback(() => {
    const s = stateRef.current;
    if (!s || s.phase === 'summary') return;
    commit(extend(s, Date.now()), 'more minutes');
  }, [commit]);

  const end = useCallback(() => {
    const s = stateRef.current;
    if (!s || s.phase === 'summary') return;
    if (s.phase === 'running') {
      console.info('dewidebug timed session next-time note: item not finished, line not kept', {
        key: currentItem(s)?.key ?? null,
        typed: draftRef.current.length,
      });
      setDraft('');
    } else {
      finishItem(s, 'ended');
    }
    commit(endSession(s, Date.now()), 'ended');
  }, [commit, finishItem, setDraft]);

  const dismiss = useCallback(() => {
    setDraft('');
    setNoteStatus(null);
    commit(null, 'closed');
  }, [commit, setDraft]);

  const checkExpiry = useCallback(
    (via: 'interval' | 'visible') => {
      const s = stateRef.current;
      if (!s) return;
      const playingLoop = handleRef.current?.playingLoop() ?? false;
      const result = tick(s, Date.now(), playingLoop);
      if (via === 'visible')
        console.info('dewidebug timed session checked as the tab became visible', {
          phase: s.phase,
          playingLoop,
          changed: result.state !== s,
          chime: result.chime,
        });
      if (result.state === s) return;
      console.info('dewidebug timed session time check', {
        from: s.phase,
        to: result.state.phase,
        playingLoop,
        chime: result.chime,
        via,
      });
      commit(result.state, result.chime ? 'time is up' : 'waited long enough for a pass');
      if (result.chime) chime();
    },
    [commit, chime],
  );

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => {
      checkExpiry('interval');
    }, EXPIRY_CHECK_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkExpiry('visible');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [live, checkExpiry]);

  const bridge = useMemo<SessionBridge>(
    () => ({
      register: (handle) => {
        handleRef.current = handle;
        return () => {
          if (handleRef.current === handle) handleRef.current = null;
        };
      },
      passEnded: () => {
        const s = stateRef.current;
        if (!s) return;
        if (s.phase !== 'finishing') {
          console.info('dewidebug timed session ignores a loop pass end', { phase: s.phase });
          return;
        }
        const handle = handleRef.current;
        window.setTimeout(() => {
          handle?.pause();
        }, 0);
        commit(settle(s), 'the pass finished, play-along paused');
      },
      playbackStopped: () => {
        const s = stateRef.current;
        if (s?.phase !== 'finishing') return;
        commit(settle(s), 'play-along stopped while finishing a pass');
      },
      unkeptTake: (unkept) => {
        unkeptTakeRef.current = unkept;
        console.info('dewidebug timed session told about an unkept take', { unkept });
      },
      itemGone: (path) => {
        const s = stateRef.current;
        const item = s && s.phase !== 'summary' ? currentItem(s) : null;
        if (!s || !item) return;
        if (item.href.split('?')[0] !== path) {
          console.info('dewidebug timed session: a missing page is not this item', {
            item: item.key,
            path,
          });
          return;
        }
        if (s.gone) return;
        commit(markGone(s), 'the item is gone');
      },
    }),
    [commit],
  );

  const api = useMemo<TimedSessionApi>(
    () => ({
      state,
      start,
      next,
      more,
      end,
      dismiss,
      draft,
      setDraft,
      noteStatus,
      notesVersion,
      saveNote,
    }),
    [state, start, next, more, end, dismiss, draft, setDraft, noteStatus, notesVersion, saveNote],
  );

  return (
    <SessionBridgeContext value={bridge}>
      <OpenNonceContext value={openNonce}>
        <SessionContext value={api}>{children}</SessionContext>
      </OpenNonceContext>
    </SessionBridgeContext>
  );
}

export function useTimedSession(): TimedSessionApi {
  const api = useContext(SessionContext);
  if (!api) throw new Error('useTimedSession must be used inside TimedSessionProvider');
  return api;
}

export function useNotesVersion(): number {
  return useContext(SessionContext)?.notesVersion ?? 0;
}

export function useSessionOpenNonce(): number {
  return useContext(OpenNonceContext);
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, DISPLAY_TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [active]);
  return now;
}

export function SessionCard({ variant }: { variant: 'dock' | 'float' }) {
  const session = useContext(SessionContext);
  const small = useSmallScreen();
  const state = session?.state ?? null;
  const now = useNow(isLive(state));
  if (!session || !state) return null;
  const { next, more, end, dismiss, draft, setDraft, noteStatus, saveNote } = session;
  const className = `timed-card timed-${variant}`;
  const noteLine = noteStatus && (
    <p className="timed-line" data-testid="session-note-status" role="status">
      {describeNoteStatus(noteStatus)}
    </p>
  );

  if (state.phase === 'summary') {
    const summary = summaryOf(state);
    const noted = finishedItems(state);
    const stored = savedNextTime();
    return (
      <section
        className={className}
        data-testid="session-card"
        data-phase="summary"
        aria-label={tips.session.panel}
      >
        <h3 className="timed-title">{strings.session.summaryTitle}</h3>
        <p className="timed-line" data-testid="session-summary" role="status">
          {strings.session.summary(summary.done, summary.total, summary.minutes)}
        </p>
        {noteLine}
        {noted.length > 0 && (
          <>
            <h4 className="timed-notes-title">{strings.session.notesTitle}</h4>
            <ul className="timed-summary-notes">
              {noted.map((item) => (
                <SummaryNote
                  key={item.key}
                  item={item}
                  stored={stored[item.key]?.text ?? ''}
                  onSave={saveNote}
                />
              ))}
            </ul>
          </>
        )}
        <div className="timed-buttons">
          <button type="button" className="btn small" data-testid="session-close" onClick={dismiss}>
            {strings.session.close}
          </button>
        </div>
      </section>
    );
  }

  const item = currentItem(state);
  const status =
    state.phase === 'finishing'
      ? strings.session.finishing
      : state.phase === 'timeUp'
        ? strings.session.timeUp
        : '';
  return (
    <section
      className={className}
      data-testid="session-card"
      data-phase={state.phase}
      aria-label={tips.session.panel}
    >
      <h3 className="timed-title">
        {strings.session.title}
        {state.rounds > 1 && (
          <span className="timed-round" data-testid="session-round">
            {strings.session.round(roundOf(state), state.rounds)}
          </span>
        )}
      </h3>
      <p className="timed-line" data-testid="session-item">
        {strings.session.item(
          state.index + 1,
          state.items.length,
          units.itemLabel(item?.name ?? ''),
        )}
      </p>
      <p
        className="timed-line timed-clock"
        data-testid="session-clock"
        title={tips.session.countdown}
      >
        {strings.session.left(formatDuration(remainingMs(state, now)))}
      </p>
      <p
        className={`timed-line timed-status ${state.phase}`}
        data-testid="session-status"
        role="status"
      >
        {status}
      </p>
      {status !== '' && (
        <DistractionFreeNotice testId="distraction-free-session">{status}</DistractionFreeNotice>
      )}
      {status === '' && small && (
        <DistractionFreeNotice testId="session-clock-small" quiet>
          {strings.session.left(formatDuration(remainingMs(state, now)))}
        </DistractionFreeNotice>
      )}
      {state.gone && (
        <p className="timed-line error" data-testid="session-gone" role="status">
          {strings.session.itemGone}
        </p>
      )}
      {state.phase === 'timeUp' && <NoteField draft={draft} onChange={setDraft} />}
      {noteLine}
      <div className="timed-buttons">
        <button
          type="button"
          className="btn small teal"
          data-testid="session-next"
          title={tips.session.next}
          onClick={next}
        >
          {isLastItem(state) ? strings.session.finishList : strings.session.next}
        </button>
        <button
          type="button"
          className="btn small"
          data-testid="session-more"
          title={tips.session.more}
          onClick={more}
        >
          {strings.session.more(EXTRA_MINUTES)}
        </button>
        <button
          type="button"
          className="btn small ghost"
          data-testid="session-end"
          title={tips.session.end}
          onClick={end}
        >
          {strings.session.end}
        </button>
      </div>
    </section>
  );
}

export function SessionFloat() {
  const [onPiece] = useRoute('/piece/:id/*?');
  if (onPiece) return null;
  return <SessionCard variant="float" />;
}
