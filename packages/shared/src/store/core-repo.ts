import { applyAnnotationChanges } from '../annotation-changes.ts';
import { coldDue } from '../cold.ts';
import {
  AUDIO_EXTENSIONS,
  extensionOf,
  isMidi,
  isMidiFile,
  isZip,
  kindOfFile,
  MUSIC_EXTENSIONS,
  ZIPPED_MUSIC_EXTENSIONS,
  type FileKind,
} from '../files.ts';
import { newId } from '../ids.ts';
import {
  applyNoteEdits,
  type NoteEdit,
  type NoteOverlayDoc,
  type NoteOverlayFile,
} from '../note-overlay.ts';
import { MetronomeSave, SettingsFile, speedPercent, type MetronomeSettings } from '../prefs.ts';
import {
  AnnotationChanges,
  Annotations,
  BestMark,
  BookmarkBest,
  BookmarkMark,
  BookmarkTarget,
  ColdTry,
  emptyAnnotations,
  FingerChange,
  Fingering,
  HandMoveChange,
  HandMoves,
  HardBit,
  HardBitBest,
  HardBits,
  Loop,
  Loops,
  MAX_MUSIC_BYTES,
  MAX_SCORE_BYTES,
  MAX_TRACK_BYTES,
  PageBarsPut,
  PageNumber,
  PageTurnRequest,
  PdfImportRequest,
  Piece,
  PieceDraft,
  PIECE_DRAFTS,
  PiecePatch,
  PracticeSession,
  SetlistPieceAdd,
  Setlists,
  SetlistsSave,
  Slug,
  type DescribeFile,
  type FileFingering,
  type FileHandMoves,
  type FileName,
  type FileSourceEdit,
  type FingerText,
  type HardBitHand,
  type MusicRef,
  type NewPracticeSession,
  type NoteHand,
  type PieceDraftField,
  type PieceSource,
  type ScoreRef,
  type TrackRef,
} from '../schemas.ts';
import { safeFileName, uniqueSlug } from '../slug.ts';
import { applySourceEdit, formatStars } from '../source.ts';
import { bitKey, isWarmUp, type TodayFacts, type TodayPiece, type TodaySpot } from '../today.ts';
import { changedElsewhere, type BasedOn } from '../versions.ts';
import {
  ChangedElsewhereError,
  FRESH,
  NOOP_CHANGES,
  NotFoundError,
  PASSTHROUGH_GATE,
  readJsonFromStore,
  RejectedError,
  writeJsonToStore,
  type ChangeRecorder,
  type FileStore,
  type ReadOptions,
  type RepoGateLike,
  type RepoLogger,
  type UploadRules,
  type UploadSource,
} from './file-store.ts';
import {
  bestFor,
  bookmarkBestFor,
  coldFor,
  hardBitsFor,
  mergeHardBitsFrom,
  pieceFor,
  SOLE_USER,
  withBest,
  withBookmarkBest,
  withCold,
  type Person,
} from './person.ts';

export interface CoreRepoOptions {
  store: FileStore;
  changes?: ChangeRecorder;
  log?: RepoLogger;
  now?: () => Date;
  gate?: RepoGateLike;
}

const NOOP_LOGGER: RepoLogger = {
  debug() {
    return undefined;
  },
  info() {
    return undefined;
  },
  warn() {
    return undefined;
  },
  error() {
    return undefined;
  },
};

export function musicHeadProblem(name: string, head: Uint8Array): RejectedError | null {
  const ext = extensionOf(name);
  if ((ZIPPED_MUSIC_EXTENSIONS as readonly string[]).includes(ext)) {
    return isZip(head) ? null : new RejectedError(`That .${ext} file is not a zip archive`);
  }
  if (isMidiFile(name)) {
    return isMidi(head) ? null : new RejectedError(`That .${ext} file is not a MIDI file`);
  }
  const text = new TextDecoder()
    .decode(head.subarray(0, 64))
    .replace(/^\uFEFF/, '')
    .trimStart();
  return text.startsWith('<') ? null : new RejectedError(`That .${ext} file is not XML`);
}

const ascii = (head: Uint8Array, from: number, to: number): string =>
  String.fromCharCode(...head.subarray(from, to));

const AUDIO_HEADS: Record<string, { label: string; matches: (head: Uint8Array) => boolean }> = {
  mp3: {
    label: 'an MP3',
    matches: (head) =>
      ascii(head, 0, 3) === 'ID3' || (head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0),
  },
  m4a: { label: 'an M4A', matches: (head) => ascii(head, 4, 8) === 'ftyp' },
  ogg: { label: 'an Ogg', matches: (head) => ascii(head, 0, 4) === 'OggS' },
  wav: {
    label: 'a WAV',
    matches: (head) => ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WAVE',
  },
  flac: { label: 'a FLAC', matches: (head) => ascii(head, 0, 4) === 'fLaC' },
};

export function audioHeadProblem(name: string, head: Uint8Array): RejectedError | null {
  const ext = extensionOf(name);
  const rule = AUDIO_HEADS[ext];
  if (!rule || rule.matches(head)) return null;
  return new RejectedError(`That .${ext} file is not ${rule.label} audio file`);
}

export function scoreHeadProblem(head: Uint8Array): RejectedError | null {
  return new TextDecoder().decode(head.subarray(0, 5)) === '%PDF-'
    ? null
    : new RejectedError('That file is not a PDF');
}

export function kindOf(file: FileName): FileKind {
  return kindOfFile(file) ?? 'tracks';
}

const HardBitList = HardBit.array().max(100);

export function describeHardBits(before: readonly HardBit[], after: readonly HardBit[]): string {
  const old = new Map(before.map((b) => [b.id, b]));
  const added = after.filter((b) => !old.has(b.id));
  const removed = before.filter((b) => !after.some((a) => a.id === b.id));
  const faster = after.filter((b) => (old.get(b.id)?.bestSpeed ?? b.bestSpeed) < b.bestSpeed);
  const percent = (s: number) => `${String(speedPercent(s))}%`;
  if (added.length === 1 && removed.length === 0 && added[0])
    return `Mark hard bit '${added[0].name}'`;
  if (removed.length === 1 && added.length === 0 && removed[0])
    return `Remove hard bit '${removed[0].name}'`;
  if (faster.length === 1 && added.length === 0 && removed.length === 0 && faster[0]) {
    return `Hard bit '${faster[0].name}' up to ${percent(faster[0].bestSpeed)}`;
  }
  return 'Update hard bits';
}

const audioList = AUDIO_EXTENSIONS.join(', ');

function quote(title: string): string {
  return `'${title}'`;
}

const FINGERING_FILE: NoteOverlayFile<FingerText> = { path: 'fingering.json', schema: Fingering };
const HANDS_FILE: NoteOverlayFile<NoteHand> = { path: 'hands.json', schema: HandMoves };

function describeHandMove(edits: readonly NoteEdit<NoteHand>[]): string {
  const values = [...new Set(edits.map((e) => e.value))];
  const only = values.length === 1 ? values[0] : undefined;
  return only === null
    ? 'Auto hand for'
    : only === 'left'
      ? 'Left hand for'
      : only === 'right'
        ? 'Right hand for'
        : 'Hands for';
}

function describeSource(title: string, source: PieceSource | undefined, file?: FileName): string {
  const what = file === undefined ? quote(title) : `${quote(title)} (${file})`;
  if (!source) return `Remove the source of ${what}`;
  const stars = source.rating?.stars;
  const rated = stars === null || stars === undefined ? '' : ` ⭐ ${formatStars(stars)}`;
  return `Source for ${what}: ${source.name}${rated}`;
}

interface Sourced {
  file: FileName;
  source?: PieceSource | undefined;
}

function keepFileSources<T extends Sourced>(
  list: readonly T[],
  stored: readonly Sourced[],
  edit: FileSourceEdit | undefined,
  today: string,
): T[] {
  return list.map((ref) => {
    const { source: _sent, ...rest } = ref;
    const kept = stored.find((s) => s.file === ref.file)?.source;
    const source =
      edit?.file !== ref.file
        ? kept
        : edit.source === null
          ? undefined
          : applySourceEdit(kept, edit.source, today);
    return (source ? { ...rest, source } : rest) as T;
  });
}

function editedOr<T>(sent: T | null | undefined, stored: T | undefined): T | undefined {
  return sent === undefined ? stored : (sent ?? undefined);
}

