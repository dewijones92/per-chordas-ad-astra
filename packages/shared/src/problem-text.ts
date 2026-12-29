export const MAX_LINE_CHARS = 1_000;

const REMOVED = '[removed]';
const EMAIL = /[\w.+-]{1,64}(?:@|%40)[\w-]+(?:\.[\w-]+)+/gi;
const NAME_IN_ADDRESS = /(:\/\/)[^\s/@"']+@/g;
const AFTER_AN_ADDRESS = /([a-z][a-z0-9+.-]{0,20}:\/\/[^\s"'<>?#]*)[?#][^\s"'<>]+/gi;
const AFTER_A_PATH = /(\/[\w.%~/-]*)\?[^\s"'<>]+/g;
const HEADER = /\b((?:proxy-)?authorization|(?:set-)?cookie)\b["']?\s*[:=]\s*["']?[^"'\n]+/gi;
const NAMED_SECRET =
  /\b((?:access_|refresh_|id_)?token|password|passwd|secret|api[-_]?key|sealed)\b["']?\s*[:=]\s*["']?[^\s"',;}]+/gi;
const BEARER = /\b(bearer)\s+[\w.~+/=-]{8,}/gi;
const KNOWN_TOKEN =
  /\b(?:eyJ[\w-]{8,}(?:\.[\w-]+){1,2}|ya29\.[\w-]{8,}|gh[opsru]_\w{16,}|github_pat_\w{16,}|sk-[\w-]{16,})/g;
const LONG_MIXED = /\b(?=[\w-]*\d)(?=[\w-]*[A-Z])(?=[\w-]*[a-z])[\w-]{40,}/g;

export function withoutSecrets(text: string): string {
  return text
    .replace(NAME_IN_ADDRESS, '$1')
    .replace(AFTER_AN_ADDRESS, `$1?${REMOVED}`)
    .replace(AFTER_A_PATH, `$1?${REMOVED}`)
    .replace(HEADER, `$1: ${REMOVED}`)
    .replace(NAMED_SECRET, `$1: ${REMOVED}`)
    .replace(BEARER, `$1 ${REMOVED}`)
    .replace(KNOWN_TOKEN, REMOVED)
    .replace(LONG_MIXED, REMOVED)
    .replace(EMAIL, '[email]');
}

export function cutAtAWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const kept = text.slice(0, max - 1);
  return `${kept.slice(0, Math.max(0, kept.lastIndexOf(' ')))}…`;
}

export const safeLine = (text: string): string => cutAtAWord(withoutSecrets(text), MAX_LINE_CHARS);
