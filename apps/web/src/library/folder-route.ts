import { readFolderText } from '@pcaa/shared';

const ROUTE = '/folder/';

export const FOLDER_ROUTE = `${ROUTE}*`;

function decoded(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

export function folderHref(path: string): string {
  if (path === '') return '/';
  return ROUTE + path.split('/').map(encodeURIComponent).join('/');
}

export function folderAt(location: string): string {
  if (!location.startsWith(ROUTE)) return '';
  const names = location.slice(ROUTE.length).split('/').map(decoded);
  const reading = readFolderText(names.join('/'));
  return reading.kind === 'folder' ? reading.path : '';
}

export const isLibrary = (location: string): boolean =>
  location === '/' || location.startsWith(ROUTE);