function keepMusicFacts(
  list: readonly MusicRef[],
  stored: readonly MusicRef[],
  edit: DescribeFile | undefined,
): MusicRef[] {
  return list.map((ref) => {
    const kept = stored.find((s) => s.file === ref.file);
    const sent = edit?.file === ref.file ? edit : undefined;
    return {
      ...ref,
      about: editedOr(sent?.about, kept?.about),
      level: editedOr(sent?.level, kept?.level),
      recording: kept?.recording,
      performance: kept?.performance,
      checks: kept?.checks,
    };
  });
}

function withoutRecording(ref: MusicRef, track: FileName): MusicRef {
  const { recording, ...rest } = ref;
  return recording === track ? rest : ref;
}

function describeFolder(title: string, folder: string | undefined): string {
  return folder === undefined
    ? `Take ${quote(title)} out of its folder`
    : `Move ${quote(title)} to the folder ${quote(folder)}`;
}

function fileSourceOf(piece: Piece, file: FileName): PieceSource | undefined {
  return [...piece.scores, ...piece.tracks, ...piece.music].find((r) => r.file === file)?.source;
}

export function changedPages(before: Annotations, after: Annotations): number[] {
  const keys = new Set([...Object.keys(before.pages), ...Object.keys(after.pages)]);
  return [...keys]
    .filter((k) => JSON.stringify(before.pages[k] ?? []) !== JSON.stringify(after.pages[k] ?? []))
    .map(Number)
    .sort((a, b) => a - b);
}

function flatten(value: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      for (const [path, text] of flatten(v, prefix ? `${prefix}.${k}` : k)) out.set(path, text);
    }
  } else {
    out.set(prefix, String(value));
  }
  return out;
}

export function describeMetronomeChange(
  before: MetronomeSettings | null,
  after: MetronomeSettings,
): string | null {
  if (before === null) return null;
  const old = flatten(before);
  const changes = [...flatten(after)]
    .filter(([path, text]) => old.get(path) !== text)
    .map(([path, text]) => `${path} ${old.get(path) ?? '?'} → ${text}`);
  return changes.length > 0 ? changes.join(', ') : null;
}

const KIND_NOUN: Record<FileKind, string> = { scores: 'score', tracks: 'track', music: 'music' };
const KIND_RULES: Record<FileKind, string> = {
  scores: 'A score must be a .pdf file',
  tracks: `Audio must be one of: ${audioList}`,
  music: `Music must be one of: ${MUSIC_EXTENSIONS.join(', ')}`,
};

function signed(n: number): string {
  return n > 0 ? `+${String(n)}` : String(n);
}

export function describeTransposition(
  before: readonly MusicRef[],
  patch: { music?: readonly { file: string; transpose?: number | undefined }[] | undefined },
): string | null {
  if (!patch.music || Object.keys(patch).length !== 1) return null;
  const old = new Map(before.map((m) => [m.file as string, m.transpose]));
  const changed = patch.music.filter((m) => (m.transpose ?? 0) !== (old.get(m.file) ?? 0));
  if (changed.length === 0) return null;
  return changed
    .map((m) => `Transpose ${m.file} to ${m.transpose ? signed(m.transpose) : 'the written key'}`)
    .join('; ');
}

interface LogLine {
  where: { file: string; line: number };
  json: unknown;
}

export class CoreRepo {
  private readonly store: FileStore;
  private readonly changes: ChangeRecorder;
  private readonly log: RepoLogger;
  private readonly now: () => Date;
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly gate: RepoGateLike;

  constructor(opts: CoreRepoOptions) {
    this.store = opts.store;
    this.gate = opts.gate ?? PASSTHROUGH_GATE;
    this.changes = opts.changes ?? NOOP_CHANGES;
    this.log = opts.log ?? NOOP_LOGGER;
    this.now = opts.now ?? (() => new Date());
  }

  async listPieces(): Promise<Piece[]> {
    const entries = await this.store.list(['pieces']);
    const pieces: Piece[] = [];
    for (const entry of entries) {
      const id = Slug.safeParse(entry);
      if (!id.success) {
        this.log.warn({ entry }, 'dewidebug repo listPieces: skipping non-slug directory');
        continue;
      }
      try {
        pieces.push(await this.getPiece(id.data));
      } catch (error) {
        this.log.error(
          { err: error, entry },
          'dewidebug repo listPieces: unreadable piece skipped',
        );
      }
    }
    return pieces.sort((a, b) => a.title.localeCompare(b.title));
  }

  async getPiece(id: Slug, options?: ReadOptions): Promise<Piece> {
    return readJsonFromStore(this.store, ['pieces', id, 'piece.json'], Piece, undefined, options);
  }

  async pieceExists(id: Slug): Promise<boolean> {
    try {
      await this.getPiece(id, FRESH);
      return true;
    } catch (error) {
      if (error instanceof NotFoundError) return false;
      throw error;
    }
  }

  async createPiece(input: unknown): Promise<Piece> {
    const draft = PieceDraft.parse(input);
    return this.locked('pieces', async () => {
      const existing = await this.listPieceIds();
      const at = this.now().toISOString();
      const piece = Piece.parse({
        ...draft,
        id: uniqueSlug(draft.title, existing),
        createdAt: at,
        updatedAt: at,
      });
      await writeJsonToStore(this.store, ['pieces', piece.id, 'piece.json'], piece);
      this.changes.markDirty(`Add piece ${quote(piece.title)}`);
      return piece;
    });
  }

  async updatePiece(id: Slug, input: unknown): Promise<Piece> {
    const { basedOn, ...patch } = PiecePatch.parse(input);
    return this.locked(`piece:${id}`, async () => {
      const current = await this.getPiece(id, FRESH);
      this.refuseStaleDrafts(current, patch, basedOn ?? {});
      if (patch.describeFile) this.refuseStaleDescription(current, patch.describeFile);
      for (const [key, list] of [
        ['scores', patch.scores],
        ['tracks', patch.tracks],
        ['music', patch.music],
      ] as const) {
        if (list === undefined) continue;
        const before = new Set(current[key].map((r) => r.file));
        const after = new Set(list.map((r) => r.file));
        if (before.size !== after.size || [...after].some((f) => !before.has(f))) {
          throw new RejectedError(`${key} may only be renamed or reordered here`);
        }
      }
      const pinOnly = patch.pinned !== undefined && Object.keys(patch).length === 1;
      const {
        source: sourceEdit,
        transposeFile,
        transposeFiles,
        originalKey,
        fileSource,
        describeFile,
        folder,
        about,
        ...rest
      } = patch;
      if (
        fileSource &&
        ![...current.scores, ...current.tracks, ...current.music].some(
          (r) => r.file === fileSource.file,
        )
      ) {
        throw new RejectedError(`Unknown file: ${fileSource.file}`);
      }
      const moves = [...(transposeFiles ?? []), ...(transposeFile ? [transposeFile] : [])];
      const music =
        moves.length > 0
          ? (patch.music ?? current.music).map((m) => {
              const move = moves.findLast(({ file }) => file === m.file);
              return move ? { ...m, transpose: move.transpose } : m;
            })
          : patch.music;
      const unknown = moves.find(({ file }) => !current.music.some((m) => m.file === file));
      if (unknown) throw new RejectedError(`Unknown music file: ${unknown.file}`);
      const isTransposed = moves.length > 0;
      const transposed = isTransposed
        ? Object.keys(patch).length === 1
          ? describeTransposition(current.music, { music })
          : null
        : describeTransposition(current.music, patch);
      const now = this.now().toISOString();
      const source =
        sourceEdit === undefined
          ? current.source
          : sourceEdit === null
            ? undefined
            : applySourceEdit(current.source, sourceEdit, now.slice(0, 10));
      const today = now.slice(0, 10);
      const merged = Piece.parse({
        ...current,
        ...rest,
        ...(isTransposed ? { music } : {}),
        source,
        folder: editedOr(folder, current.folder),
        about: editedOr(about, current.about),
        originalKey: editedOr(originalKey, current.originalKey),
        updatedAt: pinOnly ? current.updatedAt : now,
      });
      const next = Piece.parse({
        ...merged,
        scores: keepFileSources(merged.scores, current.scores, fileSource, today),
        tracks: keepFileSources(merged.tracks, current.tracks, fileSource, today),
        music: keepMusicFacts(
          keepFileSources(merged.music, current.music, fileSource, today),
          current.music,
          describeFile,
        ),
      });
      await writeJsonToStore(this.store, ['pieces', id, 'piece.json'], next);
      this.log.info(
        {
          id,
          fields: Object.keys(patch),
          pinOnly,
          pinned: next.pinned,
          source: next.source
            ? { name: next.source.name, rated: next.source.rating !== null }
            : null,
          fileSource: fileSource
            ? { file: fileSource.file, name: fileSourceOf(next, fileSource.file)?.name ?? null }
            : undefined,
        },
        'dewidebug repo piece patched',
      );
      this.changes.markDirty(
        pinOnly
          ? `${next.pinned ? 'Pin' : 'Unpin'} ${quote(next.title)}`
          : sourceEdit !== undefined && Object.keys(patch).length === 1
            ? describeSource(next.title, next.source)
            : fileSource !== undefined && Object.keys(patch).length === 1
              ? describeSource(next.title, fileSourceOf(next, fileSource.file), fileSource.file)
              : describeFile !== undefined && Object.keys(patch).length === 1
                ? `Describe ${describeFile.file} in ${quote(next.title)}`
                : folder !== undefined && Object.keys(patch).length === 1
                  ? describeFolder(next.title, next.folder)
                  : transposed
                    ? `${transposed} in ${quote(next.title)}`
                    : `Edit ${quote(next.title)}`,
      );
      return next;
    });
  }

