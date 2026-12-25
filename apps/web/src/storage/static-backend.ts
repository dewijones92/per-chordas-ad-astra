import {
  ChangedElsewhereError,
  chooseImportFiles,
  COMMONS_NAME,
  commonsSearchUrl,
  CoreRepo,
  emptyResume,
  FIND_QUERY_MAX,
  FIND_QUERY_MIN,
  FindImportResponse,
  FindSearchResponse,
  forgetPieceInResume,
  FRESH,
  importFilename,
  InvalidDataError,
  kindOfFile,
  LIBRARY_RESUME_FILE,
  liftForgotten,
  MAX_SCORE_BYTES,
  mergeResume,
  NotFoundError,
  parseCommons,
  Piece,
  readJsonFromStore,
  RejectedError,
  ResumeState,
  sourceOf,
  unzipLibrary,
  writeJsonToStore,
  type AnnotationChanges,
  type BasedOn,
  type BookmarkMark,
  type ColdTry,
  type FileName,
  type FileStore,
  type FingerChange,
  type FindImported,
  type FindSkipped,
  type FoundScore,
  type HandMoveChange,
  type HardBit,
  type HardBitHand,
  type Loop,
  type MetronomeSave,
  type NewPracticeSession,
  type PdfImportRequest,
  type PieceDraft,
  type PiecePatch,
  type QuarterTurn,
  type ReadOptions,
  type Setlists,
  type Slug,
  type StoredEntry,
  type SyncStatus,
} from '@pcaa/shared';
import { ApiError, AuthExpiredError, ChangedApiError } from '../api/errors.ts';
import type { RemovalReads } from '../piece/file-removal.ts';
import { strings, tips } from '../strings/en.ts';
import { saves } from '../sync/saves.ts';
import { browserGate } from './browser-gate.ts';
import {
  copyMissingToDrive,
  CopyToDriveError,
  type CopyProgress,
  type CopyReport,
} from './copy-to-drive.ts';
import {
  beginDriveSignIn,
  fetchDriveAccount,
  readCachedDriveAccount,
  readCachedToken,
  readDriveCopied,
  readSealedKey,
  refreshDriveToken,
  requestDriveToken,
  revokeDriveToken,
  revokeSealedKey,
  takeDriveSignInReturn,
  writeCachedDriveAccount,
  writeCachedToken,
  writeDriveCopied,
  writeSealedKey,
  type DriveAccount,
  type DriveSignInReturn,
} from './drive-auth.ts';
import { GoogleDriveFileStore } from './drive-store.ts';
import { createBrowserLocalStore } from './idb-store.ts';

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

export interface StaticStorageSnapshot {
  backend: 'local' | 'drive';
  driveConfigured: boolean;
  account: DriveAccount | null;
  rememberedAccount: DriveAccount | null;
  connecting: boolean;
  authExpired: boolean;
  error: string | null;
  notice: string | null;
  version: number;
}

function configuredClientId(): string {
  const raw: unknown = import.meta.env['VITE_GOOGLE_CLIENT_ID'];
  return typeof raw === 'string' ? raw.trim() : '';
}

function configuredDriveAuthUrl(): string {
  const raw: unknown = import.meta.env['VITE_DRIVE_AUTH_URL'];
  return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
}

function currentHash(): string {
  return typeof window === 'undefined' ? '' : window.location.hash;
}

function replaceHash(hash: string): void {
  if (typeof window === 'undefined') return;
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, '', `${pathname}${search}${hash}`);
}

function mimeFor(file: string): string {
  const lower = file.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.mid') || lower.endsWith('.midi')) return 'audio/midi';
  return 'application/octet-stream';
}

function wrapRepoError(error: unknown): never {
  if (error instanceof AuthExpiredError || error instanceof ApiError) throw error;
  if (error instanceof NotFoundError) throw new ApiError(404, error.message);
  if (error instanceof RejectedError) throw new ApiError(400, error.message);
  if (error instanceof ChangedElsewhereError)
    throw new ChangedApiError(error.message, error.current);
  throw error instanceof Error ? error : new Error(String(error));
}

