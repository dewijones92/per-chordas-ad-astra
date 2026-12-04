import type { FileStore } from '@pcaa/shared';
import type { StoredEntry } from './idb-store.ts';

export interface LocalExport {
  exportEntries(): Promise<StoredEntry[]>;
}

export interface CopyReport {
  copied: number;
  alreadyThere: number;
  files: number;
}

export class CopyToDriveError extends Error {
  readonly copied: number;
  readonly total: number;
  readonly reason: string;

  constructor(copied: number, total: number, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(reason);
    this.name = 'CopyToDriveError';
    this.copied = copied;
    this.total = total;
    this.reason = reason;
  }
}

const PIECE_FILE = 'piece.json';

async function copyEntry(entry: StoredEntry, dest: FileStore): Promise<void> {
  const parts = entry.path.split('/');
  if (entry.kind === 'text') {
    await dest.writeText(parts, entry.text);
    return;
  }
  await dest.writeUpload(parts, entry.bytes, {
    maxBytes: Number.MAX_SAFE_INTEGER,
    tooLarge: () => new Error('File too large'),
  });
}

async function holds(dest: FileStore, entry: StoredEntry): Promise<boolean> {
  const parts = entry.path.split('/');
  const found = entry.kind === 'text' ? await dest.readText(parts) : await dest.readBytes(parts);
  return found !== null;
}

function pieceIdOf(entry: StoredEntry): string | null {
  const parts = entry.path.split('/');
  return parts[0] === 'pieces' && parts.length >= 3 ? (parts[1] ?? null) : null;
}

export async function copyMissingToDrive(
  local: LocalExport,
  drive: FileStore,
): Promise<CopyReport> {
  const entries = await local.exportEntries();
  const byPiece = new Map<string, StoredEntry[]>();
  const others: StoredEntry[] = [];
  for (const entry of entries) {
    const id = pieceIdOf(entry);
    if (id === null) others.push(entry);
    else byPiece.set(id, [...(byPiece.get(id) ?? []), entry]);
  }
  const report: CopyReport = { copied: 0, alreadyThere: 0, files: 0 };
  console.info('dewidebug drive copy starting', {
    pieces: byPiece.size,
    otherFiles: others.length,
  });
  try {
    for (const [id, pieceEntries] of byPiece) {
      if ((await drive.readText(['pieces', id, PIECE_FILE])) !== null) {
        report.alreadyThere += 1;
        console.info('dewidebug drive copy: piece already in Drive, left as it is', { id });
        continue;
      }
      const pieceFile = `pieces/${id}/${PIECE_FILE}`;
      const ordered = [
        ...pieceEntries.filter((e) => e.path !== pieceFile),
        ...pieceEntries.filter((e) => e.path === pieceFile),
      ];
      for (const entry of ordered) {
        await copyEntry(entry, drive);
        report.files += 1;
      }
      report.copied += 1;
      console.info('dewidebug drive copy: piece copied', { id, files: ordered.length });
    }
    for (const entry of others) {
      if (await holds(drive, entry)) {
        console.info('dewidebug drive copy: file already in Drive, left as it is', {
          path: entry.path,
        });
        continue;
      }
      await copyEntry(entry, drive);
      report.files += 1;
    }
  } catch (error) {
    console.warn('dewidebug drive copy stopped', {
      copied: report.copied,
      pieces: byPiece.size,
      error: String(error),
    });
    throw new CopyToDriveError(report.copied, byPiece.size, error);
  }
  console.info('dewidebug drive copy finished', { ...report });
  return report;
}
