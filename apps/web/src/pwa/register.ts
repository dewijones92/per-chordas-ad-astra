import { announceNewVersion, newerBuild } from './new-version.ts';

const LOOK_AGAIN_MS = 10 * 60_000;

const runningEntry = (): string =>
  document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src ?? '';

function lookAgainInForeground(registration: ServiceWorkerRegistration): void {
  let looked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - looked < LOOK_AGAIN_MS) return;
    looked = Date.now();
    registration.update().catch((error: unknown) => {
      console.info('dewidebug worker could not look for a new build', { error: String(error) });
    });
  });
}

async function register(): Promise<void> {
  const base = import.meta.env.BASE_URL;
  if (!__PWA_ON__) {
    const registration = await navigator.serviceWorker.getRegistration(base);
    await registration?.unregister();
    return;
  }
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (newerBuild(event.data, runningEntry())) announceNewVersion();
  });
  const registration = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
  console.info('dewidebug worker registered', { scope: registration.scope });
  lookAgainInForeground(registration);
}

export function registerWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const start = () => {
    register().catch((error: unknown) => {
      console.info('dewidebug worker not registered', { error: String(error) });
    });
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
