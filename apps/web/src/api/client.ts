import {
  Annotations,
  FindImportResponse,
  FindSearchResponse,
  BestMark,
  type BookmarkMark,
  type FoundScore,
  type PdfImportRequest,
  type QuarterTurn,
  Health,
  Loops,
  FileFingering,
  FileHandMoves,
  Fingering,
  HandMoves,
  HardBits,
  type BasedOn,
  type ColdTry,
  type FingerChange,
  type HandMoveChange,
  type HardBit,
  type HardBitHand,
  MusicRef,
  type Loop,
  Piece,
  PracticeSession,
  PROBLEM_KEY_HEADER,
  ProblemReceipt,
  ProblemReportsState,
  ScoreRef,
  SettingsFile,
  Setlists,
  SyncStatus,
  TodayFacts,
  TrackRef,
  type MetronomeSave,
  type NewPracticeSession,
  type PieceDraft,
  type PiecePatch,
  type SetlistsSave,
  type AnnotationChanges,
} from '@pcaa/shared';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import type { RemovalReads } from '../piece/file-removal.ts';
import { createStaticApi, freshRemovalReads } from '../storage/static-backend.ts';
import { saves } from '../sync/saves.ts';
import { ApiError, AuthExpiredError, ChangedApiError } from './errors.ts';
import { IS_STATIC_MODE } from './mode.ts';

export { ApiError, AuthExpiredError, IS_STATIC_MODE };

export function checkAuthResponse(path: string, res: Response): void {
  const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
  const isRedirect =
    res.type === 'opaqueredirect' ||
    (res.status >= 300 && res.status < 400) ||
    (res.redirected &&
      typeof location !== 'undefined' &&
      res.url !== '' &&
      !res.url.startsWith(location.origin));
  const isHtml = res.ok && res.status !== 204 && contentType.includes('text/html');
  if (res.status === 401 || isRedirect || isHtml) {
    console.info('dewidebug auth expired', {
      path,
      status: res.status,
      type: res.type,
      contentType,
      redirected: res.redirected,
    });
    saves.setAuthExpired(true);
    throw new AuthExpiredError();
  }
}

const ErrorBody = z.object({
  error: z.string(),
  current: z.record(z.string(), z.unknown()).optional(),
});

async function failure(path: string, res: Response): Promise<ApiError> {
  const parsed = ErrorBody.safeParse(await res.json().catch(() => null));
  const message = parsed.success ? parsed.data.error : `${String(res.status)} ${res.statusText}`;
  console.info('dewidebug api error', { path, status: res.status, message });
  if (res.status === 409 && parsed.data?.current)
    return new ChangedApiError(message, parsed.data.current);
  return new ApiError(res.status, message);
}

async function request<S extends z.ZodType>(
  path: string,
  schema: S,
  init: RequestInit = {},
): Promise<z.output<S>> {
  const res = await fetch(path, { credentials: 'same-origin', redirect: 'manual', ...init });
  checkAuthResponse(path, res);
  if (!res.ok) throw await failure(path, res);
  saves.setAuthExpired(false);
  if (res.status === 204) return schema.parse(undefined);
  return schema.parse(await res.json());
}

const jsonInit = (method: string, body: unknown, keepalive = false): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
  keepalive,
});

function upload(file: File): RequestInit {
  return {
    method: 'POST',
    headers: {
      'x-file-name': encodeURIComponent(file.name),
      'content-type': file.type || 'application/octet-stream',
    },
    body: file,
  };
}

const withBasedOn = (setlists: Setlists, basedOn: BasedOn | undefined): SetlistsSave =>
  basedOn === undefined ? setlists : { ...setlists, basedOn };

function tracked<T>(label: string, promise: Promise<T>): Promise<T> {
  return saves.track(label, promise);
}

const enc = encodeURIComponent;

export type AnnotationLayer = 'notation' | 'falling';