  private refuseStaleDrafts(
    current: Piece,
    patch: { [F in PieceDraftField]?: Piece[F] | null | undefined },
    basedOn: Partial<Record<PieceDraftField, BasedOn | undefined>>,
  ): void {
    const sent = PIECE_DRAFTS.filter((field) => patch[field] !== undefined);
    const unversioned = sent.filter((field) => basedOn[field] === undefined);
    if (unversioned.length > 0) {
      this.log.info(
        { id: current.id, fields: unversioned },
        'dewidebug repo piece save came without a version; the last save wins',
      );
    }
    const stale = sent.filter((field) =>
      changedElsewhere(current[field], patch[field], basedOn[field]),
    );
    if (stale.length === 0) return;
    this.log.info(
      { id: current.id, fields: stale },
      'dewidebug repo piece save refused: it started from an older version',
    );
    throw new ChangedElsewhereError(
      quote(current.title),
      Object.fromEntries(stale.map((field) => [field, current[field] ?? null])),
    );
  }

  private refuseStaleDescription(current: Piece, edit: DescribeFile): void {
    const stored = current.music.find((m) => m.file === edit.file);
    if (!stored) throw new RejectedError(`Unknown music file: ${edit.file}`);
    if (edit.about === undefined) return;
    if (!changedElsewhere(stored.about, edit.about, edit.basedOn)) return;
    this.log.info(
      { id: current.id, file: edit.file },
      'dewidebug repo file description refused: it started from an older version',
    );
    throw new ChangedElsewhereError(`${edit.file} in ${quote(current.title)}`, {
      about: stored.about ?? null,
    });
  }

  private async touch(piece: Piece, reason: string): Promise<void> {
    const updatedAt = this.now().toISOString();
    await writeJsonToStore(this.store, ['pieces', piece.id, 'piece.json'], {
      ...piece,
      updatedAt,
    });
    this.log.debug({ id: piece.id, reason, updatedAt }, 'dewidebug repo piece marked edited');
  }

  async deletePiece(id: Slug): Promise<void> {
    const piece = await this.locked(`piece:${id}`, async () => {
      const existing = await this.getPiece(id, FRESH);
      await this.store.removeTree(['pieces', id]);
      this.log.info({ id }, 'dewidebug repo piece removed; pruning setlists under their own lock');
      return existing;
    });
    try {
      await this.locked('setlists', async () => {
        const lists = await this.getSetlists(FRESH);
        const pruned = {
          setlists: lists.setlists.map((s) => ({
            ...s,
            pieceIds: s.pieceIds.filter((p) => p !== id),
          })),
        };
        await writeJsonToStore(this.store, ['setlists.json'], pruned);
      });
      this.log.info({ id }, 'dewidebug repo piece deleted and removed from setlists');
    } finally {
      this.changes.markDirty(`Delete piece ${quote(piece.title)}`);
    }
  }

  async addScore(id: Slug, originalName: string, source: UploadSource): Promise<ScoreRef> {
    const tooLarge = () =>
      new RejectedError(`PDF is over ${String(MAX_SCORE_BYTES / 1024 / 1024)} MB`);
    if (source instanceof Blob && source.size > MAX_SCORE_BYTES) throw tooLarge();
    if (ArrayBuffer.isView(source) && source.byteLength > MAX_SCORE_BYTES) throw tooLarge();
    return this.addFile(id, originalName, source, 'scores', {
      maxBytes: MAX_SCORE_BYTES,
      tooLarge,
      checkHead: scoreHeadProblem,
    });
  }

  async addTrack(id: Slug, originalName: string, source: UploadSource): Promise<TrackRef> {
    const tooLarge = () =>
      new RejectedError(
        `Audio is over ${String(MAX_TRACK_BYTES / 1024 / 1024)} MB (GitHub rejects files over 100 MB)`,
      );
    if (source instanceof Blob && source.size > MAX_TRACK_BYTES) throw tooLarge();
    if (ArrayBuffer.isView(source) && source.byteLength > MAX_TRACK_BYTES) throw tooLarge();
    if (kindOfFile(originalName) !== 'tracks') {
      throw new RejectedError(`Audio must be one of: ${audioList}`);
    }
    return this.addFile(id, originalName, source, 'tracks', {
      maxBytes: MAX_TRACK_BYTES,
      tooLarge,
      checkHead: (head) => audioHeadProblem(originalName, head),
    });
  }

  async addMusic(id: Slug, originalName: string, source: UploadSource): Promise<MusicRef> {
    const tooLarge = () =>
      new RejectedError(`Music file is over ${String(MAX_MUSIC_BYTES / 1024 / 1024)} MB`);
    if (source instanceof Blob && source.size > MAX_MUSIC_BYTES) throw tooLarge();
    if (ArrayBuffer.isView(source) && source.byteLength > MAX_MUSIC_BYTES) throw tooLarge();
    if (kindOfFile(originalName) !== 'music') throw new RejectedError(KIND_RULES.music);
    const ref = await this.addFile(id, originalName, source, 'music', {
      maxBytes: MAX_MUSIC_BYTES,
      tooLarge,
      checkHead: (head) => musicHeadProblem(originalName, head),
    });
    return { ...ref, transpose: 0 };
  }

