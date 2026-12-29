import {
  kindOfFile,
  type Annotations,
  type Fingering,
  type HandMoves,
  type HardBits,
  type Loops,
  type Piece,
} from '@pcaa/shared';
import { spotsOnScore } from './hard-spots.ts';

export type Removable =
  | 'drawings'
  | 'turnedPages'
  | 'hardSpots'
  | 'bookmarks'
  | 'pageBars'
  | 'loops'
  | 'hardBits'
  | 'fingering'
  | 'hands'
  | 'transpose'
  | 'described'
  | 'recordingOf'
  | 'performance'
  | 'source';

export type RemovalFacts = Partial<Record<Removable, number | null>>;

export interface RemovalReads {
  getPiece: (id: string) => Promise<Piece>;
  getAnnotations: (
    id: string,
    file: string,
    layer?: 'notation' | 'falling',
  ) => Promise<Annotations>;
  getLoops: (id: string) => Promise<Loops>;
  getHardBits: (id: string) => Promise<HardBits>;
  getFingering: (id: string) => Promise<Fingering>;
  getHands: (id: string) => Promise<HandMoves>;
}

const drawn = (marks: Annotations): number => Object.values(marks.pages).flat().length;

const turned = (marks: Annotations): number =>
  Object.values(marks.turns ?? {}).filter((turn) => turn !== 0).length;

const sizeOf = (held: object | undefined): number => Object.keys(held ?? {}).length;

export type RemovalStatus =
  { kind: 'idle' } | { kind: 'checking' } | { kind: 'removing' } | { kind: 'failed'; why: string };

export const REMOVAL_IDLE: RemovalStatus = { kind: 'idle' };

export interface RemovalSteps<T> {
  file: string;
  ask: () => Promise<string>;
  confirm: (question: string) => boolean;
  remove: () => Promise<T>;
  report: (status: RemovalStatus) => void;
}

export async function runRemoval<T>(steps: RemovalSteps<T>): Promise<T | null> {
  const { file, report } = steps;
  report({ kind: 'checking' });
  try {
    const question = await steps.ask();
    const accepted = steps.confirm(question);
    console.info('dewidebug remove file confirmed or cancelled', { file, accepted });
    if (!accepted) {
      report(REMOVAL_IDLE);
      return null;
    }
    report({ kind: 'removing' });
    const result = await steps.remove();
    console.info('dewidebug remove file done', { file });
    report(REMOVAL_IDLE);
    return result;
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    console.warn('dewidebug remove file failed', { file, why });
    report({ kind: 'failed', why });
    return null;
  }
}

function onThePiece(piece: Piece, file: string): RemovalFacts {
  const hardSpots = spotsOnScore(piece.bookmarks, file);
  const music = piece.music.find((ref) => ref.file === file);
  const ref = music ?? [...piece.scores, ...piece.tracks].find((r) => r.file === file);
  const written = [music?.about, music?.level, music?.checks?.[0]];
  return {
    hardSpots,
    bookmarks: piece.bookmarks.filter((mark) => mark.score === file).length - hardSpots,
    pageBars: sizeOf(piece.pageBars?.[file]),
    transpose: (music?.transpose ?? 0) === 0 ? 0 : 1,
    described: written.some((said) => said !== undefined) ? 1 : 0,
    recordingOf: piece.music.filter((version) => version.recording === file).length,
    performance: music?.performance === undefined ? 0 : 1,
    source: ref?.source ? 1 : 0,
  };
}

async function savedBeside(reads: RemovalReads, id: string, file: string): Promise<RemovalFacts> {
  const count = async <T>(
    what: Removable,
    read: Promise<T>,
    of: (saved: T) => number,
  ): Promise<number | null> => {
    try {
      return of(await read);
    } catch (error) {
      console.warn('dewidebug remove file could not check what goes with it', {
        file,
        what,
        error: String(error),
      });
      return null;
    }
  };
  const kind = kindOfFile(file);
  if (kind === 'tracks') {
    return {
      loops: await count('loops', reads.getLoops(id), (l) => l.tracks[file]?.length ?? 0),
    };
  }
  if (kind === 'scores') {
    const marks = reads.getAnnotations(id, file);
    const [drawings, turnedPages] = await Promise.all([
      count('drawings', marks, drawn),
      count('turnedPages', marks, turned),
    ]);
    return { drawings, turnedPages };
  }
  const [notation, falling, hardBits, fingering, hands] = await Promise.all([
    count('drawings', reads.getAnnotations(id, file), drawn),
    count('drawings', reads.getAnnotations(id, file, 'falling'), drawn),
    count('hardBits', reads.getHardBits(id), (bits) => bits.files[file]?.length ?? 0),
    count('fingering', reads.getFingering(id), (fingers) => sizeOf(fingers.files[file])),
    count('hands', reads.getHands(id), (moves) => sizeOf(moves.files[file])),
  ]);
  const drawings = notation === null || falling === null ? null : notation + falling;
  return { drawings, hardBits, fingering, hands };
}

export async function readRemovalFacts(
  reads: RemovalReads,
  id: string,
  file: string,
): Promise<RemovalFacts> {
  const onPiece = onThePiece(await reads.getPiece(id), file);
  const facts = { ...(await savedBeside(reads, id, file)), ...onPiece };
  console.info('dewidebug remove file facts', { file, ...facts });
  return facts;
}
