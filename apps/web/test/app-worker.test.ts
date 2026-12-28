import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppWorker, type WorkerWorld } from '../src/pwa/app-worker.ts';
import {
  buildCache,
  CACHE_PREFIX,
  isOurPage,
  mayKeep,
  routeOf,
  SAMPLES_CACHE,
  staleCaches,
  type Answer,
} from '../src/pwa/worker-rules.ts';

const SCOPE = 'https://music.test/app/';
const ENTRY = 'assets/index-new.js';
const APP = `<!doctype html><script src="/app/${ENTRY}"></script><div id="root"></div>`;
const SIGN_IN = '<!doctype html><title>Sign in with Google</title>';

function answer(body: string, contentType: string, patch: Partial<Answer> = {}): Response {
  const { status = 200, type = 'basic', redirected = false } = patch;
  const response = new Response(body, { status, headers: { 'content-type': contentType } });
  const dress = (each: Response): Response =>
    Object.defineProperties(each, {
      type: { value: type },
      redirected: { value: redirected },
      clone: { value: () => dress(Response.prototype.clone.call(each)) },
    });
  return dress(response);
}

class FakeCache {
  readonly held = new Map<string, Response>();
  put = (key: string, response: Response): Promise<void> => {
    this.held.set(key, response);
    return Promise.resolve();
  };
  match = (key: string): Promise<Response | undefined> =>
    Promise.resolve(this.held.get(key)?.clone());
}

class FakeCaches {
  readonly all = new Map<string, FakeCache>();
  open = (name: string): Promise<FakeCache> => {
    const cache = this.all.get(name) ?? new FakeCache();
    this.all.set(name, cache);
    return Promise.resolve(cache);
  };
  keys = (): Promise<string[]> => Promise.resolve([...this.all.keys()]);
  delete = (name: string): Promise<boolean> => Promise.resolve(this.all.delete(name));
}

const asked = (path: string, mode = 'cors', headers: Record<string, string> = {}): Request =>
  ({
    method: 'GET',
    url: `${SCOPE}${path}`,
    mode,
    headers: new Headers(headers),
  }) as unknown as Request;

describe('what the worker touches', () => {
  const route = (path: string, patch: Partial<Parameters<typeof routeOf>[0]> = {}) =>
    routeOf({ method: 'GET', url: `${SCOPE}${path}`, mode: 'cors', range: false, ...patch }, SCOPE);

  it('is the app and its own files', () => {
    expect(route('', { mode: 'navigate' })).toBe('page');
    expect(route('piece/romanza?bit=1', { mode: 'navigate' })).toBe('page');
    expect(route('folder/Op.%2060/No.%201', { mode: 'navigate' })).toBe('page');
    expect(route('assets/index-abc.js')).toBe('asset');
    expect(route('piano/C4v8.mp3')).toBe('sample');
    expect(route('pdfjs/cmaps/H.bcmap')).toBe('file');
  });

  it('is never what people wrote, nor a sign-in, an upload, part of a file or another site', () => {
    expect(route('api/pieces')).toBe('ignore');
    expect(route('api/pieces/a/files/a.pdf', { mode: 'navigate' })).toBe('ignore');
    expect(route('healthz')).toBe('ignore');
    expect(route('oauth2/callback?code=1', { mode: 'navigate' })).toBe('ignore');
    expect(route('assets/index-abc.js', { method: 'POST' })).toBe('ignore');
    expect(route('piano/C4v8.mp3', { range: true })).toBe('ignore');
    expect(route('privacy.html', { mode: 'navigate' })).toBe('ignore');
    expect(route('sw.js')).toBe('ignore');
    expect(route('manifest.webmanifest')).toBe('ignore');
    expect(route('', { url: 'https://music.test/other-app/' })).toBe('ignore');
    expect(route('', { url: 'https://www.googleapis.com/drive/v3/files' })).toBe('ignore');
  });
});

