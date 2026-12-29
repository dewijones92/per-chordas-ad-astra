import {
  bitKey,
  DEFAULT_PLAY_ALONG,
  DEFAULT_SORT,
  type PieceView,
  type PlayAlongPrefs,
  emptyResume,
  type Language,
  type LoopedSpans,
  mergeResume,
  NEXT_TIME_LABEL_MAX,
  pruneResumeForPiece,
  ResumeState,
  resumeChangesSince,
  retireLooped,
  SESSION_MINUTES_DEFAULT,
  SortChoice,
  type TroubleBars,
  ViewMode,
} from '@pcaa/shared';
import { api, AuthExpiredError, checkAuthResponse, IS_STATIC_MODE } from '../api/client.ts';
import { staticStorage } from '../storage/static-backend.ts';
import { currentLanguage, setLanguage } from '../strings.ts';
import { saves } from '../sync/saves.ts';

export type { ResumeState };
export { emptyResume };

const KEY = 'pcaa.resume.v2';
const PERSON_KEY = 'pcaa.resume.person';
const PUSH_DEBOUNCE_MS = 1000;
const KEEPALIVE_BODY_LIMIT_BYTES = 60_000;
const NO_TROUBLE: TroubleBars = {};
const NO_LOOPED: LoopedSpans = {};

export interface ScoreSpot {
  page: number;
  y: number;
}

export interface LooperSpot {
  track: string;
  positionSec: number;
  rate: number;
  loop: { startSec: number; endSec: number } | null;
  looping: boolean;
}

export interface TimerSpot {
  accumulatedMs: number;
  startedAt: number;
}

export function parseResume(raw: string | null): ResumeState {
  if (!raw) return emptyResume();
  try {
    const parsed = ResumeState.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : emptyResume();
  } catch {
    return emptyResume();
  }
}

export function readResume(): ResumeState {
  try {
    return parseResume(localStorage.getItem(KEY));
  } catch {
    return emptyResume();
  }
}

function writeLocal(state: ResumeState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...state, forgotten: {} }));
  } catch {
    return;
  }
}

let lastConfirmed: ResumeState | null = null;
let languageChosenHere: ResumeState['language'] = null;

function languageConfirmed(state: ResumeState): void {
  if (languageChosenHere === null) return;
  if ((state.language?.at ?? 0) >= languageChosenHere.at) languageChosenHere = null;
}

function cachedPerson(): string | null {
  try {
    return localStorage.getItem(PERSON_KEY);
  } catch {
    return null;
  }
}

function adoptPerson(res: Response): void {
  const person = res.headers.get('x-person');
  if (person === null) return;
  const cached = cachedPerson();
  if (cached === person) return;
  if (cached !== null) {
    console.info('dewidebug resume: someone else signed in; dropping this browser cache', {
      from: cached,
      to: person,
    });
    lastConfirmed = null;
    writeLocal({ ...emptyResume(), language: languageChosenHere });
    if (languageChosenHere !== null) {
      console.info('dewidebug resume: keeping the language just chosen for the new person', {
        code: languageChosenHere.code,
      });
      schedulePush();
    }
  }
  try {
    localStorage.setItem(PERSON_KEY, person);
  } catch {
    return;
  }
}

let pushTimer: number | undefined;

function schedulePush(): void {
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => void push(false), PUSH_DEBOUNCE_MS);
}

function placeNotSent(error: unknown): void {
  if (error instanceof AuthExpiredError) {
    console.info('dewidebug resume push not sent: sign-in expired; the pill says so instead');
    return;
  }
  console.info('dewidebug resume push failed; kept locally', { error: String(error) });
  saves.setPlaceError(error instanceof Error ? error.message : String(error));
}

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

function pushRequest(closing: boolean): { body: string; keepalive: boolean } {
  const state = readResume();
  const full = JSON.stringify(state);
  if (!closing) return { body: full, keepalive: false };
  const sparse =
    lastConfirmed === null ? null : JSON.stringify(resumeChangesSince(lastConfirmed, state));
  const body = sparse ?? full;
  const fullBytes = byteLength(full);
  const sentBytes = sparse === null ? fullBytes : byteLength(sparse);
  const keepalive = sentBytes <= KEEPALIVE_BODY_LIMIT_BYTES;
  const sends =
    sparse === null
      ? 'the whole state, the server has not answered yet'
      : 'only what changed since the server last answered';
  const decision = keepalive
    ? 'with keepalive'
    : 'without keepalive, still over the limit (best effort)';
  console.info('dewidebug resume keepalive push', {
    sends,
    decision,
    fullBytes,
    sentBytes,
    limitBytes: KEEPALIVE_BODY_LIMIT_BYTES,
  });
  return { body, keepalive };
}