  async removeFile(id: Slug, file: FileName): Promise<Piece> {
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const kind = kindOf(file);
      if (!piece[kind].some((r) => r.file === file)) throw new NotFoundError(file);
      await this.store.remove(['pieces', id, kind, file]);
      if (kind === 'scores' || kind === 'music') {
        await this.store.remove(['pieces', id, 'annotations', `${file}.json`]);
      }
      if (kind === 'music') {
        await this.store.remove(['pieces', id, 'annotations', `${file}.falling.json`]);
      }
      if (kind === 'music') {
        await this.dropPerformance(piece, file);
        await this.dropNoteOverlay(id, FINGERING_FILE, file);
        await this.dropNoteOverlay(id, HANDS_FILE, file);
        const bits = await this.readHardBits(id, FRESH);
        if (bits.files[file]) {
          const { [file]: _removed, ...rest } = bits.files;
          await writeJsonToStore(this.store, ['pieces', id, 'hard-bits.json'], { files: rest });
        }
      } else if (kind === 'tracks') {
        const loops = await this.getLoops(id, FRESH);
        const { [file]: _removed, ...rest } = loops.tracks;
        await writeJsonToStore(this.store, ['pieces', id, 'loops.json'], { tracks: rest });
      }
      const { pageBars: scoresWithBars, ...unbarred } = piece;
      const { [file]: _barsGone, ...keptBars } = scoresWithBars ?? {};
      const next = Piece.parse({
        ...unbarred,
        ...(Object.keys(keptBars).length === 0 ? {} : { pageBars: keptBars }),
        scores: piece.scores.filter((r) => r.file !== file),
        tracks: piece.tracks.filter((r) => r.file !== file),
        music: piece.music.filter((r) => r.file !== file).map((r) => withoutRecording(r, file)),
        bookmarks: piece.bookmarks.filter((b) => b.score !== file),
        updatedAt: this.now().toISOString(),
      });
      await writeJsonToStore(this.store, ['pieces', id, 'piece.json'], next);
      this.changes.markDirty(`Remove ${file} from ${quote(piece.title)}`);
      return next;
    });
  }

  private async dropPerformance(piece: Piece, version: FileName): Promise<void> {
    const performance = piece.music.find((m) => m.file === version)?.performance;
    if (performance === undefined || kindOfFile(performance) !== null) return;
    if (piece.music.some((m) => m.file !== version && m.performance === performance)) return;
    await this.store.remove(['pieces', piece.id, 'music', performance]);
    this.log.info(
      { id: piece.id, version, performance },
      'dewidebug repo performance removed with its version',
    );
  }

  async readableParts(id: Slug, file: FileName): Promise<readonly string[]> {
    const piece = await this.getPiece(id);
    if (piece.music.some((m) => m.performance === file)) return ['pieces', id, 'music', file];
    return this.fileParts(id, file);
  }

  async fileParts(id: Slug, file: FileName): Promise<readonly string[]> {
    const piece = await this.getPiece(id);
    const kind = kindOf(file);
    if (!piece[kind].some((r) => r.file === file)) throw new NotFoundError(file);
    return ['pieces', id, kind, file];
  }

  async readFileBytes(id: Slug, file: FileName): Promise<Uint8Array> {
    const parts = await this.readableParts(id, file);
    const bytes = await this.store.readBytes(parts);
    if (bytes === null) throw new NotFoundError(file);
    return bytes;
  }

  async getAnnotations(id: Slug, file: FileName, options?: ReadOptions): Promise<Annotations> {
    await this.fileParts(id, file);
    return readJsonFromStore(
      this.store,
      ['pieces', id, 'annotations', `${file}.json`],
      Annotations,
      emptyAnnotations,
      options,
    );
  }

  async changeAnnotations(id: Slug, file: FileName, input: unknown): Promise<Annotations> {
    const changes = AnnotationChanges.parse(input);
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const before = await this.getAnnotations(id, file, FRESH);
      const next = applyAnnotationChanges(before, changes);
      const pages = changedPages(before, next);
      this.logDrawingChange(id, file, 'notation', changes, pages);
      if (pages.length === 0) return next;
      await writeJsonToStore(this.store, ['pieces', id, 'annotations', `${file}.json`], next);
      await this.touch(piece, 'drawing');
      const where =
        kindOf(file) === 'music'
          ? `bar${pages.length > 1 ? 's' : ''} ${pages.join(', ')}`
          : pages.map((p) => `p.${String(p)}`).join(', ');
      this.changes.markDirty(`Annotate ${quote(piece.title)} (${file} ${where})`);
      return next;
    });
  }

  private logDrawingChange(
    id: Slug,
    file: FileName,
    layer: 'notation' | 'falling',
    changes: AnnotationChanges,
    pages: readonly number[],
  ): void {
    this.log.info(
      {
        id,
        file,
        layer,
        put: Object.values(changes.put).reduce((n, items) => n + items.length, 0),
        remove: changes.remove.length,
        pages,
        written: pages.length > 0,
      },
      pages.length > 0
        ? 'dewidebug drawing changes applied'
        : 'dewidebug drawing changes left the file as it was',
    );
  }

  private async fallingParts(id: Slug, file: FileName): Promise<readonly string[]> {
    await this.fileParts(id, file);
    if (kindOf(file) !== 'music')
      throw new RejectedError('Only music has falling notes to draw on');
    return ['pieces', id, 'annotations', `${file}.falling.json`];
  }

  async getFallingDrawings(id: Slug, file: FileName, options?: ReadOptions): Promise<Annotations> {
    return readJsonFromStore(
      this.store,
      await this.fallingParts(id, file),
      Annotations,
      emptyAnnotations,
      options,
    );
  }

  async changeFallingDrawings(id: Slug, file: FileName, input: unknown): Promise<Annotations> {
    const changes = AnnotationChanges.parse(input);
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const parts = await this.fallingParts(id, file);
      const before = await readJsonFromStore(
        this.store,
        parts,
        Annotations,
        emptyAnnotations,
        FRESH,
      );
      const { pdfImport: _none, ...next } = applyAnnotationChanges(before, changes);
      const bars = changedPages(before, next);
      this.logDrawingChange(id, file, 'falling', changes, bars);
      if (bars.length === 0) return next;
      await writeJsonToStore(this.store, parts, next);
      await this.touch(piece, 'falling drawing');
      const where = `bar${bars.length > 1 ? 's' : ''} ${bars.join(', ')}`;
      this.changes.markDirty(
        `Draw on the falling notes in ${quote(piece.title)} (${file} ${where})`,
      );
      return next;
    });
  }

  async turnPage(id: Slug, file: FileName, input: unknown): Promise<Annotations> {
    const { page, turn } = PageTurnRequest.parse(input);
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const before = await this.getAnnotations(id, file, FRESH);
      const key = String(page);
      const was = before.turns?.[key] ?? 0;
      if (was === turn) {
        this.log.info(
          { id, file, page, turn },
          'dewidebug repo page already at that turn; nothing written',
        );
        return before;
      }
      const turns = Object.fromEntries(
        Object.entries({ ...before.turns, [key]: turn }).filter(([, t]) => t !== 0),
      );
      const { turns: _old, ...rest } = before;
      const next = Annotations.parse(Object.keys(turns).length > 0 ? { ...rest, turns } : rest);
      await writeJsonToStore(this.store, ['pieces', id, 'annotations', `${file}.json`], next);
      await this.touch(piece, 'page turn');
      this.log.info({ id, file, page, from: was, to: turn }, 'dewidebug repo page turned');
      this.changes.markDirty(`Turn ${quote(piece.title)} (${file} p.${key} to ${String(turn)}°)`);
      return next;
    });
  }

  async importPdfMarks(id: Slug, file: FileName, input: unknown): Promise<Annotations> {
    const { pages: imported, ...result } = PdfImportRequest.parse(input);
    if (result.hidePdfAnnotations && result.converted === 0) {
      throw new RejectedError('Cannot hide the PDF marks without importing them');
    }
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const before = await this.getAnnotations(id, file, FRESH);
      if (before.pdfImport) {
        this.log.info(
          { id, file, earlier: before.pdfImport.at },
          'dewidebug repo pdf marks already imported; keeping the earlier import',
        );
        return before;
      }
      const pages = { ...before.pages };
      for (const [page, items] of Object.entries(imported)) {
        pages[page] = [...items, ...(before.pages[page] ?? [])];
      }
      const next = Annotations.parse({
        version: 1,
        pages,
        pdfImport: { ...result, at: this.now().toISOString() },
        ...(before.turns ? { turns: before.turns } : {}),
      });
      await writeJsonToStore(this.store, ['pieces', id, 'annotations', `${file}.json`], next);
      if (result.converted > 0) await this.touch(piece, 'pdf marks');
      const items = Object.values(imported).reduce((n, list) => n + list.length, 0);
      this.log.info(
        {
          id,
          file,
          converted: result.converted,
          items,
          hidden: result.hidePdfAnnotations,
          skipped: result.skipped,
        },
        'dewidebug repo pdf marks imported',
      );
      this.changes.markDirty(
        result.converted > 0
          ? `Import ${String(result.converted)} PDF marks into ${quote(piece.title)} (${file})`
          : `Check ${quote(piece.title)} (${file}) for PDF marks: ${
              result.skipped.length > 0
                ? `left as they are (${result.skipped.join(', ')})`
                : 'none to import'
            }`,
      );
      return next;
    });
  }

  async getLoops(id: Slug, options?: ReadOptions): Promise<Loops> {
    await this.getPiece(id);
    return readJsonFromStore(
      this.store,
      ['pieces', id, 'loops.json'],
      Loops,
      () => ({ tracks: {} }),
      options,
    );
  }

  async putLoop(id: Slug, track: FileName, input: unknown): Promise<Loops> {
    const loop = Loop.parse(input);
    if (loop.endSec <= loop.startSec) {
      throw new RejectedError('A loop must end after it starts');
    }
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      if (!piece.tracks.some((t) => t.file === track)) {
        throw new RejectedError(`Unknown track: ${track}`);
      }
      const current = await this.getLoops(id, FRESH);
      const own = current.tracks[track] ?? [];
      const at = own.findIndex((l) => l.id === loop.id);
      const before = at >= 0 ? own[at] : undefined;
      if (before && JSON.stringify(before) === JSON.stringify(loop)) {
        this.log.debug(
          { piece: id, track, loop: loop.id, loops: own.length },
          'dewidebug repo loop not written: it is already saved as it is',
        );
        return current;
      }
      const updated = at >= 0 ? own.map((l, i) => (i === at ? loop : l)) : [...own, loop];
      const next: Loops = { tracks: { ...current.tracks, [track]: updated } };
      await writeJsonToStore(this.store, ['pieces', id, 'loops.json'], next);
      await this.touch(piece, 'loops');
      this.log.info(
        { piece: id, track, loop: loop.id, replaced: before !== undefined, loops: updated.length },
        'dewidebug repo loop saved; the track’s other loops are untouched',
      );
      this.changes.markDirty(`Save loop ${quote(loop.name)} for ${quote(piece.title)} (${track})`);
      return next;
    });
  }

  async removeLoop(id: Slug, track: FileName, loopId: string): Promise<Loops> {
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const current = await this.getLoops(id, FRESH);
      const own = current.tracks[track] ?? [];
      const gone = own.find((l) => l.id === loopId);
      if (!gone) {
        this.log.info(
          { piece: id, track, loop: loopId, loops: own.length },
          'dewidebug repo loop not removed: it is not saved',
        );
        return current;
      }
      const { [track]: _previous, ...others } = current.tracks;
      const left = own.filter((l) => l.id !== loopId);
      const next: Loops = { tracks: left.length > 0 ? { ...others, [track]: left } : others };
      await writeJsonToStore(this.store, ['pieces', id, 'loops.json'], next);
      await this.touch(piece, 'loops');
      this.log.info(
        { piece: id, track, loop: loopId, loops: left.length },
        'dewidebug repo loop removed; the track’s other loops are untouched',
      );
      this.changes.markDirty(
        `Remove loop ${quote(gone.name)} from ${quote(piece.title)} (${track})`,
      );
      return next;
    });
  }

  private async readNoteOverlay<V extends string>(
    id: Slug,
    overlay: NoteOverlayFile<V>,
    options?: ReadOptions,
  ): Promise<NoteOverlayDoc<V>> {
    await this.getPiece(id);
    return readJsonFromStore(
      this.store,
      ['pieces', id, overlay.path],
      overlay.schema,
      () => ({ files: {} }),
      options,
    );
  }

  private async changeNoteOverlay<V extends string>(
    id: Slug,
    file: FileName,
    overlay: NoteOverlayFile<V>,
    edits: readonly NoteEdit<V>[],
    describe: (title: string) => string,
  ): Promise<{ notes: Record<string, V> }> {
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      if (!piece.music.some((m) => m.file === file)) {
        throw new RejectedError(`Unknown music file: ${file}`);
      }
      const current = await this.readNoteOverlay(id, overlay, FRESH);
      const applied = applyNoteEdits(current, file, edits);
      const logged = {
        overlay: overlay.path,
        file,
        notes: edits.map((e) => `${e.note}=${e.value ?? 'cleared'}`),
        changed: applied.changed,
        count: Object.keys(applied.notes).length,
      };
      if (applied.changed === 0) {
        this.log.debug(logged, 'dewidebug repo note overlay unchanged: nothing written');
        return { notes: applied.notes };
      }
      await writeJsonToStore(this.store, ['pieces', id, overlay.path], applied.doc);
      this.log.debug(logged, 'dewidebug repo note overlay saved');
      this.changes.markDirty(describe(quote(piece.title)));
      return { notes: applied.notes };
    });
  }

  private async dropNoteOverlay<V extends string>(
    id: Slug,
    overlay: NoteOverlayFile<V>,
    file: FileName,
  ): Promise<void> {
    const current = await this.readNoteOverlay(id, overlay, FRESH);
    if (!current.files[file]) return;
    const { [file]: _gone, ...kept } = current.files;
    await writeJsonToStore(this.store, ['pieces', id, overlay.path], { files: kept });
    this.log.debug(
      { overlay: overlay.path, file },
      'dewidebug repo note overlay dropped with its file',
    );
  }

  async getFingering(id: Slug, options?: ReadOptions): Promise<Fingering> {
    return this.readNoteOverlay(id, FINGERING_FILE, options);
  }

  async putFinger(id: Slug, file: FileName, input: unknown): Promise<FileFingering> {
    const change = FingerChange.parse(input);
    return this.changeNoteOverlay(
      id,
      file,
      FINGERING_FILE,
      [{ note: change.note, value: change.finger }],
      (title) =>
        `${change.finger === null ? 'Clear finger' : `Finger ${change.finger}`} on ${change.label} of ${title} (${file})`,
    );
  }

  async getHands(id: Slug, options?: ReadOptions): Promise<HandMoves> {
    return this.readNoteOverlay(id, HANDS_FILE, options);
  }

  async putHands(id: Slug, file: FileName, input: unknown): Promise<FileHandMoves> {
    const change = HandMoveChange.parse(input);
    const edits = change.notes.map((n): NoteEdit<NoteHand> => ({ note: n.note, value: n.hand }));
    return this.changeNoteOverlay(
      id,
      file,
      HANDS_FILE,
      edits,
      (title) => `${describeHandMove(edits)} ${change.label} of ${title} (${file})`,
    );
  }

  private async readHardBits(id: Slug, options?: ReadOptions): Promise<HardBits> {
    await this.getPiece(id);
    return readJsonFromStore(
      this.store,
      ['pieces', id, 'hard-bits.json'],
      HardBits,
      () => ({ files: {} }),
      options,
    );
  }

  async getHardBits(
    id: Slug,
    person: Person = SOLE_USER,
    options?: ReadOptions,
  ): Promise<HardBits> {
    const stored = await this.readHardBits(id, options);
    return {
      files: Object.fromEntries(
        Object.entries(stored.files).map(([f, bits]) => [f, hardBitsFor(person, bits)]),
      ),
    };
  }

  async putFileHardBits(
    id: Slug,
    file: FileName,
    input: unknown,
    person: Person = SOLE_USER,
  ): Promise<HardBits> {
    const incoming = HardBitList.parse(input);
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      if (!piece.music.some((m) => m.file === file)) {
        throw new RejectedError(`Unknown music file: ${file}`);
      }
      const current = await this.readHardBits(id, FRESH);
      const { [file]: previous = [], ...others } = current.files;
      const bits = mergeHardBitsFrom(person, incoming, previous);
      const next: HardBits = { files: bits.length > 0 ? { ...others, [file]: bits } : others };
      await writeJsonToStore(this.store, ['pieces', id, 'hard-bits.json'], next);
      const kept = previous.filter((b) => !incoming.some((i) => i.id === b.id));
      this.log.info(
        {
          person: person.key,
          owner: person.owner,
          file,
          sent: incoming.length,
          keptThatWereNotSent: kept.length,
          bits: bits.length,
        },
        'dewidebug repo hard bits saved; a list never removes a bit',
      );
      const own = hardBitsFor(person, previous);
      const after = [
        ...own.map((b) => incoming.find((i) => i.id === b.id) ?? b),
        ...incoming.filter((i) => !own.some((b) => b.id === i.id)),
      ];
      this.changes.markDirty(`${describeHardBits(own, after)} in ${quote(piece.title)} (${file})`);
      return {
        files: Object.fromEntries(
          Object.entries(next.files).map(([f, list]) => [f, hardBitsFor(person, list)]),
        ),
      };
    });
  }

  async removeHardBit(
    id: Slug,
    file: FileName,
    bitId: string,
    person: Person = SOLE_USER,
  ): Promise<HardBits> {
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const current = await this.readHardBits(id, FRESH);
      const { [file]: list = [], ...others } = current.files;
      const bit = list.find((b) => b.id === bitId);
      if (!bit) {
        this.log.info(
          { person: person.key, file, bit: bitId },
          'dewidebug repo hard bit not removed: it is not there',
        );
        return this.getHardBits(id, person);
      }
      const rest = list.filter((b) => b.id !== bitId);
      const next: HardBits = { files: rest.length > 0 ? { ...others, [file]: rest } : others };
      await writeJsonToStore(this.store, ['pieces', id, 'hard-bits.json'], next);
      this.log.info(
        { person: person.key, owner: person.owner, file, bit: bitId, left: rest.length },
        'dewidebug repo hard bit removed',
      );
      this.changes.markDirty(`Remove hard bit '${bit.name}' in ${quote(piece.title)} (${file})`);
      return this.getHardBits(id, person);
    });
  }

  async putHardBitBest(
    id: Slug,
    file: FileName,
    bitId: string,
    input: unknown,
    person: Person = SOLE_USER,
  ): Promise<HardBits> {
    const { bestSpeed, hand } = HardBitBest.parse(input);
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const current = await this.readHardBits(id, FRESH);
      const list = current.files[file] ?? [];
      const bit = list.find((b) => b.id === bitId);
      if (!bit) throw new NotFoundError(`hard bit ${bitId}`);
      const before = bestFor(person, bit, hand);
      if (bestSpeed <= before) {
        this.log.debug(
          { person: person.key, bit: bitId, hand, before, offered: bestSpeed },
          'dewidebug repo hard bit best not raised: not faster',
        );
      } else {
        const next: HardBits = {
          files: {
            ...current.files,
            [file]: list.map((b) => (b.id === bitId ? withBest(person, b, bestSpeed, hand) : b)),
          },
        };
        await writeJsonToStore(this.store, ['pieces', id, 'hard-bits.json'], next);
        this.log.info(
          { person: person.key, owner: person.owner, bit: bitId, hand, before, after: bestSpeed },
          'dewidebug repo hard bit best raised',
        );
        await this.logBest(id, bitKey(id, file, bitId), { speed: bestSpeed, hand }, person);
        this.changes.markDirty(
          `Hard bit '${bit.name}'${hand === 'both' ? '' : ` ${hand} hand`} up to ${String(speedPercent(bestSpeed))}%${person.owner ? '' : ` for ${person.key ?? ''}`} in ${quote(piece.title)} (${file})`,
        );
      }
      return this.getHardBits(id, person);
    });
  }

  async putHardBitCold(
    id: Slug,
    file: FileName,
    bitId: string,
    input: unknown,
    person: Person = SOLE_USER,
  ): Promise<HardBits> {
    const cold = ColdTry.parse(input);
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const current = await this.readHardBits(id, FRESH);
      const list = current.files[file] ?? [];
      const bit = list.find((b) => b.id === bitId);
      if (!bit) throw new NotFoundError(`hard bit ${bitId}`);
      const before = coldFor(person, bit);
      if (!coldDue(before, cold.day)) {
        this.log.debug(
          { person: person.key, bit: bitId, day: cold.day, taken: before?.day },
          'dewidebug repo hard bit cold try not kept: one is already on record for that day',
        );
      } else {
        const next: HardBits = {
          files: {
            ...current.files,
            [file]: list.map((b) => (b.id === bitId ? withCold(person, b, cold) : b)),
          },
        };
        await writeJsonToStore(this.store, ['pieces', id, 'hard-bits.json'], next);
        this.log.info(
          {
            person: person.key,
            owner: person.owner,
            bit: bitId,
            day: cold.day,
            speed: cold.speed,
            hand: cold.hand,
            clean: cold.clean,
            replaced: before?.day,
          },
          'dewidebug repo hard bit cold try kept',
        );
        this.changes.markDirty(
          `Hard bit '${bit.name}' cold try ${String(speedPercent(cold.speed))}%${person.owner ? '' : ` for ${person.key ?? ''}`} in ${quote(piece.title)} (${file})`,
        );
      }
      return this.getHardBits(id, person);
    });
  }

  async putBookmark(id: Slug, input: unknown, person: Person = SOLE_USER): Promise<Piece> {
    const incoming = BookmarkMark.parse(input);
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      if (!piece.scores.some((s) => s.file === incoming.score)) {
        throw new RejectedError(`Unknown score: ${incoming.score}`);
      }
      const stored = piece.bookmarks.find((b) => b.id === incoming.id);
      const changed = stored === undefined ? incoming : { ...stored, ...incoming };
      if (stored !== undefined && JSON.stringify(stored) === JSON.stringify(changed)) {
        this.log.debug(
          { person: person.key, bookmark: incoming.id },
          'dewidebug repo bookmark not written: it is already exactly that',
        );
        return pieceFor(person, piece);
      }
      const bookmarks =
        stored === undefined
          ? [...piece.bookmarks, changed]
          : piece.bookmarks.map((b) => (b.id === incoming.id ? changed : b));
      const next = Piece.parse({ ...piece, bookmarks, updatedAt: this.now().toISOString() });
      await writeJsonToStore(this.store, ['pieces', id, 'piece.json'], next);
      this.log.info(
        {
          person: person.key,
          owner: person.owner,
          bookmark: incoming.id,
          added: stored === undefined,
          score: incoming.score,
          page: incoming.page,
          bookmarks: bookmarks.length,
        },
        'dewidebug repo bookmark saved; the other bookmarks are untouched',
      );
      this.changes.markDirty(
        stored === undefined
          ? `Add bookmark ${quote(incoming.name)} to ${quote(piece.title)}`
          : `Edit bookmark ${quote(incoming.name)} in ${quote(piece.title)}`,
      );
      return pieceFor(person, next);
    });
  }

  async putPageBars(
    id: Slug,
    score: string,
    page: number,
    input: unknown,
    person: Person = SOLE_USER,
  ): Promise<Piece> {
    const { bars } = PageBarsPut.parse(input);
    const number = PageNumber.parse(page);
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      if (!piece.scores.some((s) => s.file === score)) {
        throw new RejectedError(`Unknown score: ${score}`);
      }
      const key = String(number);
      const { [score]: ofScore, ...otherScores } = piece.pageBars ?? {};
      const before = ofScore?.[key] ?? null;
      if (before === bars) {
        this.log.debug(
          { person: person.key, score, page: number, bars },
          'dewidebug repo page bars not written: the page already has that',
        );
        return pieceFor(person, piece);
      }
      const { [key]: _was, ...otherPages } = ofScore ?? {};
      const pages = bars === null ? otherPages : { ...otherPages, [key]: bars };
      const pageBars =
        Object.keys(pages).length === 0 ? otherScores : { ...otherScores, [score]: pages };
      const { pageBars: _old, ...unbarred } = piece;
      const next = Piece.parse(
        Object.keys(pageBars).length === 0 ? unbarred : { ...unbarred, pageBars },
      );
      await writeJsonToStore(this.store, ['pieces', id, 'piece.json'], next);
      this.log.info(
        { person: person.key, owner: person.owner, score, page: number, before, after: bars },
        'dewidebug repo page bars saved; the other pages are untouched',
      );
      this.changes.markDirty(
        bars === null
          ? `Page ${key} of ${score} no longer turns in ${quote(piece.title)}`
          : `Page ${key} of ${score} turns after ${String(bars)} bar${bars === 1 ? '' : 's'} in ${quote(piece.title)}`,
      );
      return pieceFor(person, next);
    });
  }

  async removeBookmark(id: Slug, bookmarkId: string, person: Person = SOLE_USER): Promise<Piece> {
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const mark = piece.bookmarks.find((b) => b.id === bookmarkId);
      if (!mark) {
        this.log.info(
          { person: person.key, bookmark: bookmarkId },
          'dewidebug repo bookmark not removed: it is not there',
        );
        return pieceFor(person, piece);
      }
      const bookmarks = piece.bookmarks.filter((b) => b.id !== bookmarkId);
      const next = Piece.parse({ ...piece, bookmarks, updatedAt: this.now().toISOString() });
      await writeJsonToStore(this.store, ['pieces', id, 'piece.json'], next);
      this.log.info(
        {
          person: person.key,
          owner: person.owner,
          bookmark: bookmarkId,
          hadTempo: mark.targetBpm !== undefined,
          left: bookmarks.length,
        },
        'dewidebug repo bookmark removed',
      );
      this.changes.markDirty(`Remove bookmark ${quote(mark.name)} from ${quote(piece.title)}`);
      return pieceFor(person, next);
    });
  }

  async putBookmarkTarget(
    id: Slug,
    bookmarkId: string,
    input: unknown,
    person: Person = SOLE_USER,
  ): Promise<Piece> {
    const { targetBpm } = BookmarkTarget.parse(input);
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const mark = piece.bookmarks.find((b) => b.id === bookmarkId);
      if (!mark) throw new NotFoundError(`bookmark ${bookmarkId}`);
      const before = mark.targetBpm ?? null;
      if (before === targetBpm) {
        this.log.debug(
          { person: person.key, bookmark: bookmarkId, targetBpm },
          'dewidebug repo hard spot target not written: it is already that',
        );
        return pieceFor(person, piece);
      }
      const { targetBpm: _was, ...plain } = mark;
      const changed = targetBpm === null ? plain : { ...plain, targetBpm };
      const next = Piece.parse({
        ...piece,
        bookmarks: piece.bookmarks.map((b) => (b.id === bookmarkId ? changed : b)),
      });
      await writeJsonToStore(this.store, ['pieces', id, 'piece.json'], next);
      this.log.info(
        { person: person.key, owner: person.owner, bookmark: bookmarkId, before, after: targetBpm },
        'dewidebug repo hard spot target set',
      );
      this.changes.markDirty(
        targetBpm === null
          ? `Bookmark '${mark.name}' is a plain bookmark again in ${quote(piece.title)}`
          : `Hard spot '${mark.name}' target ${String(targetBpm)} bpm in ${quote(piece.title)}`,
      );
      return pieceFor(person, next);
    });
  }

  async putBookmarkBest(
    id: Slug,
    bookmarkId: string,
    input: unknown,
    person: Person = SOLE_USER,
  ): Promise<Piece> {
    const { bpm } = BookmarkBest.parse(input);
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const mark = piece.bookmarks.find((b) => b.id === bookmarkId);
      if (!mark) throw new NotFoundError(`bookmark ${bookmarkId}`);
      if (mark.targetBpm === undefined) {
        throw new RejectedError('Give that bookmark a target tempo before recording a best');
      }
      const before = bookmarkBestFor(person, mark);
      if (bpm <= before) {
        this.log.debug(
          { person: person.key, bookmark: bookmarkId, before, offered: bpm },
          'dewidebug repo hard spot best not raised: not faster',
        );
        return pieceFor(person, piece);
      }
      const next = Piece.parse({
        ...piece,
        bookmarks: piece.bookmarks.map((b) =>
          b.id === bookmarkId ? withBookmarkBest(person, b, bpm) : b,
        ),
      });
      await writeJsonToStore(this.store, ['pieces', id, 'piece.json'], next);
      this.log.info(
        { person: person.key, owner: person.owner, bookmark: bookmarkId, before, after: bpm },
        'dewidebug repo hard spot best raised',
      );
      await this.logBest(id, bitKey(id, mark.score, bookmarkId), { bpm }, person);
      this.changes.markDirty(
        `Hard spot '${mark.name}' up to ${String(bpm)} bpm${person.owner ? '' : ` for ${person.key ?? ''}`} in ${quote(piece.title)}`,
      );
      return pieceFor(person, next);
    });
  }

  async getSetlists(options?: ReadOptions): Promise<Setlists> {
    return readJsonFromStore(
      this.store,
      ['setlists.json'],
      Setlists,
      () => ({ setlists: [] }),
      options,
    );
  }

  async putSetlists(input: unknown): Promise<Setlists> {
    const { basedOn, ...next } = SetlistsSave.parse(input);
    return this.locked('setlists', async () => {
      if (basedOn === undefined) {
        this.log.info(
          { setlists: next.setlists.length },
          'dewidebug repo setlists save came without a version; the last save wins',
        );
      } else {
        const current = await this.getSetlists(FRESH);
        if (changedElsewhere(current, next, basedOn)) {
          this.log.info(
            { stored: current.setlists.length, sent: next.setlists.length },
            'dewidebug repo setlists save refused: it started from an older version',
          );
          throw new ChangedElsewhereError('The setlists', { ...current });
        }
      }
      const ids = await this.listPieceIds();
      this.log.debug({ setlists: next.setlists.length }, 'dewidebug repo setlists validated');
      const missing = next.setlists.flatMap((s) => s.pieceIds).filter((p) => !ids.has(p));
      if (missing.length > 0) throw new RejectedError(`Unknown piece(s): ${missing.join(', ')}`);
      await writeJsonToStore(this.store, ['setlists.json'], next);
      this.changes.markDirty('Update setlists');
      return next;
    });
  }

  async addToSetlist(setlistId: string, input: unknown): Promise<Setlists> {
    const { pieceId } = SetlistPieceAdd.parse(input);
    return this.locked('setlists', async () => {
      const title = await this.titleOfPiece(pieceId);
      if (title === null) throw new RejectedError(`Unknown piece: ${pieceId}`);
      const lists = await this.getSetlists(FRESH);
      const list = lists.setlists.find((s) => s.id === setlistId);
      if (!list) {
        this.log.info(
          { setlist: setlistId, piece: pieceId, setlists: lists.setlists.length },
          'dewidebug repo setlist piece not added: there is no such setlist',
        );
        throw new NotFoundError(`setlist ${setlistId}`);
      }
      if (list.pieceIds.includes(pieceId)) {
        this.log.debug(
          { setlist: setlistId, piece: pieceId, members: list.pieceIds.length },
          'dewidebug repo setlist not written: the piece is already on it',
        );
        return lists;
      }
      const next: Setlists = {
        setlists: lists.setlists.map((s) =>
          s.id === setlistId ? { ...s, pieceIds: [...s.pieceIds, pieceId] } : s,
        ),
      };
      await writeJsonToStore(this.store, ['setlists.json'], next);
      this.log.info(
        { setlist: setlistId, piece: pieceId, members: list.pieceIds.length + 1 },
        'dewidebug repo setlist piece added; the other members and setlists are untouched',
      );
      this.changes.markDirty(`Add ${quote(title)} to setlist ${quote(list.name)}`);
      return next;
    });
  }

  async removeFromSetlist(setlistId: string, pieceId: Slug): Promise<Setlists> {
    return this.locked('setlists', async () => {
      const lists = await this.getSetlists(FRESH);
      const list = lists.setlists.find((s) => s.id === setlistId);
      if (!list?.pieceIds.includes(pieceId)) {
        this.log.info(
          { setlist: setlistId, piece: pieceId, setlistFound: list !== undefined },
          'dewidebug repo setlist piece not removed: it is not on it',
        );
        return lists;
      }
      const title = (await this.titleOfPiece(pieceId)) ?? pieceId;
      const next: Setlists = {
        setlists: lists.setlists.map((s) =>
          s.id === setlistId ? { ...s, pieceIds: s.pieceIds.filter((p) => p !== pieceId) } : s,
        ),
      };
      await writeJsonToStore(this.store, ['setlists.json'], next);
      this.log.info(
        { setlist: setlistId, piece: pieceId, members: list.pieceIds.length - 1 },
        'dewidebug repo setlist piece removed; the other members and setlists are untouched',
      );
      this.changes.markDirty(`Remove ${quote(title)} from setlist ${quote(list.name)}`);
      return next;
    });
  }

  private async titleOfPiece(id: Slug): Promise<string | null> {
    try {
      return (await this.getPiece(id, FRESH)).title;
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      throw error;
    }
  }

  async getSettings(options?: ReadOptions): Promise<SettingsFile | null> {
    return readJsonFromStore(
      this.store,
      ['settings.json'],
      SettingsFile.nullable(),
      () => null,
      options,
    );
  }

  async putMetronome(input: unknown): Promise<SettingsFile | null> {
    const save = MetronomeSave.parse(input);
    return this.locked('settings', async () => {
      const current = await this.getSettings(FRESH);
      const currentAt = current ? Date.parse(current.updatedAt) : -1;
      if (current && currentAt > save.at) {
        this.log.info(
          { incomingAt: save.at, storedAt: current.updatedAt },
          'dewidebug repo metronome save is older than the stored one; keeping the stored settings',
        );
        return current;
      }
      const change = describeMetronomeChange(current?.metronome ?? null, save.settings);
      if (current && change === null) {
        this.log.debug(
          { at: save.at },
          'dewidebug repo metronome save changed nothing; not written',
        );
        return current;
      }
      const next: SettingsFile = {
        metronome: save.settings,
        updatedAt: new Date(save.at).toISOString(),
      };
      await writeJsonToStore(this.store, ['settings.json'], next);
      this.log.info({ change, at: next.updatedAt }, 'dewidebug repo metronome settings saved');
      this.changes.markDirty(change === null ? 'Save metronome settings' : `Metronome: ${change}`);
      return next;
    });
  }

  private async readLog(): Promise<LogLine[]> {
    const lines: LogLine[] = [];
    const years = await this.store.list(['log']);
    for (const year of years.filter((y) => /^\d{4}$/.test(y))) {
      for (const month of (await this.store.list(['log', year])).filter((m) =>
        /^\d{2}\.jsonl$/.test(m),
      )) {
        const text = await this.store.readText(['log', year, month]);
        if (text === null) continue;
        text.split('\n').forEach((line, index) => {
          if (line.trim() === '') return;
          let json: unknown;
          try {
            json = JSON.parse(line);
          } catch {
            json = undefined;
          }
          lines.push({ where: { file: `log/${year}/${month}`, line: index + 1 }, json });
        });
      }
    }
    return lines;
  }

  async listSessions(
    filter: { pieceId?: Slug } = {},
    person: Person = SOLE_USER,
  ): Promise<PracticeSession[]> {
    const sessions: PracticeSession[] = [];
    let bests = 0;
    for (const { where, json } of await this.readLog()) {
      if (BestMark.safeParse(json).success) {
        bests += 1;
        continue;
      }
      const parsed = PracticeSession.safeParse(json);
      if (!parsed.success) {
        this.log.error(where, 'dewidebug repo listSessions: invalid line skipped');
        continue;
      }
      if (
        (filter.pieceId === undefined || parsed.data.pieceId === filter.pieceId) &&
        person.owns(parsed.data.who)
      ) {
        sessions.push(parsed.data);
      }
    }
    this.log.debug(
      { person: person.key, sessions: sessions.length, bestLinesLeftOut: bests },
      'dewidebug repo sessions listed; a best line is never a session',
    );
    return sessions.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }

  async listBests(
    filter: { pieceId?: Slug } = {},
    person: Person = SOLE_USER,
  ): Promise<BestMark[]> {
    const marks: BestMark[] = [];
    for (const { json } of await this.readLog()) {
      const parsed = BestMark.safeParse(json);
      if (!parsed.success) continue;
      if (
        (filter.pieceId === undefined || parsed.data.pieceId === filter.pieceId) &&
        person.owns(parsed.data.who)
      ) {
        marks.push(parsed.data);
      }
    }
    this.log.debug(
      { person: person.key, piece: filter.pieceId ?? null, bests: marks.length },
      'dewidebug repo new-best lines listed',
    );
    return marks.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }

  private logPartsAt(at: Date): string[] {
    return [
      'log',
      String(at.getUTCFullYear()),
      `${String(at.getUTCMonth() + 1).padStart(2, '0')}.jsonl`,
    ];
  }

  private async logBest(
    pieceId: Slug,
    key: string,
    value: { bpm: number } | { speed: number; hand: HardBitHand },
    person: Person,
  ): Promise<void> {
    const mark = BestMark.parse({
      kind: 'best',
      id: newId(),
      pieceId,
      startedAt: this.now().toISOString(),
      key,
      ...value,
      ...(person.stamp ? { who: person.stamp } : {}),
    });
    await this.store.appendLine(this.logPartsAt(new Date(mark.startedAt)), JSON.stringify(mark));
    this.log.info(
      { person: person.key, owner: person.owner, piece: pieceId, key, value },
      'dewidebug repo new best logged; it adds no practised minutes',
    );
  }

  async getTodayFacts(person: Person = SOLE_USER): Promise<TodayFacts> {
    const sessions = await this.listSessions({}, person);
    const pieces: TodayPiece[] = [];
    for (const piece of await this.listPieces()) {
      const stored = await this.readHardBits(piece.id);
      const bits = piece.music.flatMap((m) =>
        hardBitsFor(person, stored.files[m.file] ?? []).map((b) => ({
          file: m.file,
          id: b.id,
          name: b.name,
          fromBar: b.fromBar,
          toBar: b.toBar,
          bestSpeed: b.bestSpeed,
          ...(b.bestHand ? { bestHand: b.bestHand } : {}),
        })),
      );
      const spots: TodaySpot[] = piece.bookmarks.flatMap((b) =>
        b.targetBpm === undefined
          ? []
          : [
              {
                file: b.score,
                id: b.id,
                name: b.name,
                page: b.page,
                targetBpm: b.targetBpm,
                bestBpm: bookmarkBestFor(person, b),
              },
            ],
      );
      const warmUp = isWarmUp(piece.tags);
      if (!piece.pinned && !warmUp && bits.length === 0 && spots.length === 0) continue;
      const mine = sessions.filter((s) => s.pieceId === piece.id);
      const bpms = mine.flatMap((s) => (s.bpm === null ? [] : [s.bpm]));
      pieces.push({
        id: piece.id,
        title: piece.title,
        pinned: piece.pinned,
        targetBpm: piece.targetBpm,
        lastPractisedAt:
          mine.length === 0 ? null : Math.max(...mine.map((s) => Date.parse(s.startedAt))),
        bestBpm: bpms.length === 0 ? null : Math.max(...bpms),
        bits,
        spots,
        tags: piece.tags,
      });
    }
    this.log.debug(
      {
        person: person.key,
        pieces: pieces.length,
        warmUps: pieces.filter((p) => isWarmUp(p.tags)).length,
        bits: pieces.flatMap((p) => p.bits).length,
        spots: pieces.flatMap((p) => p.spots).length,
      },
      'dewidebug repo practise-today facts read',
    );
    return { pieces };
  }

  async addSession(
    input: NewPracticeSession,
    person: Person = SOLE_USER,
  ): Promise<PracticeSession> {
    return this.locked('log', async () => {
      const piece = await this.getPiece(input.pieceId);
      const session = PracticeSession.parse({
        ...input,
        id: newId(),
        ...(person.stamp ? { who: person.stamp } : {}),
      });
      await this.store.appendLine(
        this.logPartsAt(new Date(session.startedAt)),
        JSON.stringify(session),
      );
      const minutes = Math.max(1, Math.round(session.durationSec / 60));
      this.changes.markDirty(
        `Practise ${quote(piece.title)} for ${String(minutes)} min${session.bpm ? ` at ${String(session.bpm)} bpm` : ''}`,
      );
      return session;
    });
  }

  private addFile(
    id: Slug,
    originalName: string,
    source: UploadSource,
    kind: FileKind,
    rules: UploadRules,
  ): Promise<ScoreRef> {
    return this.locked(`piece:${id}`, async () => {
      const piece = await this.getPiece(id, FRESH);
      const taken = new Set(
        [...piece.scores, ...piece.tracks, ...piece.music].map((r) => r.file as string),
      );
      let file: FileName;
      try {
        file = safeFileName(originalName, taken);
      } catch {
        throw new RejectedError(`Unsupported file name: ${originalName}`);
      }
      if (kindOfFile(file) !== kind) {
        throw new RejectedError(KIND_RULES[kind]);
      }
      const size = await this.store.writeUpload(['pieces', id, kind, file], source, rules);
      const ref = { file, name: originalName.replace(/\.[^.]+$/, '') || file };
      const next = Piece.parse({
        ...piece,
        [kind]: [...piece[kind], ref],
        updatedAt: this.now().toISOString(),
      });
      await writeJsonToStore(this.store, ['pieces', id, 'piece.json'], next);
      this.log.info({ id, file, kind, bytes: size }, 'dewidebug repo file stored');
      this.changes.markDirty(`Add ${KIND_NOUN[kind]} ${file} to ${quote(piece.title)}`);
      return ref;
    });
  }

  private async listPieceIds(): Promise<Set<string>> {
    return new Set(await this.store.list(['pieces']));
  }

  private locked<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const guarded = () => this.gate.write(fn);
    const run = previous.then(guarded, guarded);
    const settled = run.catch(() => undefined);
    this.locks.set(key, settled);
    void settled.then(() => {
      if (this.locks.get(key) === settled) this.locks.delete(key);
    });
    return run;
  }
}
