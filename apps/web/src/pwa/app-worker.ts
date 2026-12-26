import {
  buildCache,
  isOurPage,
  mayKeep,
  ourCaches,
  routeOf,
  SAMPLES_CACHE,
  staleCaches,
  type Answer,
  type WorkerBuild,
} from './worker-rules.ts';

export const PAGE_WAIT_MS = 4000;

export interface WorkerWorld {
  scope: string;
  caches: CacheStorage;
  fetch: (request: Request) => Promise<Response>;
  wait: (ms: number) => Promise<void>;
}

const answerOf = (response: Response): Answer => ({
  status: response.status,
  type: response.type,
  redirected: response.redirected,
  contentType: response.headers.get('content-type') ?? '',
});

const couldNot =
  (what: 'read' | 'keep') =>
  (error: unknown): undefined => {
    console.info(`dewidebug worker could not ${what} a file`, { error: String(error) });
    return undefined;
  };

export class AppWorker {
  private readonly cacheName: string;

  constructor(
    private readonly build: WorkerBuild,
    private readonly world: WorkerWorld,
  ) {
    this.cacheName = buildCache(build.builtAt);
  }

  async install(): Promise<void> {
    const cache = await this.world.caches.open(this.cacheName);
    try {
      const page = await this.world.fetch(new Request(this.world.scope, { cache: 'reload' }));
      const html = await page.clone().text();
      if (!isOurPage(answerOf(page), html, this.build.entry))
        throw new Error('The page the server gave is not the app of this build');
      await Promise.all(this.build.files.map((file) => this.keepBuilt(cache, file)));
      await cache.put(this.world.scope, page);
    } catch (error) {
      await this.world.caches.delete(this.cacheName);
      throw error;
    }
  }

  async activate(): Promise<void> {
    const stale = staleCaches(await this.world.caches.keys(), this.build.builtAt);
    await Promise.all(stale.map((name) => this.world.caches.delete(name)));
  }

  async forgetAll(): Promise<void> {
    const names = ourCaches(await this.world.caches.keys());
    await Promise.all(names.map((name) => this.world.caches.delete(name)));
  }

  answer(request: Request): Promise<Response> | null {
    const asked = {
      method: request.method,
      url: request.url,
      mode: request.mode,
      range: request.headers.has('range'),
    };
    switch (routeOf(asked, this.world.scope)) {
      case 'page':
        return this.page(request);
      case 'asset':
        return this.keptOrFetched(request, this.cacheName, () => this.keptAsset(request.url));
      case 'file':
        return this.keptOrFetched(request, this.cacheName);
      case 'sample':
        return this.keptOrFetched(request, SAMPLES_CACHE);
      case 'ignore':
        return null;
    }
  }

  private async page(request: Request): Promise<Response> {
    const network = this.world.fetch(request);
    const inTime = await Promise.race([
      network.catch(() => null),
      this.world.wait(PAGE_WAIT_MS).then(() => null),
    ]);
    if (inTime && inTime.status < 500) return inTime;
    const kept = await this.keptIn(this.cacheName, this.world.scope).catch(couldNot('read'));
    return kept ?? network;
  }

  private async keptOrFetched(
    request: Request,
    cacheName: string,
    look: () => Promise<Response | undefined> = () => this.keptIn(cacheName, request.url),
  ): Promise<Response> {
    const kept = await look().catch(couldNot('read'));
    if (kept) return kept;
    const response = await this.world.fetch(request);
    if (mayKeep(answerOf(response))) {
      const copy = response.clone();
      await this.world.caches
        .open(cacheName)
        .then((cache) => cache.put(request.url, copy))
        .catch(couldNot('keep'));
    }
    return response;
  }

  private async keepBuilt(cache: Cache, file: string): Promise<void> {
    const url = new URL(file, this.world.scope).href;
    const kept = file.startsWith('assets/') ? await this.keptAsset(url) : undefined;
    const response = kept ?? (await this.world.fetch(new Request(url)));
    if (!mayKeep(answerOf(response))) throw new Error(`The server did not give ${file}`);
    await cache.put(url, response);
  }

  private async keptAsset(url: string): Promise<Response | undefined> {
    for (const name of ourCaches(await this.world.caches.keys())) {
      const found = await this.keptIn(name, url);
      if (found) return found;
    }
    return undefined;
  }

  private async keptIn(name: string, url: string): Promise<Response | undefined> {
    const cache = await this.world.caches.open(name);
    return cache.match(url, { ignoreVary: true });
  }
}