async function push(closing: boolean): Promise<void> {
  if (IS_STATIC_MODE) {
    try {
      const merged = await staticStorage.mergeResumeState(readResume());
      writeLocal(mergeResume(readResume(), merged));
      languageConfirmed(merged);
      saves.setPlaceError(null);
    } catch (error) {
      placeNotSent(error);
    }
    return;
  }
  try {
    const person = cachedPerson();
    const request = pushRequest(closing);
    const res = await fetch('/api/resume', {
      method: 'PUT',
      credentials: 'same-origin',
      redirect: 'manual',
      headers: {
        'content-type': 'application/json',
        ...(person === null ? {} : { 'x-resume-person': person }),
      },
      body: request.body,
      keepalive: request.keepalive,
    });
    checkAuthResponse('/api/resume', res);
    if (res.status === 409) {
      adoptPerson(res);
      console.info('dewidebug resume push refused: cache belonged to someone else; pulling');
      await pullResume();
      return;
    }
    if (!res.ok) throw new Error(`${String(res.status)} ${res.statusText}`);
    adoptPerson(res);
    saves.setPlaceError(null);
    const merged = ResumeState.safeParse(await res.json());
    if (merged.success) {
      writeLocal(mergeResume(readResume(), merged.data));
      lastConfirmed = merged.data;
      languageConfirmed(merged.data);
    }
  } catch (error) {
    placeNotSent(error);
  }
}

const flushWriters = new Set<() => void>();

export function onResumeFlush(write: () => void): () => void {
  flushWriters.add(write);
  return () => {
    flushWriters.delete(write);
  };
}

export function flushResume(): void {
  console.info('dewidebug resume flush: asking the writers for what they hold now', {
    writers: flushWriters.size,
  });
  for (const write of flushWriters) {
    try {
      write();
    } catch (error) {
      console.warn('dewidebug resume flush: a writer failed; pushing without it', {
        error: String(error),
      });
    }
  }
  window.clearTimeout(pushTimer);
  void push(true);
}

export function updateResume(update: (state: ResumeState) => ResumeState): void {
  writeLocal(update(readResume()));
  schedulePush();
}

export async function pullResume(timeoutMs = 1500): Promise<void> {
  await pull(timeoutMs);
  applySavedLanguage();
}

async function pull(timeoutMs: number): Promise<void> {
  if (IS_STATIC_MODE) {
    try {
      const remote = await staticStorage.getResume();
      writeLocal(mergeResume(readResume(), remote));
    } catch (error) {
      console.info('dewidebug resume pull failed; using this browser only', {
        error: String(error),
      });
    }
    return;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    const res = await fetch('/api/resume', {
      credentials: 'same-origin',
      redirect: 'manual',
      signal: controller.signal,
    });
    checkAuthResponse('/api/resume', res);
    if (!res.ok) throw new Error(`${String(res.status)} ${res.statusText}`);
    adoptPerson(res);
    const remote = ResumeState.safeParse(await res.json());
    if (remote.success) {
      writeLocal(mergeResume(readResume(), remote.data));
      lastConfirmed = remote.data;
    }
    console.info('dewidebug resume pulled from server', {
      lastPath: readResume().lastPath?.path ?? null,
    });
  } catch (error) {
    console.info('dewidebug resume pull failed; using this browser only', { error: String(error) });
  } finally {
    window.clearTimeout(timer);
  }
}

const now = () => Date.now();

export function forgetPiece(pieceId: string): void {
  console.info('dewidebug resume forgetting piece in this browser', { pieceId });
  updateResume((s) => pruneResumeForPiece(s, pieceId));
}

export function forgetPieceOnceLeft(pieceId: string): void {
  window.setTimeout(() => {
    forgetPiece(pieceId);
  }, 0);
}

export async function forgetDeadPiece(pieceId: string): Promise<void> {
  forgetPiece(pieceId);
  try {
    await api.forgetResumePiece(pieceId);
    console.info('dewidebug resume forgot a deleted piece on the server too', { pieceId });
  } catch (error) {
    console.warn('dewidebug resume could not forget a deleted piece on the server', {
      pieceId,
      error: String(error),
    });
  }
}

