import { AppWorker } from './app-worker.ts';
import type { WorkerBuild } from './worker-rules.ts';

interface Waiting {
  waitUntil: (work: Promise<unknown>) => void;
}

interface Fetching extends Waiting {
  readonly request: Request;
  respondWith: (answer: Promise<Response>) => void;
}

interface WorkerScope {
  readonly registration: { readonly scope: string; unregister: () => Promise<boolean> };
  readonly clients: {
    claim: () => Promise<void>;
    matchAll: () => Promise<readonly { postMessage: (message: unknown) => void }[]>;
  };
  skipWaiting: () => Promise<void>;
  addEventListener: ((type: 'install' | 'activate', heard: (event: Waiting) => void) => void) &
    ((type: 'fetch', heard: (event: Fetching) => void) => void);
}

const scope = self as unknown as WorkerScope;
const build = JSON.parse('__PCAA_BUILD__') as WorkerBuild;
const worker = new AppWorker(build, {
  scope: scope.registration.scope,
  caches,
  fetch: (request) => fetch(request),
  wait: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
});

async function install(): Promise<void> {
  if (__PWA_ON__) await worker.install();
  await scope.skipWaiting();
}

async function activate(): Promise<void> {
  if (!__PWA_ON__) {
    await worker.forgetAll();
    await scope.registration.unregister();
    return;
  }
  await worker.activate();
  await scope.clients.claim();
  for (const page of await scope.clients.matchAll())
    page.postMessage({ kind: 'build-ready', entry: build.entry });
}

scope.addEventListener('install', (event) => {
  event.waitUntil(install());
});
scope.addEventListener('activate', (event) => {
  event.waitUntil(activate());
});
if (__PWA_ON__) {
  scope.addEventListener('fetch', (event) => {
    const answer = worker.answer(event.request);
    if (answer) event.respondWith(answer);
  });
}
