import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { ResumeState } from '../resume.ts';
import { HardBits, Piece } from '../schemas.ts';
import { stringifyForGit } from './file-store.ts';
import { hardBitsFor, pieceFor, type Person } from './person.ts';

export type StoredEntry =
  { path: string; kind: 'text'; text: string } | { path: string; kind: 'bytes'; bytes: Uint8Array };

export const LIBRARY_RESUME_FILE = 'resume.json';

export class NotALibraryError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'NotALibraryError';
  }
}

export function isLibraryTextPath(path: string): boolean {
  return /\.jsonl?$/.test(path) || path === 'schema-version';
}

export function isLibraryPath(path: string): boolean {
  const parts = path.split('/');
  return parts.every((part) => part !== '' && part !== '..' && !part.startsWith('.'));
}

const PIECE_FILE = /^pieces\/[^/]+\/piece\.json$/;
const HARD_BITS_FILE = /^pieces\/[^/]+\/hard-bits\.json$/;
const LOG_FILE = /^log\/\d{4}\/\d{2}\.jsonl$/;

function ownLogLines(person: Person, text: string): string {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      let json: unknown;
      try {
        json = JSON.parse(line);
      } catch {
        return person.owner ? [line] : [];
      }
      if (typeof json !== 'object' || json === null || Array.isArray(json)) {
        return person.owner ? [line] : [];
      }
      const { who, ...rest } = json as Record<string, unknown>;
      const stamp = typeof who === 'string' ? who : undefined;
      return person.owns(stamp) ? [JSON.stringify(rest)] : [];
    })
    .map((line) => `${line}\n`)
    .join('');
}

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function ownCopyOf(person: Person, entry: StoredEntry): StoredEntry | null {
  if (entry.kind !== 'text') return entry;
  const { path, text } = entry;
  if (LOG_FILE.test(path)) {
    const own = ownLogLines(person, text);
    return own === '' ? null : { path, kind: 'text', text: own };
  }
  if (PIECE_FILE.test(path)) {
    const piece = Piece.safeParse(jsonOf(text));
    if (!piece.success) return entry;
    return { path, kind: 'text', text: `${stringifyForGit(pieceFor(person, piece.data))}\n` };
  }
  if (HARD_BITS_FILE.test(path)) {
    const bits = HardBits.safeParse(jsonOf(text));
    if (!bits.success) return entry;
    const files = Object.fromEntries(
      Object.entries(bits.data.files).map(([file, list]) => [file, hardBitsFor(person, list)]),
    );
    return { path, kind: 'text', text: `${stringifyForGit({ files })}\n` };
  }
  return entry;
}

export function ownLibrary(
  person: Person,
  entries: readonly StoredEntry[],
  resume: ResumeState,
): StoredEntry[] {
  const own = entries
    .filter((entry) => isLibraryPath(entry.path) && entry.path !== LIBRARY_RESUME_FILE)
    .flatMap((entry) => {
      const copy = ownCopyOf(person, entry);
      return copy ? [copy] : [];
    });
  return [
    ...own,
    { path: LIBRARY_RESUME_FILE, kind: 'text', text: `${stringifyForGit(resume)}\n` },
  ];
}

export function zipLibrary(entries: readonly StoredEntry[]): Uint8Array {
  return zipSync(
    Object.fromEntries(
      entries.map((entry) => [
        entry.path,
        entry.kind === 'text' ? strToU8(entry.text) : entry.bytes,
      ]),
    ),
  );
}

function commonFolder(names: readonly string[]): string {
  const first = names[0]?.split('/')[0];
  if (first === undefined || names.some((name) => name.startsWith('pieces/'))) return '';
  return names.every((name) => name.startsWith(`${first}/`)) ? `${first}/` : '';
}

export function unzipLibrary(bytes: Uint8Array): StoredEntry[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch (error) {
    throw new NotALibraryError(
      `not a zip file (${error instanceof Error ? error.message : String(error)})`,
    );
  }
  const names = Object.keys(files).filter((name) => !name.endsWith('/'));
  const folder = commonFolder(names);
  const entries = names.flatMap((name): StoredEntry[] => {
    const path = name.slice(folder.length);
    const data = files[name];
    if (data === undefined || !isLibraryPath(path) || path.includes('\\')) return [];
    return isLibraryTextPath(path)
      ? [{ path, kind: 'text', text: strFromU8(data) }]
      : [{ path, kind: 'bytes', bytes: data }];
  });
  if (!entries.some((entry) => PIECE_FILE.test(entry.path))) {
    throw new NotALibraryError('it holds no pieces (no pieces/<piece>/piece.json)');
  }
  return entries;
}
