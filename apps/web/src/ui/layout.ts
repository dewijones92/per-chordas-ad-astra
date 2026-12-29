import { useSyncExternalStore } from 'react';

export type Layout = 'phone' | 'tablet' | 'desktop';

export interface Device {
  layout: Layout;
  touch: boolean;
  handheld: boolean;
}

const WIDE = '(min-width: 1200px)';
const NARROW = '(max-width: 700px)';
const PHONE_ON_ITS_SIDE = '(pointer: coarse) and (max-height: 500px)';
const TOUCH = '(any-pointer: coarse)';
const HANDHELD = '(pointer: coarse)';

export function layoutFor(matches: (query: string) => boolean): Layout {
  if (matches(WIDE)) return 'desktop';
  return matches(NARROW) || matches(PHONE_ON_ITS_SIDE) ? 'phone' : 'tablet';
}

const UNKNOWN: Device = { layout: 'desktop', touch: false, handheld: false };

let device = UNKNOWN;
const watchers = new Set<() => void>();

const canMatch = (): boolean => typeof window.matchMedia === 'function';

function show(next: Device): void {
  document.documentElement.dataset['layout'] = next.layout;
  const same =
    next.layout === device.layout &&
    next.touch === device.touch &&
    next.handheld === device.handheld;
  if (same) return;
  console.info('dewidebug layout', { from: device, to: next });
  device = next;
  for (const watcher of watchers) watcher();
}

export function followDevice(): () => void {
  if (!canMatch()) {
    show(UNKNOWN);
    return () => undefined;
  }
  const queries = [WIDE, NARROW, PHONE_ON_ITS_SIDE, TOUCH, HANDHELD];
  const lists = queries.map((query) => window.matchMedia(query));
  const matches = (query: string) => window.matchMedia(query).matches;
  const read = () => {
    show({ layout: layoutFor(matches), touch: matches(TOUCH), handheld: matches(HANDHELD) });
  };
  for (const list of lists) list.addEventListener('change', read);
  read();
  return () => {
    for (const list of lists) list.removeEventListener('change', read);
    show(UNKNOWN);
  };
}

function subscribe(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

export const layoutNow = (): Layout => device.layout;
const touchNow = (): boolean => device.touch;
const handheldNow = (): boolean => device.handheld;

export function useLayout(): Layout {
  return useSyncExternalStore(subscribe, layoutNow);
}

export function useSmallScreen(): boolean {
  return useLayout() !== 'desktop';
}

export function useTouch(): boolean {
  return useSyncExternalStore(subscribe, touchNow);
}

export function useHandheld(): boolean {
  return useSyncExternalStore(subscribe, handheldNow);
}