describe('what the worker keeps', () => {
  const page: Answer = {
    status: 200,
    type: 'basic',
    redirected: false,
    contentType: 'text/html; charset=utf-8',
  };

  it('takes only the page of its own build for the app', () => {
    expect(isOurPage(page, APP, ENTRY)).toBe(true);
    expect(isOurPage(page, SIGN_IN, ENTRY)).toBe(false);
    expect(isOurPage(page, APP.replace('index-new', 'index-old'), ENTRY)).toBe(false);
    expect(isOurPage({ ...page, redirected: true }, APP, ENTRY)).toBe(false);
    expect(isOurPage({ ...page, status: 503 }, APP, ENTRY)).toBe(false);
  });

  it('never takes a page for a file, whatever its status says', () => {
    const file = { ...page, contentType: 'text/javascript' };
    expect(mayKeep(file)).toBe(true);
    expect(mayKeep(page)).toBe(false);
    expect(mayKeep({ ...file, contentType: '' })).toBe(false);
    expect(mayKeep({ ...file, type: 'opaque' })).toBe(false);
    expect(mayKeep({ ...file, status: 206 })).toBe(false);
    expect(mayKeep({ ...file, redirected: true })).toBe(false);
  });

  it('keeps the build before this one, and leaves the caches of other apps alone', () => {
    const names = [
      buildCache(100),
      buildCache(300),
      buildCache(200),
      SAMPLES_CACHE,
      'other-app/build-1',
      `${CACHE_PREFIX}build-what`,
    ];
    expect(staleCaches(names, 300)).toEqual([buildCache(100)]);
    expect(staleCaches([buildCache(300)], 300)).toEqual([]);
  });
});