const annotationsUrl = (id: string, file: string, layer: AnnotationLayer): string =>
  `/api/pieces/${enc(id)}/annotations/${enc(file)}${layer === 'falling' ? '/falling' : ''}`;

const httpFileUrl = (id: string, file: string) => `/api/pieces/${enc(id)}/files/${enc(file)}`;

const httpApi = {
  listPieces: () => request('/api/pieces', z.array(Piece)),
  getPiece: (id: string) => request(`/api/pieces/${enc(id)}`, Piece),
  createPiece: (draft: PieceDraft) =>
    tracked('new piece', request('/api/pieces', Piece, jsonInit('POST', draft))),
  patchPiece: (id: string, patch: PiecePatch, keepalive = false) =>
    tracked('piece', request(`/api/pieces/${enc(id)}`, Piece, jsonInit('PATCH', patch, keepalive))),
  deletePiece: (id: string) =>
    tracked('delete', request(`/api/pieces/${enc(id)}`, z.undefined(), { method: 'DELETE' })),
  forgetResumePiece: (id: string) =>
    request(`/api/resume/pieces/${enc(id)}`, z.undefined(), { method: 'DELETE' }),
  addBookmark: (id: string, mark: BookmarkMark) =>
    tracked('bookmark', request(`/api/pieces/${enc(id)}/bookmarks`, Piece, jsonInit('POST', mark))),
  deleteBookmark: (id: string, bookmark: string) =>
    tracked(
      'bookmark',
      request(`/api/pieces/${enc(id)}/bookmarks/${enc(bookmark)}`, Piece, { method: 'DELETE' }),
    ),
  putPageBars: (id: string, file: string, page: number, bars: number | null) =>
    tracked(
      'page bars',
      request(
        `/api/pieces/${enc(id)}/page-bars/${enc(file)}/${String(page)}`,
        Piece,
        jsonInit('PUT', { bars }),
      ),
    ),
  putBookmarkTarget: (id: string, bookmark: string, targetBpm: number | null) =>
    tracked(
      'hard spot',
      request(
        `/api/pieces/${enc(id)}/bookmarks/${enc(bookmark)}/target`,
        Piece,
        jsonInit('PUT', { targetBpm }),
      ),
    ),
  putBookmarkBest: (id: string, bookmark: string, bpm: number) =>
    tracked(
      'hard spot',
      request(
        `/api/pieces/${enc(id)}/bookmarks/${enc(bookmark)}/best`,
        Piece,
        jsonInit('PUT', { bpm }),
      ),
    ),
  uploadScore: (id: string, file: File) =>
    tracked('upload', request(`/api/pieces/${enc(id)}/scores`, ScoreRef, upload(file))),
  uploadTrack: (id: string, file: File) =>
    tracked('upload', request(`/api/pieces/${enc(id)}/tracks`, TrackRef, upload(file))),
  uploadMusic: (id: string, file: File) =>
    tracked('upload', request(`/api/pieces/${enc(id)}/music`, MusicRef, upload(file))),
  removeFile: (id: string, file: string) =>
    tracked(
      'remove file',
      request(`/api/pieces/${enc(id)}/files/${enc(file)}`, Piece, { method: 'DELETE' }),
    ),
  fileUrl: httpFileUrl,
  readFile: async (id: string, file: string): Promise<Uint8Array> => {
    const path = httpFileUrl(id, file);
    const res = await fetch(path, { credentials: 'same-origin', redirect: 'manual' });
    checkAuthResponse(path, res);
    if (!res.ok) throw new Error(`Could not fetch ${file}: ${String(res.status)}`);
    return new Uint8Array(await res.arrayBuffer());
  },
  resolveFileUrl: (id: string, file: string): Promise<string> =>
    Promise.resolve(httpFileUrl(id, file)),
  getAnnotations: (id: string, file: string, layer: AnnotationLayer = 'notation') =>
    request(annotationsUrl(id, file, layer), Annotations),
  changeAnnotations: (
    id: string,
    file: string,
    changes: AnnotationChanges,
    keepalive = false,
    layer: AnnotationLayer = 'notation',
  ) =>
    tracked(
      'drawing',
      request(annotationsUrl(id, file, layer), Annotations, jsonInit('PATCH', changes, keepalive)),
    ),
  turnPage: (id: string, file: string, page: number, turn: QuarterTurn) =>
    tracked(
      'page turn',
      request(
        `/api/pieces/${enc(id)}/annotations/${enc(file)}/turn`,
        Annotations,
        jsonInit('PUT', { page, turn }),
      ),
    ),
  importPdfMarks: (id: string, file: string, marks: PdfImportRequest) =>
    tracked(
      'drawing',
      request(
        `/api/pieces/${enc(id)}/annotations/${enc(file)}/import`,
        Annotations,
        jsonInit('POST', marks),
      ),
    ),
  getLoops: (id: string) => request(`/api/pieces/${enc(id)}/loops`, Loops),
  putLoop: (id: string, track: string, loop: Loop) =>
    tracked(
      'loops',
      request(`/api/pieces/${enc(id)}/loops/${enc(track)}`, Loops, jsonInit('POST', loop)),
    ),
  deleteLoop: (id: string, track: string, loopId: string) =>
    tracked(
      'loops',
      request(`/api/pieces/${enc(id)}/loops/${enc(track)}/${enc(loopId)}`, Loops, {
        method: 'DELETE',
      }),
    ),
  getSettings: () => request('/api/settings', SettingsFile.nullable()),
  putMetronome: (save: MetronomeSave, keepalive = false) =>
    tracked(
      'metronome',
      request('/api/settings/metronome', SettingsFile.nullable(), jsonInit('PUT', save, keepalive)),
    ),
  getHardBits: (id: string) => request(`/api/pieces/${enc(id)}/hard-bits`, HardBits),
  putHardBits: (id: string, file: string, bits: readonly HardBit[]) =>
    tracked(
      'hard bits',
      request(`/api/pieces/${enc(id)}/hard-bits/${enc(file)}`, HardBits, jsonInit('PUT', bits)),
    ),
  removeHardBit: (id: string, file: string, bit: string) =>
    tracked(
      'hard bits',
      request(`/api/pieces/${enc(id)}/hard-bits/${enc(file)}/${enc(bit)}`, HardBits, {
        method: 'DELETE',
      }),
    ),
  putHardBitBest: (
    id: string,
    file: string,
    bit: string,
    bestSpeed: number,
    hand: HardBitHand = 'both',
  ) =>
    tracked(
      'hard bits',
      request(
        `/api/pieces/${enc(id)}/hard-bits/${enc(file)}/${enc(bit)}/best`,
        HardBits,
        jsonInit('PUT', { bestSpeed, hand }),
      ),
    ),
  putHardBitCold: (id: string, file: string, bit: string, cold: ColdTry) =>
    tracked(
      'hard bits',
      request(
        `/api/pieces/${enc(id)}/hard-bits/${enc(file)}/${enc(bit)}/cold`,
        HardBits,
        jsonInit('PUT', cold),
      ),
    ),
  getFingering: (id: string) => request(`/api/pieces/${enc(id)}/fingering`, Fingering),
  putFinger: (id: string, file: string, change: FingerChange) =>
    tracked(
      'fingering',
      request(
        `/api/pieces/${enc(id)}/fingering/${enc(file)}`,
        FileFingering,
        jsonInit('PUT', change),
      ),
    ),
  getHands: (id: string) => request(`/api/pieces/${enc(id)}/hands`, HandMoves),
  putHands: (id: string, file: string, change: HandMoveChange) =>
    tracked(
      'hand moves',
      request(`/api/pieces/${enc(id)}/hands/${enc(file)}`, FileHandMoves, jsonInit('PUT', change)),
    ),
  getSetlists: () => request('/api/setlists', Setlists),
  putSetlists: (setlists: Setlists, basedOn?: BasedOn) =>
    tracked(
      'setlists',
      request('/api/setlists', Setlists, jsonInit('PUT', withBasedOn(setlists, basedOn))),
    ),
  addToSetlist: (setlist: string, pieceId: string) =>
    tracked(
      'setlists',
      request(`/api/setlists/${enc(setlist)}/pieces`, Setlists, jsonInit('POST', { pieceId })),
    ),
  removeFromSetlist: (setlist: string, pieceId: string) =>
    tracked(
      'setlists',
      request(`/api/setlists/${enc(setlist)}/pieces/${enc(pieceId)}`, Setlists, {
        method: 'DELETE',
      }),
    ),
  getToday: () => request('/api/today', TodayFacts),
  listSessions: (pieceId?: string) =>
    request(
      pieceId ? `/api/sessions?pieceId=${enc(pieceId)}` : '/api/sessions',
      z.array(PracticeSession),
    ),
  addSession: (session: NewPracticeSession, keepalive = false) =>
    tracked(
      'practice log',
      request('/api/sessions', PracticeSession, jsonInit('POST', session, keepalive)),
    ),
  listBests: (pieceId: string) => request(`/api/bests?pieceId=${enc(pieceId)}`, z.array(BestMark)),
  syncStatus: () => request('/api/sync', SyncStatus),
  flush: (reason: string, keepalive = false) =>
    request(`/api/sync/flush?reason=${enc(reason)}`, SyncStatus, { method: 'POST', keepalive }),
  findScores: (query: string) => request(`/api/find?q=${enc(query)}`, FindSearchResponse),
  findMusic: async (url: string): Promise<Uint8Array> => {
    const path = `/api/find/file?url=${enc(url)}`;
    const res = await fetch(path, { credentials: 'same-origin', redirect: 'manual' });
    checkAuthResponse(path, res);
    if (!res.ok) throw await failure(path, res);
    saves.setAuthExpired(false);
    return new Uint8Array(await res.arrayBuffer());
  },
  importFound: (result: FoundScore) =>
    tracked(
      'import',
      request('/api/find/import', FindImportResponse, jsonInit('POST', { result })),
    ),
  health: () => request('/healthz', Health),
};

