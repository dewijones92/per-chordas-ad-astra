import { z } from 'zod';

export const MAX_BASED_ON = 50;

export const Version = z.string().regex(/^[0-9a-z]{1,8}-[0-9a-f]{16}$/);
export type Version = z.infer<typeof Version>;

export const BasedOn = z.array(Version).min(1).max(MAX_BASED_ON);
export type BasedOn = z.infer<typeof BasedOn>;

function withSortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item: unknown) => withSortedKeys(item));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, withSortedKeys(item)]),
  );
}

const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');

function fingerprint(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${hex(b)}${hex(a)}`;
}

export function versionOf(value: unknown): Version {
  const text = JSON.stringify(withSortedKeys(value ?? null));
  return `${text.length.toString(36)}-${fingerprint(text)}`;
}

export function changedElsewhere(
  stored: unknown,
  incoming: unknown,
  basedOn: BasedOn | undefined,
): boolean {
  if (basedOn === undefined) return false;
  const held = versionOf(stored);
  return held !== versionOf(incoming) && !basedOn.includes(held);
}
