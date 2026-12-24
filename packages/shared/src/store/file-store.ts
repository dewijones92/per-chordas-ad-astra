import type { z } from 'zod';

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = 'NotFoundError';
  }
}

export class InvalidDataError extends Error {
  constructor(path: string, detail: string) {
    super(`${path} is not valid: ${detail}`);
    this.name = 'InvalidDataError';
  }
}

export class RejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RejectedError';
  }
}

export class ChangedElsewhereError extends Error {
  constructor(
    what: string,
    readonly current: Record<string, unknown>,
  ) {
    super(`${what} changed since this copy was opened`);
    this.name = 'ChangedElsewhereError';
  }
}

export type UploadSource = Blob | ReadableStream<Uint8Array> | Uint8Array;

export interface UploadRules {
  maxBytes: number;
  tooLarge: () => Error;
  checkHead?: (head: Uint8Array) => Error | null;
}

export interface ReadOptions {
  fresh?: boolean;
}

export const FRESH: ReadOptions = { fresh: true };

export interface FileStore {
  readText(parts: readonly string[], options?: ReadOptions): Promise<string | null>;
  writeText(parts: readonly string[], text: string): Promise<void>;
  appendLine(parts: readonly string[], line: string): Promise<void>;
  readBytes(parts: readonly string[]): Promise<Uint8Array | null>;
  writeUpload(parts: readonly string[], source: UploadSource, rules: UploadRules): Promise<number>;
  remove(parts: readonly string[]): Promise<void>;
  removeTree(parts: readonly string[]): Promise<void>;
  list(parts: readonly string[]): Promise<string[]>;
}

export interface RepoGateLike {
  write<T>(fn: () => Promise<T>): Promise<T>;
}

export interface ChangeRecorder {
  markDirty(description: string): void;
}

export interface RepoLogger {
  debug(obj: Record<string, unknown>, msg: string): void;
  info(obj: Record<string, unknown>, msg: string): void;
  warn(obj: Record<string, unknown>, msg: string): void;
  error(obj: Record<string, unknown>, msg: string): void;
}

export const NOOP_CHANGES: ChangeRecorder = {
  markDirty() {
    return undefined;
  },
};

export const PASSTHROUGH_GATE: RepoGateLike = {
  write: (fn) => fn(),
};

export function stringifyForGit(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(
    /\[\s*(-?[\d.e+-]+(?:,\s*-?[\d.e+-]+)*)\s*\]/g,
    (_match, inner: string) => `[${inner.split(/,\s*/).join(', ')}]`,
  );
}

export async function readJsonFromStore<S extends z.ZodType>(
  store: FileStore,
  parts: readonly string[],
  schema: S,
  fallback?: () => z.output<S>,
  options?: ReadOptions,
): Promise<z.output<S>> {
  const path = parts.join('/');
  const text = await store.readText(parts, options);
  if (text === null) {
    if (fallback) return fallback();
    throw new NotFoundError(path);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new InvalidDataError(path, error instanceof Error ? error.message : String(error));
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new InvalidDataError(path, parsed.error.message);
  return parsed.data;
}

export async function writeJsonToStore(
  store: FileStore,
  parts: readonly string[],
  value: unknown,
): Promise<void> {
  await store.writeText(parts, `${stringifyForGit(value)}\n`);
}

export async function readUploadBytes(
  source: UploadSource,
  rules: UploadRules,
): Promise<Uint8Array> {
  if (ArrayBuffer.isView(source)) {
    const bytes = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    if (bytes.byteLength > rules.maxBytes) throw rules.tooLarge();
    const problem = rules.checkHead?.(bytes.subarray(0, 64)) ?? null;
    if (problem) throw problem;
    return bytes;
  }
  if (source instanceof Blob) {
    if (source.size > rules.maxBytes) throw rules.tooLarge();
    const bytes = new Uint8Array(await source.arrayBuffer());
    if (bytes.byteLength > rules.maxBytes) throw rules.tooLarge();
    const problem = rules.checkHead?.(bytes.subarray(0, 64)) ?? null;
    if (problem) throw problem;
    return bytes;
  }
  const reader = source.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > rules.maxBytes) throw rules.tooLarge();
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const problem = rules.checkHead?.(out.subarray(0, 64)) ?? null;
  if (problem) throw problem;
  return out;
}
