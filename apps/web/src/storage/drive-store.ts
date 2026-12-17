import {
  readUploadBytes,
  type FileStore,
  type ReadOptions,
  type UploadRules,
  type UploadSource,
} from '@pcaa/shared';
import { z } from 'zod';
import { AuthExpiredError } from '../api/errors.ts';

const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const DEFAULT_DRIVE_ROOT_NAME = 'Per Chordas Ad Astra';

const DriveItem = z.object({
  id: z.string(),
  name: z.string(),
  mimeType: z.string(),
});

const DriveList = z.object({
  files: z.array(DriveItem).default([]),
  nextPageToken: z.string().optional(),
});

const DriveCreated = z.object({
  id: z.string(),
});

interface DriveNode {
  id: string;
  isFolder: boolean;
}

export interface GoogleDriveFileStoreOptions {
  getToken: () => Promise<string>;
  onUnauthorized?: () => boolean | undefined;
  fetchImpl?: typeof fetch;
  rootName?: string;
}

function escapeQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function keyOf(parts: readonly string[]): string {
  for (const part of parts) {
    if (part === '' || part === '.' || part === '..' || part.includes('/')) {
      throw new Error(`Invalid storage path segment: ${part}`);
    }
  }
  return parts.join('/');
}

function mimeForFile(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.json') || lower.endsWith('.jsonl')) return 'application/json';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.mid') || lower.endsWith('.midi')) return 'audio/midi';
  if (lower.endsWith('.xml') || lower.endsWith('.musicxml')) return 'application/xml';
  return 'application/octet-stream';
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  content: Uint8Array,
  mimeType: string,
): { body: Blob; contentType: string } {
  const boundary = `pcaa-${crypto.randomUUID()}`;
  const head = [
    `--${boundary}\r\n`,
    'Content-Type: application/json; charset=UTF-8\r\n\r\n',
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\n`,
    `Content-Type: ${mimeType}\r\n\r\n`,
  ].join('');
  const tail = `\r\n--${boundary}--`;
  return {
    body: new Blob([head, content as BlobPart, tail]),
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

export class GoogleDriveFileStore implements FileStore {
  private readonly getToken: () => Promise<string>;
  private readonly onUnauthorized: (() => boolean | undefined) | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly rootName: string;
  private rootIdPromise: Promise<string> | null = null;
  private readonly nodes = new Map<string, DriveNode | null>();
  private readonly dirLists = new Map<string, Map<string, DriveNode>>();
  private readonly folderLocks = new Map<string, Promise<string>>();
  private readonly pathQueues = new Map<string, Promise<void>>();
  private readonly textCache = new Map<string, string | null>();
  private readonly bytesCache = new Map<string, Uint8Array | null>();

  constructor(opts: GoogleDriveFileStoreOptions) {
    this.getToken = opts.getToken;
    this.onUnauthorized = opts.onUnauthorized;
    this.fetchImpl = opts.fetchImpl ?? fetch.bind(globalThis);
    this.rootName = opts.rootName ?? DEFAULT_DRIVE_ROOT_NAME;
  }

  clearCache(): void {
    this.rootIdPromise = null;
    this.nodes.clear();
    this.dirLists.clear();
    this.folderLocks.clear();
    this.textCache.clear();
    this.bytesCache.clear();
  }

  async readText(parts: readonly string[], options?: ReadOptions): Promise<string | null> {
    const key = keyOf(parts);
    if (options?.fresh === true) {
      return this.serialised(key, () => this.readCurrent(parts, 'fresh read before a write'));
    }
    if (this.textCache.has(key)) return this.textCache.get(key) ?? null;
    return this.downloadText(key, await this.findNode(parts));
  }

  async writeText(parts: readonly string[], text: string): Promise<void> {
    const bytes = new TextEncoder().encode(text);
    await this.serialised(keyOf(parts), () => this.writeBytesLocked(parts, bytes, text));
  }

  async appendLine(parts: readonly string[], line: string): Promise<void> {
    const key = keyOf(parts);
    await this.serialised(key, async () => {
      const current = await this.readCurrent(parts, 'append re-read before writing');
      const lead = current && current.length > 0 && !current.endsWith('\n') ? '\n' : '';
      const text = `${current ?? ''}${lead}${line}\n`;
      await this.writeBytesLocked(parts, new TextEncoder().encode(text), text);
    });
  }

  async readBytes(parts: readonly string[]): Promise<Uint8Array | null> {
    const key = keyOf(parts);
    if (this.bytesCache.has(key)) return this.bytesCache.get(key) ?? null;
    const node = await this.findNode(parts);
    if (!node || node.isFolder) {
      this.bytesCache.set(key, null);
      return null;
    }
    const res = await this.authorizedFetch(`${DRIVE_API}/${encodeURIComponent(node.id)}?alt=media`);
    if (res.status === 404) {
      this.bytesCache.set(key, null);
      return null;
    }
    if (!res.ok) throw new Error(`Google Drive download failed (${String(res.status)})`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    this.bytesCache.set(key, bytes);
    return bytes;
  }

  async writeUpload(
    parts: readonly string[],
    source: UploadSource,
    rules: UploadRules,
  ): Promise<number> {
    const bytes = await readUploadBytes(source, rules);
    await this.serialised(keyOf(parts), () => this.writeBytesLocked(parts, bytes));
    return bytes.byteLength;
  }

  async remove(parts: readonly string[]): Promise<void> {
    const key = keyOf(parts);
    await this.serialised(key, async () => {
      const node = await this.findNode(parts);
      this.evictPath(parts);
      if (!node) return;
      const res = await this.authorizedFetch(`${DRIVE_API}/${encodeURIComponent(node.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok && res.status !== 404) {
        throw new Error(`Google Drive delete failed (${String(res.status)}) for ${key}`);
      }
    });
  }

  async removeTree(parts: readonly string[]): Promise<void> {
    const node = await this.findNode(parts);
    this.evictSubtree(parts);
    if (!node) return;
    const res = await this.authorizedFetch(`${DRIVE_API}/${encodeURIComponent(node.id)}`, {
      method: 'DELETE',
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Google Drive delete folder failed (${String(res.status)})`);
    }
  }

  async list(parts: readonly string[]): Promise<string[]> {
    const folder = await this.findFolderId(parts);
    if (folder === null) return [];
    const children = await this.listFolderChildren(keyOf(parts), folder);
    return [...children.keys()].sort();
  }

  private serialised<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.pathQueues.get(key);
    if (previous) console.info('dewidebug drive write waits for the one in flight', { key });
    const run = (previous ?? Promise.resolve()).then(task);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    this.pathQueues.set(key, settled);
    void settled.then(() => {
      if (this.pathQueues.get(key) === settled) this.pathQueues.delete(key);
    });
    return run;
  }

  private async readCurrent(parts: readonly string[], why: string): Promise<string | null> {
    const key = keyOf(parts);
    const cached = this.textCache.get(key);
    const current = await this.downloadText(key, await this.refreshNode(parts));
    console.info(`dewidebug drive ${why}`, {
      key,
      cachedLength: cached?.length ?? null,
      currentLength: current?.length ?? null,
      changedElsewhere: cached !== undefined && cached !== current,
    });
    return current;
  }

  private async downloadText(key: string, node: DriveNode | null): Promise<string | null> {
    if (!node || node.isFolder) {
      this.textCache.set(key, null);
      return null;
    }
    const res = await this.authorizedFetch(`${DRIVE_API}/${encodeURIComponent(node.id)}?alt=media`);
    if (res.status === 404) {
      this.textCache.set(key, null);
      return null;
    }
    if (!res.ok) throw new Error(`Google Drive read failed (${String(res.status)})`);
    const text = await res.text();
    this.textCache.set(key, text);
    return text;
  }

  private async refreshNode(parts: readonly string[]): Promise<DriveNode | null> {
    const key = keyOf(parts);
    const parentParts = parts.slice(0, -1);
    const name = parts[parts.length - 1];
    if (!name) return null;
    const parentId = await this.freshFolderId(parentParts);
    if (parentId === null) {
      this.nodes.set(key, null);
      return null;
    }
    const found = await this.querySingleChild(parentId, name, false);
    this.nodes.set(key, found);
    const listed = this.dirLists.get(keyOf(parentParts));
    if (found) listed?.set(name, found);
    else listed?.delete(name);
    return found;
  }

  private async writeBytesLocked(
    parts: readonly string[],
    bytes: Uint8Array,
    text?: string,
  ): Promise<void> {
    if (parts.length === 0) throw new Error('Cannot write to root folder');
    const key = keyOf(parts);
    const parentParts = parts.slice(0, -1);
    const fileName = parts[parts.length - 1];
    if (!fileName) throw new Error('Missing file name');
    const parentId = await this.ensureFolder(parentParts);
    let existing = await this.findNode(parts);
    if (existing === null) {
      existing = await this.refreshNode(parts);
      if (existing !== null) {
        console.info('dewidebug drive first write found a file made elsewhere; updating it', {
          key,
        });
      }
    }
    const mimeType = mimeForFile(fileName);
    if (existing && !existing.isFolder) {
      const res = await this.authorizedFetch(
        `${DRIVE_UPLOAD}/${encodeURIComponent(existing.id)}?uploadType=media`,
        {
          method: 'PATCH',
          headers: { 'content-type': mimeType },
          body: new Blob([bytes as BlobPart], { type: mimeType }),
        },
      );
      if (!res.ok) throw new Error(`Google Drive update failed (${String(res.status)})`);
    } else {
      const { body, contentType } = buildMultipartBody(
        { name: fileName, parents: [parentId] },
        bytes,
        mimeType,
      );
      const res = await this.authorizedFetch(`${DRIVE_UPLOAD}?uploadType=multipart&fields=id`, {
        method: 'POST',
        headers: { 'content-type': contentType },
        body,
      });
      if (!res.ok) throw new Error(`Google Drive create failed (${String(res.status)})`);
      const created = DriveCreated.parse(await res.json());
      const node: DriveNode = { id: created.id, isFolder: false };
      this.nodes.set(key, node);
      const parentKey = keyOf(parentParts);
      this.dirLists.get(parentKey)?.set(fileName, node);
    }
    this.bytesCache.set(key, bytes);
    if (text === undefined) this.textCache.delete(key);
    else this.textCache.set(key, text);
  }

  private async authorizedFetch(
    url: string,
    init: RequestInit = {},
    retried = false,
  ): Promise<Response> {
    const token = await this.getToken();
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${token}`);
    const res = await this.fetchImpl(url, { ...init, headers });
    if (res.status === 401) {
      const renewable = this.onUnauthorized?.() === true;
      console.info('dewidebug drive request refused as signed out', { renewable, retried });
      if (renewable && !retried) return this.authorizedFetch(url, init, true);
      throw new AuthExpiredError('Google Drive sign-in expired');
    }
    return res;
  }

  private async getRootFolderId(): Promise<string> {
    this.rootIdPromise ??= this.findOrCreateFolder(null, this.rootName).catch((error: unknown) => {
      this.rootIdPromise = null;
      throw error;
    });
    return this.rootIdPromise;
  }

  private async ensureFolder(parts: readonly string[]): Promise<string> {
    if (parts.length === 0) return this.getRootFolderId();
    const key = keyOf(parts);
    const cached = this.nodes.get(key);
    if (cached?.isFolder) return cached.id;
    const inFlight = this.folderLocks.get(key);
    if (inFlight) return inFlight;
    const task = (async () => {
      const parentParts = parts.slice(0, -1);
      const name = parts[parts.length - 1];
      if (!name) throw new Error('Missing folder name');
      const parentId = await this.ensureFolder(parentParts);
      const id = await this.findOrCreateFolder(parentId, name);
      const node: DriveNode = { id, isFolder: true };
      this.nodes.set(key, node);
      this.dirLists.get(keyOf(parentParts))?.set(name, node);
      return id;
    })().finally(() => {
      this.folderLocks.delete(key);
    });
    this.folderLocks.set(key, task);
    return task;
  }

  private async findOrCreateFolder(parentId: string | null, name: string): Promise<string> {
    const existing = await this.querySingleChild(parentId, name, true);
    if (existing) return existing.id;
    const metadata =
      parentId === null
        ? { name, mimeType: FOLDER_MIME }
        : { name, mimeType: FOLDER_MIME, parents: [parentId] };
    const res = await this.authorizedFetch(`${DRIVE_API}?fields=id`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(metadata),
    });
    if (!res.ok) throw new Error(`Google Drive create folder failed (${String(res.status)})`);
    return DriveCreated.parse(await res.json()).id;
  }

  private async freshFolderId(parts: readonly string[]): Promise<string | null> {
    const cached = await this.findFolderId(parts);
    if (cached !== null) return cached;
    const name = parts[parts.length - 1];
    if (!name) return null;
    const parentParts = parts.slice(0, -1);
    const parentId = await this.freshFolderId(parentParts);
    if (parentId === null) return null;
    const found = await this.querySingleChild(parentId, name, true);
    this.nodes.set(keyOf(parts), found);
    if (found) this.dirLists.get(keyOf(parentParts))?.set(name, found);
    console.info('dewidebug drive folder looked up again on a fresh read', {
      folder: keyOf(parts),
      found: found !== null,
    });
    return found?.isFolder ? found.id : null;
  }

  private async findFolderId(parts: readonly string[]): Promise<string | null> {
    if (parts.length === 0) return this.getRootFolderId();
    const node = await this.findNode(parts);
    return node?.isFolder ? node.id : null;
  }

  private async findNode(parts: readonly string[]): Promise<DriveNode | null> {
    if (parts.length === 0) return { id: await this.getRootFolderId(), isFolder: true };
    const key = keyOf(parts);
    if (this.nodes.has(key)) return this.nodes.get(key) ?? null;
    const parentParts = parts.slice(0, -1);
    const name = parts[parts.length - 1];
    if (!name) return null;
    const parentId = await this.findFolderId(parentParts);
    if (parentId === null) {
      this.nodes.set(key, null);
      return null;
    }
    const parentKey = keyOf(parentParts);
    const listed = this.dirLists.get(parentKey);
    if (listed) {
      const hit = listed.get(name) ?? null;
      this.nodes.set(key, hit);
      return hit;
    }
    const found = await this.querySingleChild(parentId, name, false);
    this.nodes.set(key, found);
    return found;
  }

  private async listFolderChildren(
    folderKey: string,
    folderId: string,
  ): Promise<Map<string, DriveNode>> {
    const cached = this.dirLists.get(folderKey);
    if (cached) return cached;
    const children = new Map<string, DriveNode>();
    let duplicates = 0;
    let pageToken: string | undefined;
    do {
      const q = `'${escapeQueryValue(folderId)}' in parents and trashed = false`;
      const url = new URL(DRIVE_API);
      url.searchParams.set('q', q);
      url.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType)');
      url.searchParams.set('pageSize', '1000');
      url.searchParams.set('orderBy', 'name,modifiedTime desc');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const res = await this.authorizedFetch(url.href);
      if (!res.ok) throw new Error(`Google Drive list failed (${String(res.status)})`);
      const body = DriveList.parse(await res.json());
      for (const item of body.files) {
        if (children.has(item.name)) {
          duplicates += 1;
          continue;
        }
        const node: DriveNode = { id: item.id, isFolder: item.mimeType === FOLDER_MIME };
        children.set(item.name, node);
        const childKey = folderKey === '' ? item.name : `${folderKey}/${item.name}`;
        this.nodes.set(childKey, node);
      }
      pageToken = body.nextPageToken;
    } while (pageToken);
    if (duplicates > 0) {
      console.warn('dewidebug drive folder lists a name more than once; using the newest', {
        folder: folderKey,
        duplicates,
      });
    }
    this.dirLists.set(folderKey, children);
    return children;
  }

  private async querySingleChild(
    parentId: string | null,
    name: string,
    foldersOnly: boolean,
  ): Promise<DriveNode | null> {
    const clauses = [
      `name = '${escapeQueryValue(name)}'`,
      'trashed = false',
      ...(parentId === null
        ? ["'root' in parents"]
        : [`'${escapeQueryValue(parentId)}' in parents`]),
      ...(foldersOnly ? [`mimeType = '${FOLDER_MIME}'`] : []),
    ];
    const url = new URL(DRIVE_API);
    url.searchParams.set('q', clauses.join(' and '));
    url.searchParams.set('fields', 'files(id,name,mimeType)');
    url.searchParams.set('pageSize', '2');
    url.searchParams.set('orderBy', 'modifiedTime desc');
    const res = await this.authorizedFetch(url.href);
    if (!res.ok) throw new Error(`Google Drive query failed (${String(res.status)})`);
    const body = DriveList.parse(await res.json());
    const first = body.files[0];
    if (body.files.length > 1) {
      console.warn('dewidebug drive found the same name twice; using the newest', {
        name,
        parentId,
        foldersOnly,
        chosen: first?.id ?? null,
      });
    }
    return first ? { id: first.id, isFolder: first.mimeType === FOLDER_MIME } : null;
  }

  private evictPath(parts: readonly string[]): void {
    const key = keyOf(parts);
    this.nodes.set(key, null);
    this.textCache.delete(key);
    this.bytesCache.delete(key);
    if (parts.length > 0) {
      const parentKey = keyOf(parts.slice(0, -1));
      const name = parts[parts.length - 1];
      if (name) this.dirLists.get(parentKey)?.delete(name);
    }
  }

  private evictSubtree(parts: readonly string[]): void {
    const key = keyOf(parts);
    const lead = `${key}/`;
    this.evictPath(parts);
    for (const k of [...this.nodes.keys()]) {
      if (k.startsWith(lead)) this.nodes.delete(k);
    }
    for (const k of [...this.dirLists.keys()]) {
      if (k === key || k.startsWith(lead)) this.dirLists.delete(k);
    }
    for (const k of [...this.textCache.keys()]) {
      if (k.startsWith(lead)) this.textCache.delete(k);
    }
    for (const k of [...this.bytesCache.keys()]) {
      if (k.startsWith(lead)) this.bytesCache.delete(k);
    }
  }
}