describe('the worker', () => {
  let caches: FakeCaches;
  let server: Map<string, () => Response>;
  let online: boolean;
  let tooSlow: boolean;
  const fetched = vi.fn();

  const workerOf = (builtAt: number, files: string[] = [ENTRY, 'favicon.svg']) =>
    new AppWorker(
      { builtAt, entry: ENTRY, files },
      {
        scope: SCOPE,
        caches: caches as unknown as WorkerWorld['caches'],
        fetch: ({ url }) => {
          fetched(url.slice(SCOPE.length));
          const give = server.get(url.slice(SCOPE.length));
          if (!online || !give) return Promise.reject(new TypeError('Failed to fetch'));
          return tooSlow ? new Promise(() => undefined) : Promise.resolve(give());
        },
        wait: () => (tooSlow ? Promise.resolve() : new Promise(() => undefined)),
      },
    );
  const textOf = async (response: Promise<Response> | null) => (await response)?.text();
  const stored = (name: string) => [...(caches.all.get(name)?.held.keys() ?? [])];

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    fetched.mockClear();
    caches = new FakeCaches();
    online = true;
    tooSlow = false;
    server = new Map([
      ['', () => answer(APP, 'text/html')],
      ['piece/romanza', () => answer(APP, 'text/html')],
      [ENTRY, () => answer('the app', 'text/javascript')],
      ['favicon.svg', () => answer('<svg/>', 'image/svg+xml')],
      ['piano/C4v8.mp3', () => answer('ding', 'audio/mpeg')],
      ['pdfjs/a.wasm', () => answer('wasm', 'application/wasm')],
    ]);
  });

  it('opens the app without a connection, on any page', async () => {
    const worker = workerOf(300);
    await worker.install();
    online = false;
    expect(await textOf(worker.answer(asked('piece/romanza', 'navigate')))).toBe(APP);
    expect(await textOf(worker.answer(asked(ENTRY)))).toBe('the app');
  });

  it('opens the kept app when the server is slow or broken', async () => {
    const worker = workerOf(300);
    await worker.install();
    server.set('', () => answer('Bad gateway', 'text/html', { status: 502 }));
    expect(await textOf(worker.answer(asked('', 'navigate')))).toBe(APP);
    tooSlow = true;
    expect(await textOf(worker.answer(asked('', 'navigate')))).toBe(APP);
  });

  it('hands the sign-in page to the person and keeps nothing of it', async () => {
    const worker = workerOf(300);
    await worker.install();
    for (const path of server.keys()) server.set(path, () => answer(SIGN_IN, 'text/html'));
    expect(await textOf(worker.answer(asked('', 'navigate')))).toBe(SIGN_IN);
    expect(await textOf(worker.answer(asked('piano/C4v8.mp3')))).toBe(SIGN_IN);
    expect(stored(SAMPLES_CACHE)).toEqual([]);
    online = false;
    expect(await textOf(worker.answer(asked('', 'navigate')))).toBe(APP);
  });

  it('does not install from a sign-in page, and leaves nothing half-kept', async () => {
    server.set('', () => answer(SIGN_IN, 'text/html'));
    await expect(workerOf(300).install()).rejects.toThrow('not the app of this build');
    server.set('', () => answer(APP, 'text/html'));
    server.set(ENTRY, () => answer(SIGN_IN, 'text/html'));
    await expect(workerOf(300).install()).rejects.toThrow('did not give');
    expect([...caches.all.keys()]).toEqual([]);
  });

  it('keeps a sound or a pdf.js file at its first use, and asks for it once', async () => {
    const worker = workerOf(300);
    await worker.install();
    fetched.mockClear();
    for (const path of ['piano/C4v8.mp3', 'pdfjs/a.wasm']) {
      await textOf(worker.answer(asked(path)));
      await textOf(worker.answer(asked(path)));
    }
    expect(fetched.mock.calls).toEqual([['piano/C4v8.mp3'], ['pdfjs/a.wasm']]);
    expect(stored(SAMPLES_CACHE)).toEqual([`${SCOPE}piano/C4v8.mp3`]);
    expect(stored(buildCache(300))).toContain(`${SCOPE}pdfjs/a.wasm`);
  });

  it('still gives an open page of the build before its files, after the new one took over', async () => {
    const old = 'assets/lazy-old.js';
    server.set(old, () => answer('old part', 'text/javascript'));
    await workerOf(200, [ENTRY, old]).install();
    server.delete(old);
    fetched.mockClear();
    const worker = workerOf(300);
    await worker.install();
    await worker.activate();
    expect(fetched.mock.calls).not.toContainEqual([ENTRY]);
    expect(await textOf(worker.answer(asked(old)))).toBe('old part');
    await workerOf(400).install();
    await workerOf(400).activate();
    expect([...caches.all.keys()].sort()).toEqual([buildCache(300), buildCache(400)]);
  });

  it('asks for pdf.js again after an update, because its files have no build in their name', async () => {
    const before = workerOf(200);
    await before.install();
    await textOf(before.answer(asked('pdfjs/a.wasm')));
    server.set('pdfjs/a.wasm', () => answer('newer wasm', 'application/wasm'));
    const worker = workerOf(300);
    await worker.install();
    expect(await textOf(worker.answer(asked('pdfjs/a.wasm')))).toBe('newer wasm');
  });

  it('can be switched off: it forgets all it kept, and nothing of another app', async () => {
    const worker = workerOf(300);
    await worker.install();
    await caches.open('other-app/build-1');
    await worker.forgetAll();
    expect([...caches.all.keys()]).toEqual(['other-app/build-1']);
  });

  it('still hands out every file and page when the browser cannot store anything', async () => {
    const worker = workerOf(300);
    const broken = () => Promise.reject(new Error('the disk is full'));
    Object.assign(caches, { open: broken });
    expect(await textOf(worker.answer(asked(ENTRY)))).toBe('the app');
    expect(await textOf(worker.answer(asked('piano/C4v8.mp3')))).toBe('ding');
    expect(await textOf(worker.answer(asked('', 'navigate')))).toBe(APP);
    Object.assign(caches, { keys: broken });
    expect(await textOf(worker.answer(asked(ENTRY)))).toBe('the app');
  });

  it('does not answer for the server', () => {
    expect(workerOf(300).answer(asked('api/pieces'))).toBeNull();
    expect(workerOf(300).answer(asked('piano/C4v8.mp3', 'cors', { range: 'bytes=0-' }))).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });
});