function connectErrorText(error: unknown): string {
  if (error instanceof CopyToDriveError) {
    return tips.storage.copyFailed(error.copied, error.total, error.reason);
  }
  return error instanceof Error ? error.message : String(error);
}

function browserLogger() {
  return {
    debug(_obj: Record<string, unknown>, _msg: string) {
      return undefined;
    },
    info(obj: Record<string, unknown>, msg: string) {
      console.info(msg, obj);
    },
    warn(obj: Record<string, unknown>, msg: string) {
      console.warn(msg, obj);
    },
    error(obj: Record<string, unknown>, msg: string) {
      console.error(msg, obj);
    },
  };
}

interface WaitingPlace {
  store: FileStore;
  incoming: ResumeState;
  saved: Promise<ResumeState>;
}

const PIECE_FILE = /^pieces\/([^/]+)\/piece\.json$/;

function createdAtOf(pieceJson: string | null): string | null {
  if (pieceJson === null) return null;
  try {
    return Piece.parse(JSON.parse(pieceJson)).createdAt;
  } catch {
    return null;
  }
}

export class StaticStorageManager {
  private readonly localStore = createBrowserLocalStore();
  private readonly localGate = browserGate();
  private driveStore: GoogleDriveFileStore | null = null;
  private activeStore: FileStore;
  private repo: CoreRepo;
  private readonly blobUrls = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private accessToken: string | null = null;
  private tokenRenewal: Promise<string> | null = null;
  private resumeQueue: Promise<unknown> = Promise.resolve();
  private waitingPlace: WaitingPlace | null = null;
  private state: StaticStorageSnapshot;

  constructor(
    private readonly clientId: string = configuredClientId(),
    private readonly authUrl: string = configuredDriveAuthUrl(),
  ) {
    const signInReturn =
      this.clientId !== '' && this.authUrl !== '' ? takeDriveSignInReturn(currentHash()) : null;
    if (signInReturn !== null) replaceHash(signInReturn.returnTo);
    if (signInReturn?.kind === 'signed-in') {
      writeCachedToken(signInReturn.accessToken, signInReturn.expiresInSec);
      if (signInReturn.sealed !== null) writeSealedKey(signInReturn.sealed);
    }
    const remembered = readCachedDriveAccount();
    const cachedToken = this.clientId !== '' ? readCachedToken() : null;
    const staysSignedIn = this.authUrl !== '' && readSealedKey() !== null;
    if ((cachedToken || staysSignedIn) && remembered && signInReturn === null) {
      this.accessToken = cachedToken;
      this.driveStore = this.createDriveStore();
      this.activeStore = this.driveStore;
      this.state = {
        backend: 'drive',
        driveConfigured: true,
        account: remembered,
        rememberedAccount: remembered,
        connecting: false,
        authExpired: false,
        error: null,
        notice: null,
        version: 0,
      };
    } else {
      this.activeStore = this.localStore;
      this.state = {
        backend: 'local',
        driveConfigured: this.clientId !== '',
        account: null,
        rememberedAccount: this.clientId !== '' ? remembered : null,
        connecting: false,
        authExpired: false,
        error: null,
        notice: null,
        version: 0,
      };
    }
    this.repo = this.makeRepo(this.activeStore);
    if (signInReturn !== null) void this.finishSignIn(signInReturn);
  }