const PROBLEM_TIMEOUT_MS = 60_000;

export const askForReportBox = (): Promise<ProblemReportsState> =>
  request('/api/problem-reports', ProblemReportsState);

export const sendProblemReport = (key: string, body: string): Promise<ProblemReceipt> =>
  request('/api/problem-reports', ProblemReceipt, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [PROBLEM_KEY_HEADER]: key },
    body,
    signal: AbortSignal.timeout(PROBLEM_TIMEOUT_MS),
  });

export type ApiClient = typeof httpApi;

export const api: ApiClient = IS_STATIC_MODE ? createStaticApi() : httpApi;

export const removalReads: RemovalReads = IS_STATIC_MODE ? freshRemovalReads() : httpApi;

export function useFileUrl(pieceId: string | null, file: string | null): string | null {
  const syncUrl = !IS_STATIC_MODE && pieceId && file ? api.fileUrl(pieceId, file) : null;
  const [resolved, setResolved] = useState<{ key: string; url: string } | null>(null);
  const key = pieceId && file ? `${pieceId}/${file}` : null;

  useEffect(() => {
    if (!IS_STATIC_MODE || !pieceId || !file || !key) return;
    let cancelled = false;
    void api
      .resolveFileUrl(pieceId, file)
      .then((url) => {
        if (!cancelled) setResolved({ key, url });
      })
      .catch(() => {
        if (!cancelled) setResolved(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pieceId, file, key]);

  if (!IS_STATIC_MODE) return syncUrl;
  return key && resolved?.key === key ? resolved.url : null;
}