let resumedTo: string | null = null;

export function markResumedTo(path: string): void {
  resumedTo = path;
}

export function takeResumedTo(path: string): boolean {
  const matches = resumedTo === path;
  if (matches) resumedTo = null;
  return matches;
}

export function rememberPath(path: string): void {
  updateResume((s) => ({ ...s, lastPath: { path, at: now() } }));
}

export function rememberScore(key: string, spot: ScoreSpot): void {
  updateResume((s) => ({
    ...s,
    scores: { ...s.scores, [key]: { page: spot.page, y: spot.y, at: now() } },
  }));
}

export function rememberPieceScore(pieceId: string, file: string): void {
  updateResume((s) => ({ ...s, pieceScore: { ...s.pieceScore, [pieceId]: { file, at: now() } } }));
}

export function rememberLooper(pieceId: string, spot: LooperSpot): void {
  updateResume((s) => ({ ...s, loopers: { ...s.loopers, [pieceId]: { ...spot, at: now() } } }));
}

export function rememberTimer(pieceId: string, spot: TimerSpot | null): void {
  const value = spot ?? { accumulatedMs: 0, startedAt: 0 };
  updateResume((s) => ({ ...s, timers: { ...s.timers, [pieceId]: { ...value, at: now() } } }));
}

export function rememberOpened(pieceId: string): void {
  updateResume((s) => ({ ...s, opened: { ...s.opened, [pieceId]: { at: now() } } }));
}

export function lastOpenedAt(state: ResumeState, pieceId: string): number | null {
  const prefix = `${pieceId}/`;
  const stamps = [
    state.opened[pieceId]?.at,
    state.pieceScore[pieceId]?.at,
    state.loopers[pieceId]?.at,
    state.timers[pieceId]?.at,
    ...Object.entries(state.scores)
      .filter(([k]) => k.startsWith(prefix))
      .map(([, v]) => v.at),
  ].filter((at): at is number => at !== undefined);
  return stamps.length > 0 ? Math.max(...stamps) : null;
}

export function rememberZoom(key: string, value: number): void {
  updateResume((s) => ({ ...s, zoom: { ...s.zoom, [key]: { value, at: now() } } }));
}

export function savedZoom(key: string): number | null {
  return readResume().zoom[key]?.value ?? null;
}

export function rememberPlayAlong(key: string, prefs: PlayAlongPrefs): void {
  updateResume((s) => ({ ...s, playAlong: { ...s.playAlong, [key]: { ...prefs, at: now() } } }));
}

export function savedPlayAlong(key: string): PlayAlongPrefs {
  const saved = readResume().playAlong[key];
  if (!saved) return DEFAULT_PLAY_ALONG;
  const { at: _at, ...prefs } = saved;
  return prefs;
}

export function rememberPieceView(pieceId: string, mode: PieceView, file: string | null): void {
  updateResume((s) => ({
    ...s,
    pieceView: { ...s.pieceView, [pieceId]: { mode, file, at: now() } },
  }));
}

export function savedPieceView(pieceId: string): { mode: PieceView; file: string | null } | null {
  const saved = readResume().pieceView[pieceId];
  return saved ? { mode: saved.mode, file: saved.file } : null;
}

export function rememberBitTried(pieceId: string, file: string, bitId: string): void {
  updateResume((s) => ({
    ...s,
    bitsTried: { ...s.bitsTried, [bitKey(pieceId, file, bitId)]: { at: now() } },
  }));
}

export function rememberTrouble(key: string, bars: TroubleBars): void {
  updateResume((s) => ({ ...s, trouble: { ...s.trouble, [key]: { bars, at: now() } } }));
}

export function savedTrouble(key: string): TroubleBars {
  return readResume().trouble[key]?.bars ?? NO_TROUBLE;
}

export function rememberLooped(
  key: string,
  spans: LoopedSpans,
  retired: readonly string[] = [],
): void {
  updateResume((s) => ({
    ...s,
    looped: { ...s.looped, [key]: spans },
    loopedGone: retireLooped(s.loopedGone, key, retired, now()),
  }));
}

export function savedLooped(key: string): LoopedSpans {
  return readResume().looped[key] ?? NO_LOOPED;
}

export function rememberTodayDone(key: string): void {
  updateResume((s) => ({ ...s, todayDone: { ...s.todayDone, [key]: { at: now() } } }));
}

