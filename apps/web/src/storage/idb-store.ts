import { readUploadBytes, type FileStore, type UploadRules, type UploadSource } from '@pcaa/shared';

export type StoredEntry =
  { path: string; kind: 'text'; text: string } | { path: string; kind: 'bytes'; bytes: Uint8Array };

const DB_NAME = 'pcaa-library-v1';
const STORE_NAME = 'files';

function normalizeParts(parts: readonly string[]): string {
  for (const part of parts) {
    if (part === '' || part === '.' || part === '..' || part.includes('/')) {
      throw new Error(`Invalid storage path segment: ${part}`);
    }
  }
  return parts.join('/');
}

function directChildren(keys: readonly string[], prefix: string): string[] {
  const lead = prefix === '' ? '' : `${prefix}/`;
  const names = new Set<string>();
  for (const key of keys) {
    if (!key.startsWith(lead)) continue;
    const rest = key.slice(lead.length);
    if (rest === '') continue;
    const slash = rest.indexOf('/');
    names.add(slash === -1 ? rest : rest.slice(0, slash));
  }
  return [...names].sort();
}

function appendText(existing: string | null, line: string): string {
  const lead = existing && existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
  return `${existing ?? ''}${lead}${line}\n`;
}

export class MemoryFileStore implements FileStore {
  private readonly entries = new Map<string, StoredEntry>();

  readText(parts: readonly string[]): Promise<string | null> {
    const entry = this.entries.get(normalizeParts(parts));
    if (!entry) return Promise.resolve(null);
    return Promise.resolve(
      entry.kind === 'text' ? entry.text : new TextDecoder().decode(entry.bytes),
    );
  }

  writeText(parts: readonly string[], text: string): Promise<void> {
    const path = normalizeParts(parts);
    this.entries.set(path, { path, kind: 'text', text });
    return Promise.resolve();
  }

  appendLine(parts: readonly string[], line: string): Promise<void> {
    const path = normalizeParts(parts);
    const existing = this.entries.get(path);
    const current =
      existing === undefined
        ? null
        : existing.kind === 'text'
          ? existing.text
          : new TextDecoder().decode(existing.bytes);
    this.entries.set(path, { path, kind: 'text', text: appendText(current, line) });
    return Promise.resolve();
  }

  readBytes(parts: readonly string[]): Promise<Uint8Array | null> {
    const entry = this.entries.get(normalizeParts(parts));
    if (!entry) return Promise.resolve(null);
    return Promise.resolve(
      entry.kind === 'bytes' ? entry.bytes : new TextEncoder().encode(entry.text),
    );
  }

  async writeUpload(
    parts: readonly string[],
    source: UploadSource,
    rules: UploadRules,
  ): Promise<number> {
    const path = normalizeParts(parts);
    const bytes = await readUploadBytes(source, rules);
    this.entries.set(path, { path, kind: 'bytes', bytes });
    return bytes.byteLength;
  }

  remove(parts: readonly string[]): Promise<void> {
    this.entries.delete(normalizeParts(parts));
    return Promise.resolve();
  }

  removeTree(parts: readonly string[]): Promise<void> {
    const prefix = normalizeParts(parts);
    const lead = `${prefix}/`;
    for (const key of [...this.entries.keys()]) {
      if (key === prefix || key.startsWith(lead)) this.entries.delete(key);
    }
    return Promise.resolve();
  }

  list(parts: readonly string[]): Promise<string[]> {
    return Promise.resolve(directChildren([...this.entries.keys()], normalizeParts(parts)));
  }

  exportEntries(): Promise<StoredEntry[]> {
    return Promise.resolve([...this.entries.values()]);
  }
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error('IndexedDB request failed'));
    };
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => {
      resolve();
    };
    tx.onerror = () => {
      reject(tx.error ?? new Error('IndexedDB transaction failed'));
    };
    tx.onabort = () => {
      reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    };
  });
}

export class IndexedDbFileStore implements FileStore {
  private readonly dbName: string;
  private readonly factory: IDBFactory;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(dbName = DB_NAME, factory: IDBFactory = indexedDB) {
    this.dbName = dbName;
    this.factory = factory;
  }

  private open(): Promise<IDBDatabase> {
    this.dbPromise ??= new Promise((resolve, reject) => {
      const req = this.factory.open(this.dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'path' });
        }
      };
      req.onsuccess = () => {
        resolve(req.result);
      };
      req.onerror = () => {
        this.dbPromise = null;
        reject(req.error ?? new Error('Could not open IndexedDB'));
      };
    });
    return this.dbPromise;
  }

  async readText(parts: readonly string[]): Promise<string | null> {
    const path = normalizeParts(parts);
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const entry = (await idbRequest(tx.objectStore(STORE_NAME).get(path))) as
      StoredEntry | undefined;
    if (!entry) return null;
    return entry.kind === 'text' ? entry.text : new TextDecoder().decode(entry.bytes);
  }

  async writeText(parts: readonly string[], text: string): Promise<void> {
    const path = normalizeParts(parts);
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ path, kind: 'text', text } satisfies StoredEntry);
    await txDone(tx);
  }

  async appendLine(parts: readonly string[], line: string): Promise<void> {
    const path = normalizeParts(parts);
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const existing = (await idbRequest(store.get(path))) as StoredEntry | undefined;
    const current =
      existing === undefined
        ? null
        : existing.kind === 'text'
          ? existing.text
          : new TextDecoder().decode(existing.bytes);
    store.put({ path, kind: 'text', text: appendText(current, line) } satisfies StoredEntry);
    await txDone(tx);
  }

  async readBytes(parts: readonly string[]): Promise<Uint8Array | null> {
    const path = normalizeParts(parts);
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const entry = (await idbRequest(tx.objectStore(STORE_NAME).get(path))) as
      StoredEntry | undefined;
    if (!entry) return null;
    return entry.kind === 'bytes' ? entry.bytes : new TextEncoder().encode(entry.text);
  }

  async writeUpload(
    parts: readonly string[],
    source: UploadSource,
    rules: UploadRules,
  ): Promise<number> {
    const path = normalizeParts(parts);
    const bytes = await readUploadBytes(source, rules);
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ path, kind: 'bytes', bytes } satisfies StoredEntry);
    await txDone(tx);
    return bytes.byteLength;
  }

  async remove(parts: readonly string[]): Promise<void> {
    const path = normalizeParts(parts);
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(path);
    await txDone(tx);
  }

  async removeTree(parts: readonly string[]): Promise<void> {
    const prefix = normalizeParts(parts);
    const lead = `${prefix}/`;
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const keys = (await idbRequest(store.getAllKeys())) as string[];
    for (const key of keys) {
      if (key === prefix || key.startsWith(lead)) store.delete(key);
    }
    await txDone(tx);
  }

  async list(parts: readonly string[]): Promise<string[]> {
    const prefix = normalizeParts(parts);
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const keys = (await idbRequest(tx.objectStore(STORE_NAME).getAllKeys())) as string[];
    return directChildren(keys, prefix);
  }

  async exportEntries(): Promise<StoredEntry[]> {
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readonly');
    return (await idbRequest(tx.objectStore(STORE_NAME).getAll())) as StoredEntry[];
  }
}

export function createBrowserLocalStore(): FileStore & { exportEntries(): Promise<StoredEntry[]> } {
  if (typeof indexedDB !== 'undefined') return new IndexedDbFileStore();
  return new MemoryFileStore();
}
