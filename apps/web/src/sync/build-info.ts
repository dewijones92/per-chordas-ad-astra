export interface HashColour {
  readonly bg: string;
  readonly fg: string;
  readonly name: string;
}

export const HASH_COLOURS: Readonly<Record<string, HashColour>> = {
  '0': { bg: '#000000', fg: '#ffffff', name: 'Black' },
  '1': { bg: '#ffffff', fg: '#000000', name: 'White' },
  '2': { bg: '#e6194b', fg: '#ffffff', name: 'Red' },
  '3': { bg: '#f58231', fg: '#000000', name: 'Orange' },
  '4': { bg: '#ffe119', fg: '#000000', name: 'Yellow' },
  '5': { bg: '#bfef45', fg: '#000000', name: 'Lime' },
  '6': { bg: '#3cb44b', fg: '#000000', name: 'Green' },
  '7': { bg: '#008080', fg: '#ffffff', name: 'Teal' },
  '8': { bg: '#42d4f4', fg: '#000000', name: 'Cyan' },
  '9': { bg: '#4363d8', fg: '#ffffff', name: 'Blue' },
  a: { bg: '#911eb4', fg: '#ffffff', name: 'Purple' },
  b: { bg: '#f032e6', fg: '#000000', name: 'Magenta' },
  c: { bg: '#9a6324', fg: '#ffffff', name: 'Brown' },
  d: { bg: '#800000', fg: '#ffffff', name: 'Maroon' },
  e: { bg: '#808080', fg: '#000000', name: 'Grey' },
  f: { bg: '#fabed4', fg: '#000000', name: 'Pink' },
};

export function fullShaFrom(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const sha = raw.trim().toLowerCase();
  return /^[0-9a-f]{7,40}$/.test(sha) ? sha : '';
}

export function shortSha(full: string): string {
  return full === '' ? 'dev' : full.slice(0, 7);
}

export interface HashChip extends HashColour {
  readonly char: string;
}

const UNKNOWN_COLOUR: HashColour = { bg: '#ffffff', fg: '#000000', name: 'Unknown' };

export function hashChips(short: string): HashChip[] {
  return Array.from(short, (char) => {
    const colour = HASH_COLOURS[char] ?? UNKNOWN_COLOUR;
    return { char, bg: colour.bg, fg: colour.fg, name: colour.name };
  });
}

const rawSha: unknown = import.meta.env['VITE_COMMIT_SHA'];
const rawDate: unknown = import.meta.env['VITE_BUILD_DATE'];

export const BUILD_FULL_SHA = fullShaFrom(rawSha);
export const BUILD_SHORT_SHA = shortSha(BUILD_FULL_SHA);
export const BUILD_DATE = typeof rawDate === 'string' ? rawDate : '';

console.info('dewidebug build identity', {
  short: BUILD_SHORT_SHA,
  full: BUILD_FULL_SHA,
  date: BUILD_DATE,
});
