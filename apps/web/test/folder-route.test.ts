import { describe, expect, it } from 'vitest';
import { folderAt, folderHref, isLibrary } from '../src/library/folder-route.ts';

const asRouterGivesIt = (href: string) => decodeURI(href);

describe('the address of a folder', () => {
  const paths = ['Guitar to piano/Tárrega', 'Op. 60/No. 1?', 'Rock & Roll/A#', '100% fun'];

  it.each(paths)('leads back to %s', (path) => {
    const href = folderHref(path);
    expect(href.startsWith('/folder/')).toBe(true);
    expect(href).not.toMatch(/[ ?#]/);
    expect(folderAt(href)).toBe(path);
  });

  it.each(paths)('leads back to %s when the router decoded it first', (path) => {
    expect(folderAt(asRouterGivesIt(folderHref(path)))).toBe(path);
  });

  it('is the library itself for no folder, and for an address that is not a folder', () => {
    expect(folderHref('')).toBe('/');
    expect(folderAt('/')).toBe('');
    expect(folderAt('/piece/waltz')).toBe('');
    expect(folderAt('/folder/')).toBe('');
    expect(folderAt('/folder/a/b/c/d')).toBe('');
  });

  it('counts as the library, a piece does not', () => {
    expect(isLibrary('/')).toBe(true);
    expect(isLibrary('/folder/Guitar')).toBe(true);
    expect(isLibrary('/piece/waltz')).toBe(false);
  });
});