  private async finishSignIn(signInReturn: DriveSignInReturn): Promise<void> {
    if (signInReturn.kind === 'failed') {
      console.warn('dewidebug drive sign-in came back without a pass', {
        reason: signInReturn.reason,
      });
      this.update({ error: tips.storage.signInFailed(signInReturn.reason) });
      return;
    }
    console.info('dewidebug drive sign-in came back', {
      staysSignedIn: signInReturn.sealed !== null,
      returnTo: signInReturn.returnTo,
    });
    this.update({ connecting: true, error: null, notice: null });
    try {
      await this.adoptDrive(signInReturn.accessToken);
    } catch (error) {
      console.warn('dewidebug drive sign-in could not finish', { error: String(error) });
      this.update({ connecting: false, error: connectErrorText(error) });
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): StaticStorageSnapshot => this.state;

  getRepo(): CoreRepo {
    return this.repo;
  }

  getStore(): FileStore {
    return this.activeStore;
  }

  async connectDrive(): Promise<void> {
    if (this.clientId === '') {
      this.update({ error: 'Google Drive client ID is not configured for this build' });
      return;
    }
    if (this.authUrl !== '') {
      this.update({ error: null, notice: null });
      beginDriveSignIn(this.authUrl, currentHash() || '#/');
      return;
    }
    this.update({ connecting: true, error: null, notice: null });
    try {
      const { accessToken, expiresInSec } = await requestDriveToken(this.clientId, true);
      writeCachedToken(accessToken, expiresInSec);
      await this.adoptDrive(accessToken);
    } catch (error) {
      console.warn('dewidebug drive connect failed', { error: String(error) });
      this.update({ connecting: false, error: connectErrorText(error) });
    }
  }

  private async adoptDrive(accessToken: string): Promise<void> {
    this.accessToken = accessToken;
    const account = await fetchDriveAccount(accessToken);
    writeCachedDriveAccount(account);
    const drive = this.createDriveStore();
    let report: CopyReport | null = null;
    if (readDriveCopied(account)) {
      console.info('dewidebug drive connect: this browser was already copied to this account', {
        email: account.email,
      });
    } else {
      report = await copyMissingToDrive(this.localStore, drive);
      writeDriveCopied(account, true);
    }
    this.driveStore = drive;
    this.activeStore = drive;
    this.repo = this.makeRepo(drive);
    this.revokeBlobUrls();
    saves.setAuthExpired(false);
    this.update({
      backend: 'drive',
      account,
      rememberedAccount: account,
      connecting: false,
      authExpired: false,
      error: null,
      notice:
        report !== null && report.copied + report.alreadyThere > 0
          ? strings.storage.copiedToDrive(report.copied, report.alreadyThere)
          : null,
      version: this.state.version + 1,
    });
  }

  disconnectDrive(): void {
    if (this.state.account) writeDriveCopied(this.state.account, false);
    const sealed = readSealedKey();
    if (sealed !== null && this.authUrl !== '') void revokeSealedKey(this.authUrl, sealed);
    writeSealedKey(null);
    revokeDriveToken(this.accessToken);
    this.accessToken = null;
    this.driveStore?.clearCache();
    this.driveStore = null;
    this.activeStore = this.localStore;
    this.repo = this.makeRepo(this.localStore);
    this.revokeBlobUrls();
    saves.setAuthExpired(false);
    this.update({
      backend: 'local',
      account: null,
      rememberedAccount: null,
      connecting: false,
      authExpired: false,
      error: null,
      notice: null,
      version: this.state.version + 1,
    });
  }

  async importLibrary(zip: Uint8Array, onProgress?: CopyProgress): Promise<CopyReport> {
    const entries = unzipLibrary(zip);
    const resume = entries.find((entry) => entry.path === LIBRARY_RESUME_FILE);
    const files = entries.filter((entry) => entry !== resume);
    console.info('dewidebug library import read', {
      files: files.length,
      resume: resume !== undefined,
      backend: this.state.backend,
    });
    let report: CopyReport;
    try {
      report = await copyMissingToDrive(
        { exportEntries: () => Promise.resolve(files) },
        this.activeStore,
        onProgress,
      );
    } catch (error) {
      if (error instanceof CopyToDriveError) {
        throw new Error(tips.libraryZip.importStopped(error.copied, error.total, error.reason), {
          cause: error,
        });
      }
      throw error;
    }
    if (resume?.kind === 'text') {
      let json: unknown;
      try {
        json = JSON.parse(resume.text);
      } catch {
        json = undefined;
      }
      const place = ResumeState.safeParse(json);
      if (place.success) await this.restoreImportedPlace(place.data, files);
      else console.warn('dewidebug library import: its resume.json is not valid; place not taken');
    }
    console.info('dewidebug library import finished', { ...report, backend: this.state.backend });
    this.driveStore?.clearCache();
    this.revokeBlobUrls();
    this.update({ error: null, version: this.state.version + 1 });
    return report;
  }

  refresh(): void {
    this.driveStore?.clearCache();
    this.revokeBlobUrls();
    this.update({ error: null, notice: null, version: this.state.version + 1 });
  }

  async resolveFileUrl(id: string, file: string): Promise<string> {
    const key = `${String(this.state.version)}:${id}:${file}`;
    const cached = this.blobUrls.get(key);
    if (cached) return cached;
    const bytes = await this.readFileBytes(id, file);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeFor(file) }));
    this.blobUrls.set(key, url);
    return url;
  }

  async readFileBytes(id: string, file: string): Promise<Uint8Array> {
    try {
      return await this.repo.readFileBytes(id as Slug, file as FileName);
    } catch (error) {
      wrapRepoError(error);
    }
  }

  evictFileUrl(id: string, file?: string): void {
    const prefix =
      file === undefined
        ? `${String(this.state.version)}:${id}:`
        : `${String(this.state.version)}:${id}:${file}`;
    for (const [key, url] of [...this.blobUrls.entries()]) {
      if (file === undefined ? key.startsWith(prefix) : key === prefix) {
        URL.revokeObjectURL(url);
        this.blobUrls.delete(key);
      }
    }
  }

  getResume(): Promise<ResumeState> {
    return this.readResume(this.activeStore);
  }

  mergeResumeState(incoming: ResumeState): Promise<ResumeState> {
    const waiting = this.waitingPlace;
    if (waiting?.store === this.activeStore) {
      waiting.incoming = mergeResume(waiting.incoming, incoming);
      return waiting.saved;
    }
    const mine: WaitingPlace = {
      store: this.activeStore,
      incoming,
      saved: Promise.resolve(incoming),
    };
    const taken = () => {
      if (this.waitingPlace === mine) this.waitingPlace = null;
    };
    mine.saved = this.changeResume((stored) => {
      taken();
      return mergeResume(stored, mine.incoming);
    });
    mine.saved.catch(taken);
    this.waitingPlace = mine;
    return mine.saved;
  }

  async forgetPieceResume(pieceId: string): Promise<void> {
    await this.changeResume((stored) => forgetPieceInResume(stored, pieceId, Date.now()));
    console.info('dewidebug static resume forgot a piece; older places for it are dropped', {
      pieceId,
    });
  }

  private async restoreImportedPlace(
    place: ResumeState,
    files: readonly StoredEntry[],
  ): Promise<void> {
    const store = this.activeStore;
    const marked = new Set(Object.keys((await this.readResume(store, FRESH)).forgotten));
    const back = new Set<string>();
    for (const entry of files) {
      const id = PIECE_FILE.exec(entry.path)?.[1];
      if (id === undefined || !marked.has(id) || entry.kind !== 'text') continue;
      const here = createdAtOf(await store.readText(['pieces', id, 'piece.json'], FRESH));
      if (here !== null && here === createdAtOf(entry.text)) back.add(id);
    }
    console.info('dewidebug library import: deleted pieces that are back get their place back', {
      marked: marked.size,
      back: [...back],
    });
    await this.changeResume((stored) =>
      mergeResume(liftForgotten(stored, back), { ...place, forgotten: {} }),
    );
  }

  private changeResume(change: (stored: ResumeState) => ResumeState): Promise<ResumeState> {
    const store = this.activeStore;
    const run = this.resumeQueue.then(async () => {
      const next = change(await this.readResume(store, FRESH));
      await writeJsonToStore(store, ['resume.json'], next);
      return next;
    });
    this.resumeQueue = run.catch(() => undefined);
    return run;
  }

  private async readResume(store: FileStore, options?: ReadOptions): Promise<ResumeState> {
    try {
      return await readJsonFromStore(store, ['resume.json'], ResumeState, emptyResume, options);
    } catch (error) {
      if (error instanceof InvalidDataError) {
        console.warn('dewidebug resume.json is not valid; treating it as empty', {
          error: error.message,
        });
        return emptyResume();
      }
      console.warn('dewidebug resume.json could not be read; not treating it as empty', {
        error: String(error),
      });
      throw error;
    }
  }

  private createDriveStore(): GoogleDriveFileStore {
    return new GoogleDriveFileStore({
      getToken: () => this.currentToken(),
      onUnauthorized: () => {
        if (this.canRenewSilently()) {
          this.accessToken = null;
          writeCachedToken(null);
          return true;
        }
        this.markAuthExpired();
        return false;
      },
    });
  }

  private canRenewSilently(): boolean {
    return this.authUrl !== '' && readSealedKey() !== null;
  }

  private currentToken(): Promise<string> {
    const cached = readCachedToken();
    if (cached) return Promise.resolve(cached);
    const sealed = this.authUrl !== '' ? readSealedKey() : null;
    if (sealed !== null) {
      this.tokenRenewal ??= this.renewToken(sealed).finally(() => {
        this.tokenRenewal = null;
      });
      return this.tokenRenewal;
    }
    if (this.accessToken) return Promise.resolve(this.accessToken);
    this.markAuthExpired();
    return Promise.reject(new AuthExpiredError('Google Drive sign-in expired'));
  }

  private async renewToken(sealed: string): Promise<string> {
    try {
      const { accessToken, expiresInSec } = await refreshDriveToken(this.authUrl, sealed);
      writeCachedToken(accessToken, expiresInSec);
      this.accessToken = accessToken;
      console.info('dewidebug drive pass renewed quietly', { expiresInSec });
      if (this.state.authExpired) {
        saves.setAuthExpired(false);
        this.update({ authExpired: false });
      }
      return accessToken;
    } catch (error) {
      console.warn('dewidebug drive pass could not be renewed', {
        signedOut: error instanceof AuthExpiredError,
        error: String(error),
      });
      if (error instanceof AuthExpiredError) {
        writeSealedKey(null);
        this.markAuthExpired();
      }
      throw error;
    }
  }

  private markAuthExpired(): void {
    this.accessToken = null;
    writeCachedToken(null);
    saves.setAuthExpired(true);
    this.update({ authExpired: true });
  }

  private makeRepo(store: FileStore): CoreRepo {
    return new CoreRepo({
      store,
      log: browserLogger(),
      ...(store === this.localStore ? { gate: this.localGate } : {}),
    });
  }

  private revokeBlobUrls(): void {
    for (const url of this.blobUrls.values()) URL.revokeObjectURL(url);
    this.blobUrls.clear();
  }

  private update(patch: Partial<StaticStorageSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
}

