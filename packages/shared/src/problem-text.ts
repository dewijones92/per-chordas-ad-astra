export const MAX_LINE_CHARS = 1_000;
export const MAX_RAW_LINE_CHARS = 4 * MAX_LINE_CHARS;

const REMOVED = '[removed]';
const NAME_OR_EMAIL = /[\w.+-]+((?:@|%40)[\w-]+(?:\.[\w-]+)+)?/g;
const NAME_IN_ADDRESS = /(:\/\/)[^\s/@"']+@/g;
const UNBROKEN = /[^\s"'<>]+/g;
const HEADER = /\b((?:proxy-)?authorization|(?:set-)?cookie)\b["']?\s*[:=]\s*["']?[^"'\n]+/gi;
const NAMED_SECRET =
  /\b((?:access_|refresh_|id_)?token|password|passwd|secret|api[-_]?key|sealed)\b["']?\s*[:=]\s*["']?[^\s"',;}]+/gi;
const BEARER = /\b(bearer)\s+[\w.~+/=-]{8,}/gi;
const KNOWN_TOKEN =
  /\b(?:eyJ[\w-]{8,}(?:\.[\w-]+){0,2}|ya29\.[\w-]{8,}|gh[opsru]_\w{16,}|github_pat_\w{16,}|sk-[\w-]{16,})/g;
const LONG_WORD = /[\w-]{40,}/g;

function firstAfter(text: string, start: string, marks: RegExp): number {
  const from = text.indexOf(start);
  if (from === -1) return Infinity;
  const found = text.slice(from + start.length).search(marks);
  return found === -1 ? Infinity : from + start.length + found;
}

function withoutQuery(word: string): string {
  const cut = Math.min(firstAfter(word, '://', /[?#]/), firstAfter(word, '/', /\?/));
  return cut < word.length - 1 ? `${word.slice(0, cut)}?${REMOVED}` : word;
}

const withoutMixedWord = (word: string): string =>
  /\d/.test(word) && /[A-Z]/.test(word) && /[a-z]/.test(word) ? REMOVED : word;

const withoutEmail = (word: string, domain?: string): string =>
  domain === undefined ? word : '[email]';

export function withoutSecrets(text: string): string {
  return text
    .replace(NAME_IN_ADDRESS, '$1')
    .replace(UNBROKEN, withoutQuery)
    .replace(HEADER, `$1: ${REMOVED}`)
    .replace(NAMED_SECRET, `$1: ${REMOVED}`)
    .replace(BEARER, `$1 ${REMOVED}`)
    .replace(KNOWN_TOKEN, REMOVED)
    .replace(LONG_WORD, withoutMixedWord)
    .replace(NAME_OR_EMAIL, withoutEmail);
}

export function cutAtAWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const kept = text.slice(0, max - 1);
  return `${kept.slice(0, Math.max(0, kept.lastIndexOf(' ')))}…`;
}

export const safeLine = (text: string): string => cutAtAWord(withoutSecrets(text), MAX_LINE_CHARS);
