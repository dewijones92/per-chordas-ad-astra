import { FolderPath, MAX_FOLDER_LEVELS, MAX_FOLDER_NAME } from './schemas.ts';

export type FolderReading =
  | { kind: 'none' }
  | { kind: 'folder'; path: string }
  | { kind: 'too-deep' }
  | { kind: 'name-too-long' };

export function readFolderText(text: string): FolderReading {
  const names = text
    .split('/')
    .map((name) => name.trim())
    .filter((name) => name !== '');
  if (names.length === 0) return { kind: 'none' };
  if (names.length > MAX_FOLDER_LEVELS) return { kind: 'too-deep' };
  if (names.some((name) => name.length > MAX_FOLDER_NAME)) return { kind: 'name-too-long' };
  return { kind: 'folder', path: FolderPath.parse(names.join('/')) };
}

export interface InFolder {
  folder?: string | undefined;
}

export interface FolderHere {
  path: string;
  name: string;
  pieces: number;
}

export function folderTrail(path: string): { path: string; name: string }[] {
  const names = path === '' ? [] : path.split('/');
  return names.map((name, i) => ({ name, path: names.slice(0, i + 1).join('/') }));
}

export function allFolders(pieces: readonly InFolder[]): string[] {
  const paths = pieces.flatMap((p) => folderTrail(p.folder ?? '').map((step) => step.path));
  return [...new Set(paths)].sort((a, b) => a.localeCompare(b));
}

export const isInside = (piece: InFolder, path: string): boolean =>
  path === '' || piece.folder === path || (piece.folder?.startsWith(`${path}/`) ?? false);

export function foldersAt(pieces: readonly InFolder[], path: string): FolderHere[] {
  const depth = folderTrail(path).length + 1;
  return allFolders(pieces)
    .map((folder) => ({ folder, trail: folderTrail(folder) }))
    .filter(({ folder, trail }) => trail.length === depth && isInside({ folder }, path))
    .map(({ folder, trail }) => ({
      path: folder,
      name: trail.at(-1)?.name ?? folder,
      pieces: pieces.filter((p) => isInside(p, folder)).length,
    }));
}

export const piecesAt = <T extends InFolder>(pieces: readonly T[], path: string): T[] =>
  pieces.filter((p) => (p.folder ?? '') === path);