export function rememberNextTime(key: string, label: string, text: string): void {
  console.info('dewidebug resume next-time note', { key, label, cleared: text === '' });
  const note = { text, label: label.slice(0, NEXT_TIME_LABEL_MAX), at: now() };
  updateResume((s) => ({ ...s, nextTime: { ...s.nextTime, [key]: note } }));
}

export function savedNextTime(): ResumeState['nextTime'] {
  return readResume().nextTime;
}

export function savedSessionMinutes(): number {
  return readResume().sessionMinutes?.minutes ?? SESSION_MINUTES_DEFAULT;
}

export function rememberSessionMinutes(minutes: number): void {
  updateResume((s) => ({ ...s, sessionMinutes: { minutes, at: now() } }));
}

export function savedSessionRounds(): boolean {
  return readResume().sessionRounds?.on ?? false;
}

export function rememberSessionRounds(on: boolean): void {
  updateResume((s) => ({ ...s, sessionRounds: { on, at: now() } }));
}

export function stampTimes(stamps: Record<string, { at: number }>): Map<string, number> {
  return new Map(Object.entries(stamps).map(([key, { at }]) => [key, at]));
}

export function rememberViewMode(mode: ViewMode): void {
  updateResume((s) => ({ ...s, viewMode: { mode, at: now() } }));
}

export function savedLanguage(): Language {
  return readResume().language?.code ?? 'en-GB';
}

export function applySavedLanguage(): void {
  setLanguage(savedLanguage());
}

export function chooseLanguage(code: Language): void {
  if (code === currentLanguage() && code === savedLanguage()) return;
  rememberLanguage(code);
  setLanguage(code);
}

export function rememberLanguage(code: Language): void {
  languageChosenHere = { code, at: now() };
  const language = languageChosenHere;
  updateResume((s) => ({ ...s, language }));
}

const LEGACY_VIEW_KEY = 'pcaa.score.view.v1';
const LEGACY_SORT_KEY = 'pcaa.library.sort.v1';

function legacy<T>(key: string, parse: (raw: string) => T | null): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : parse(raw);
  } catch {
    return null;
  }
}

export function savedViewMode(): ViewMode {
  const fromResume = readResume().viewMode?.mode;
  if (fromResume) return fromResume;
  return legacy(LEGACY_VIEW_KEY, (raw) => ViewMode.safeParse(raw).data ?? null) ?? 'page';
}

export function rememberTurnByBars(pieceId: string, on: boolean): void {
  updateResume((s) => ({ ...s, turnByBars: { ...s.turnByBars, [pieceId]: { on, at: now() } } }));
}

export function savedTurnByBars(pieceId: string): boolean {
  return readResume().turnByBars[pieceId]?.on ?? false;
}

export function rememberLearnKey(on: boolean): void {
  updateResume((s) => ({ ...s, learnKey: { on, at: now() } }));
}

export function savedLearnKey(): boolean {
  return readResume().learnKey?.on ?? false;
}

export function rememberScoreFocus(on: boolean): void {
  updateResume((s) => ({ ...s, scoreFocus: { on, at: now() } }));
}

export function savedScoreFocus(): boolean {
  return readResume().scoreFocus?.on ?? false;
}

export function rememberLibrarySort(choice: SortChoice): void {
  updateResume((s) => ({ ...s, librarySort: { ...choice, at: now() } }));
}

export function savedLibrarySort(): SortChoice {
  const fromResume = readResume().librarySort;
  if (fromResume) return { sort: fromResume.sort, reversed: fromResume.reversed };
  const old = legacy(LEGACY_SORT_KEY, (raw) => {
    try {
      return SortChoice.safeParse(JSON.parse(raw)).data ?? null;
    } catch {
      return null;
    }
  });
  return old ?? DEFAULT_SORT;
}

export function savedTimer(pieceId: string): TimerSpot | null {
  const spot = readResume().timers[pieceId];
  return spot && spot.accumulatedMs > 0
    ? { accumulatedMs: spot.accumulatedMs, startedAt: spot.startedAt }
    : null;
}

export function shouldResumeTo(currentPath: string, state: ResumeState): string | null {
  const last = state.lastPath?.path;
  if (currentPath !== '/' || !last || last === '/') return null;
  return /^\/(piece\/[a-z0-9-]+(\/versions)?|log|tools)$/.test(last) ? last : null;
}

export const scoreKey = (pieceId: string, file: string): string => `${pieceId}/${file}`;
