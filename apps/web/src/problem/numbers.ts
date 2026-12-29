import { NOT_SUPPORTED } from '@pcaa/shared';

export type NotSupported = typeof NOT_SUPPORTED;

export function rounded(value: number, places = 1): number {
  if (!Number.isFinite(value)) return 0;
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
}

export function numberIn(holder: unknown, name: string): number | NotSupported {
  if (typeof holder !== 'object' || holder === null) return NOT_SUPPORTED;
  const value: unknown = Reflect.get(holder, name);
  return typeof value === 'number' && Number.isFinite(value) ? value : NOT_SUPPORTED;
}

export function inMs(seconds: number | NotSupported): number | NotSupported {
  return seconds === NOT_SUPPORTED ? NOT_SUPPORTED : rounded(seconds * 1000);
}