export const staticStorage = new StaticStorageManager();

async function runRepo<T>(fn: (repo: CoreRepo) => Promise<T>): Promise<T> {
  try {
    return await fn(staticStorage.getRepo());
  } catch (error) {
    wrapRepoError(error);
  }
}

function tracked<T>(label: string, fn: () => Promise<T>): Promise<T> {
  return saves.track(label, fn());
}

async function searchCommonsBrowser(rawQuery: string): Promise<FindSearchResponse> {
  const query = rawQuery.replace(/\s+/g, ' ').trim();
  if (query.length < FIND_QUERY_MIN || query.length > FIND_QUERY_MAX) {
    throw new ApiError(
      400,
      `Search for between ${String(FIND_QUERY_MIN)} and ${String(FIND_QUERY_MAX)} characters`,
    );
  }
  try {
    const res = await fetch(commonsSearchUrl(COMMONS_API, query, true), {
      headers: { accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`${String(res.status)} ${res.statusText}`);
    const parsed = parseCommons(await res.json());
    return FindSearchResponse.parse({
      query,
      results: parsed.results,
      sources: [
        {
          source: 'commons',
          name: COMMONS_NAME,
          ok: true,
          count: parsed.results.length,
          hidden: parsed.hidden,
          error: null,
        },
      ],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return FindSearchResponse.parse({
      query,
      results: [],
      sources: [
        {
          source: 'commons',
          name: COMMONS_NAME,
          ok: false,
          count: 0,
          hidden: 0,
          error: message,
        },
      ],
    });
  }
}

async function importFoundBrowser(result: FoundScore): Promise<FindImportResponse> {
  const choice = chooseImportFiles(result.files);
  const skipped: FindSkipped[] = [];
  const ready: {
    file: NonNullable<typeof choice.score>;
    kind: 'score' | 'music';
    bytes: Uint8Array;
  }[] = [];
  for (const [kind, file] of [
    ['score', choice.score],
    ['music', choice.music],
  ] as const) {
    if (!file) continue;
    try {
      const res = await fetch(file.url);
      if (!res.ok) throw new Error(`${String(res.status)} ${res.statusText}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (kind === 'score' && bytes.byteLength > MAX_SCORE_BYTES) {
        throw new Error('File is too large');
      }
      ready.push({ file, kind, bytes });
    } catch (error) {
      skipped.push({
        label: file.label,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (ready.length === 0) {
    throw new ApiError(502, skipped[0]?.reason ?? 'This result has no file the app can import');
  }
  const repo = staticStorage.getRepo();
  const piece = await repo.createPiece({
    title: result.title,
    artist: result.composer,
    source: sourceOf(result),
  });
  const imported: FindImported[] = [];
  for (const item of ready) {
    const name = importFilename(result, item.file);
    try {
      if (item.kind === 'score') await repo.addScore(piece.id, name, item.bytes);
      else await repo.addMusic(piece.id, name, item.bytes);
      imported.push({ ext: item.file.ext, label: item.file.label });
    } catch (error) {
      skipped.push({
        label: item.file.label,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (imported.length === 0) {
    await repo.deletePiece(piece.id);
    throw new ApiError(502, skipped[0]?.reason ?? 'Could not store any downloaded file');
  }
  const updated = await repo.getPiece(piece.id);
  return FindImportResponse.parse({ piece: updated, imported, skipped });
}

type RunRepo = <T>(fn: (repo: CoreRepo) => Promise<T>) => Promise<T>;

export const freshRemovalReads = (run: RunRepo = runRepo): RemovalReads => ({
  getPiece: (id) => run((r) => r.getPiece(id as Slug, FRESH)),
  getAnnotations: (id, file, layer) =>
    run((r) =>
      layer === 'falling'
        ? r.getFallingDrawings(id as Slug, file as FileName, FRESH)
        : r.getAnnotations(id as Slug, file as FileName, FRESH),
    ),
  getLoops: (id) => run((r) => r.getLoops(id as Slug, FRESH)),
  getHardBits: (id) => run((r) => r.getHardBits(id as Slug, undefined, FRESH)),
  getFingering: (id) => run((r) => r.getFingering(id as Slug, FRESH)),
  getHands: (id) => run((r) => r.getHands(id as Slug, FRESH)),
});

export function createStaticApi() {
  return {
    listPieces: () => runRepo((r) => r.listPieces()),
    getPiece: (id: string) => runRepo((r) => r.getPiece(id as Slug)),
    createPiece: (draft: PieceDraft) =>
      tracked('new piece', () => runRepo((r) => r.createPiece(draft))),
    patchPiece: (id: string, patch: PiecePatch, _keepalive = false) =>
      tracked('piece', () => runRepo((r) => r.updatePiece(id as Slug, patch))),
    deletePiece: (id: string) =>
      tracked('delete', async () => {
        await runRepo((r) => r.deletePiece(id as Slug));
        staticStorage.evictFileUrl(id);
        try {
          await staticStorage.forgetPieceResume(id);
        } catch (error) {
          console.warn('dewidebug static piece deleted but its resume state could not be pruned', {
            id,
            error: String(error),
          });
        }
        return undefined;
      }),
    forgetResumePiece: async (id: string) => {
      if (await runRepo((r) => r.pieceExists(id as Slug))) {
        console.warn('dewidebug static resume forget refused: the piece still exists', { id });
        throw new ApiError(422, `Piece ${id} still exists`);
      }
      await staticStorage.forgetPieceResume(id);
      return undefined;
    },
    addBookmark: (id: string, mark: BookmarkMark) =>
      tracked('bookmark', () => runRepo((r) => r.putBookmark(id as Slug, mark))),
    deleteBookmark: (id: string, bookmark: string) =>
      tracked('bookmark', () => runRepo((r) => r.removeBookmark(id as Slug, bookmark))),
    putPageBars: (id: string, file: string, page: number, bars: number | null) =>
      tracked('page bars', () => runRepo((r) => r.putPageBars(id as Slug, file, page, { bars }))),
    putBookmarkTarget: (id: string, bookmark: string, targetBpm: number | null) =>
      tracked('hard spot', () =>
        runRepo((r) => r.putBookmarkTarget(id as Slug, bookmark, { targetBpm })),
      ),
    putBookmarkBest: (id: string, bookmark: string, bpm: number) =>
      tracked('hard spot', () => runRepo((r) => r.putBookmarkBest(id as Slug, bookmark, { bpm }))),
    uploadScore: (id: string, file: File) =>
      tracked('upload', () => runRepo((r) => r.addScore(id as Slug, file.name, file))),
    uploadTrack: (id: string, file: File) =>
      tracked('upload', () => runRepo((r) => r.addTrack(id as Slug, file.name, file))),
    uploadMusic: (id: string, file: File) =>
      tracked('upload', () => runRepo((r) => r.addMusic(id as Slug, file.name, file))),
    removeFile: (id: string, file: string) =>
      tracked('remove file', async () => {
        const piece = await runRepo((r) => r.removeFile(id as Slug, file as FileName));
        staticStorage.evictFileUrl(id, file);
        return piece;
      }),
    fileUrl: (_id: string, _file: string) => '',
    readFile: (id: string, file: string) => staticStorage.readFileBytes(id, file),
    resolveFileUrl: (id: string, file: string) => staticStorage.resolveFileUrl(id, file),
    getAnnotations: (id: string, file: string, layer: 'notation' | 'falling' = 'notation') =>
      runRepo((r) =>
        layer === 'falling'
          ? r.getFallingDrawings(id as Slug, file as FileName)
          : r.getAnnotations(id as Slug, file as FileName),
      ),
    changeAnnotations: (
      id: string,
      file: string,
      changes: AnnotationChanges,
      _keepalive = false,
      layer: 'notation' | 'falling' = 'notation',
    ) =>
      tracked('drawing', () =>
        runRepo((r) =>
          layer === 'falling'
            ? r.changeFallingDrawings(id as Slug, file as FileName, changes)
            : r.changeAnnotations(id as Slug, file as FileName, changes),
        ),
      ),
    turnPage: (id: string, file: string, page: number, turn: QuarterTurn) =>
      tracked('page turn', () =>
        runRepo((r) => r.turnPage(id as Slug, file as FileName, { page, turn })),
      ),
    importPdfMarks: (id: string, file: string, marks: PdfImportRequest) =>
      tracked('drawing', () =>
        runRepo((r) => r.importPdfMarks(id as Slug, file as FileName, marks)),
      ),
    getLoops: (id: string) => runRepo((r) => r.getLoops(id as Slug)),
    putLoop: (id: string, track: string, loop: Loop) =>
      tracked('loops', () => runRepo((r) => r.putLoop(id as Slug, track as FileName, loop))),
    deleteLoop: (id: string, track: string, loopId: string) =>
      tracked('loops', () => runRepo((r) => r.removeLoop(id as Slug, track as FileName, loopId))),
    getSettings: () => runRepo((r) => r.getSettings()),
    putMetronome: (save: MetronomeSave, _keepalive = false) =>
      tracked('metronome', () => runRepo((r) => r.putMetronome(save))),
    getHardBits: (id: string) => runRepo((r) => r.getHardBits(id as Slug)),
    putHardBits: (id: string, file: string, bits: readonly HardBit[]) =>
      tracked('hard bits', () =>
        runRepo((r) => r.putFileHardBits(id as Slug, file as FileName, bits)),
      ),
    removeHardBit: (id: string, file: string, bit: string) =>
      tracked('hard bits', () =>
        runRepo((r) => r.removeHardBit(id as Slug, file as FileName, bit)),
      ),
    putHardBitBest: (
      id: string,
      file: string,
      bit: string,
      bestSpeed: number,
      hand: HardBitHand = 'both',
    ) =>
      tracked('hard bits', () =>
        runRepo((r) => r.putHardBitBest(id as Slug, file as FileName, bit, { bestSpeed, hand })),
      ),
    putHardBitCold: (id: string, file: string, bit: string, cold: ColdTry) =>
      tracked('hard bits', () =>
        runRepo((r) => r.putHardBitCold(id as Slug, file as FileName, bit, cold)),
      ),
    getFingering: (id: string) => runRepo((r) => r.getFingering(id as Slug)),
    putFinger: (id: string, file: string, change: FingerChange) =>
      tracked('fingering', () => runRepo((r) => r.putFinger(id as Slug, file as FileName, change))),
    getHands: (id: string) => runRepo((r) => r.getHands(id as Slug)),
    putHands: (id: string, file: string, change: HandMoveChange) =>
      tracked('hand moves', () => runRepo((r) => r.putHands(id as Slug, file as FileName, change))),
    getSetlists: () => runRepo((r) => r.getSetlists()),
    putSetlists: (setlists: Setlists, basedOn?: BasedOn) =>
      tracked('setlists', () => runRepo((r) => r.putSetlists({ ...setlists, basedOn }))),
    addToSetlist: (setlist: string, pieceId: string) =>
      tracked('setlists', () => runRepo((r) => r.addToSetlist(setlist, { pieceId }))),
    removeFromSetlist: (setlist: string, pieceId: string) =>
      tracked('setlists', () => runRepo((r) => r.removeFromSetlist(setlist, pieceId as Slug))),
    getToday: () => runRepo((r) => r.getTodayFacts()),
    listSessions: (pieceId?: string) =>
      runRepo((r) => r.listSessions(pieceId === undefined ? {} : { pieceId: pieceId as Slug })),
    addSession: (session: NewPracticeSession, _keepalive = false) =>
      tracked('practice log', () => runRepo((r) => r.addSession(session))),
    listBests: (pieceId: string) => runRepo((r) => r.listBests({ pieceId: pieceId as Slug })),
    syncStatus: (): Promise<SyncStatus> =>
      Promise.resolve({
        phase: 'clean',
        pendingChanges: 0,
        unpushedCommits: 0,
        lastCommitAt: null,
        lastPushAt: null,
        lastError: null,
        nextRetryAt: null,
      }),
    flush: (reason: string, keepalive = false): Promise<SyncStatus> => {
      console.info('dewidebug static flush: every write is already stored, nothing to refresh', {
        reason,
        keepalive,
        version: staticStorage.getSnapshot().version,
      });
      return Promise.resolve({
        phase: 'clean',
        pendingChanges: 0,
        unpushedCommits: 0,
        lastCommitAt: null,
        lastPushAt: null,
        lastError: null,
        nextRetryAt: null,
      });
    },
    findScores: (query: string) => searchCommonsBrowser(query),
    findMusic: async (url: string): Promise<Uint8Array> => {
      const res = await fetch(url);
      if (!res.ok) throw new ApiError(res.status, `${String(res.status)} ${res.statusText}`);
      return new Uint8Array(await res.arrayBuffer());
    },
    importFound: (result: FoundScore) => tracked('import', () => importFoundBrowser(result)),
    health: () =>
      Promise.resolve({
        ok: true as const,
        version: 'static',
        sync: {
          phase: 'clean' as const,
          pendingChanges: 0,
          unpushedCommits: 0,
          lastCommitAt: null,
          lastPushAt: null,
          lastError: null,
          nextRetryAt: null,
        },
      }),
  };
}

export function isKnownMediaFile(file: string): boolean {
  return kindOfFile(file) !== null;
}
