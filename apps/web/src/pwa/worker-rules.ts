export const CACHE_PREFIX = 'per-chordas-ad-astra/';
export const SAMPLES_CACHE = `${CACHE_PREFIX}samples`;
const BUILD_PREFIX = `${CACHE_PREFIX}build-`;
const ROOT_MARK = '<div id="root">';

export interface WorkerBuild {
  builtAt: number;
  entry: string;
  files: readonly string[];
}

export type Route = 'page' | 'asset' | 'sample' | 'file' | 'ignore';

export interface Asked {
  method: string;
  url: string;
  mode: string;
  range: boolean;
}

export interface Answer {
  status: number;
  type: string;
  redirected: boolean;
  contentType: string;
}

export const buildCache = (builtAt: number): string => `${BUILD_PREFIX}${String(builtAt)}`;

export function routeOf(asked: Asked, scope: string): Route {
  if (asked.method !== 'GET' || asked.range || !asked.url.startsWith(scope)) return 'ignore';
  const path = asked.url.slice(scope.length).split(/[?#]/)[0] ?? '';
  if (/^(?:api|healthz|oauth2)(?:\/|$)/.test(path)) return 'ignore';
  if (asked.mode === 'navigate')
    return path.startsWith('folder/') || !path.includes('.') ? 'page' : 'ignore';
  if (path.startsWith('assets/')) return 'asset';
  if (path.startsWith('piano/')) return 'sample';
  if (path.startsWith('pdfjs/') || path === 'favicon.svg') return 'file';
  return 'ignore';
}

const ours = (answer: Answer): boolean =>
  answer.status === 200 && answer.type === 'basic' && !answer.redirected;

const isHtml = (answer: Answer): boolean => answer.contentType.toLowerCase().includes('text/html');

export function isOurPage(answer: Answer, html: string, entry: string): boolean {
  return ours(answer) && isHtml(answer) && html.includes(ROOT_MARK) && html.includes(entry);
}

export function mayKeep(answer: Answer): boolean {
  return ours(answer) && answer.contentType !== '' && !isHtml(answer);
}

const builtAtOf = (name: string): number | null => {
  if (!name.startsWith(BUILD_PREFIX)) return null;
  const at = Number(name.slice(BUILD_PREFIX.length));
  return Number.isFinite(at) ? at : null;
};

export function staleCaches(names: readonly string[], builtAt: number): string[] {
  const others = names
    .map((name) => ({ name, at: builtAtOf(name) }))
    .filter((found): found is { name: string; at: number } => found.at !== null)
    .filter(({ at }) => at !== builtAt)
    .sort((a, b) => b.at - a.at);
  return others.slice(1).map(({ name }) => name);
}

export const ourCaches = (names: readonly string[]): string[] =>
  names.filter((name) => name.startsWith(CACHE_PREFIX));
