import { useSyncExternalStore } from 'react';

interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>;
}

export type InstallWay = 'installed' | 'prompt' | 'ios' | 'none';

interface Surroundings {
  standalone: boolean;
  prompt: boolean;
  userAgent: string;
  touchPoints: number;
}

export function installWay(here: Surroundings): InstallWay {
  if (here.standalone) return 'installed';
  if (here.prompt) return 'prompt';
  const iPad = here.userAgent.includes('Macintosh') && here.touchPoints > 1;
  return /iPhone|iPad|iPod/.test(here.userAgent) || iPad ? 'ios' : 'none';
}

let offered: InstallPrompt | null = null;
let installed = false;
const watchers = new Set<() => void>();

const tell = () => {
  for (const watcher of watchers) watcher();
};

function standalone(): boolean {
  if (installed || (navigator as Navigator & { standalone?: boolean }).standalone === true)
    return true;
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches
  );
}

export function listenForInstall(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    offered = event as InstallPrompt;
    console.info('dewidebug the browser offers to install the app');
    tell();
  });
  window.addEventListener('appinstalled', () => {
    offered = null;
    installed = true;
    console.info('dewidebug the app was installed');
    tell();
  });
}

export function askToInstall(): void {
  const prompt = offered;
  if (!prompt) return;
  offered = null;
  tell();
  prompt.prompt().then(
    (choice) => {
      console.info('dewidebug install asked', { choice });
    },
    (error: unknown) => {
      console.info('dewidebug install could not be asked', { error: String(error) });
    },
  );
}

const wayNow = (): InstallWay =>
  installWay({
    standalone: standalone(),
    prompt: offered !== null,
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
  });

function watch(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

export function useInstallWay(): InstallWay {
  return useSyncExternalStore(watch, wayNow);
}
