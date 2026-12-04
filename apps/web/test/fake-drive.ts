export interface FakeDriveNode {
  id: string;
  name: string;
  mimeType: string;
  parentId: string;
  bytes: Uint8Array;
  modifiedAt: number;
}

export interface FakeDriveOptions {
  expireAfter?: number;
  failUploadNumber?: number;
}

export const FAKE_DRIVE_FOLDER = 'application/vnd.google-apps.folder';

export function createFakeDriveFetch(opts: FakeDriveOptions = {}) {
  const nodes = new Map<string, FakeDriveNode>();
  let seq = 0;
  let calls = 0;
  let uploads = 0;
  let clock = 0;
  const FOLDER = FAKE_DRIVE_FOLDER;

  const nextId = () => `id-${String(++seq)}`;
  const touch = () => ++clock;

  const parseQuery = (q: string) => {
    const parent = /'([^']+)' in parents/.exec(q)?.[1] ?? '';
    const nameMatch = /name = '((?:\\.|[^'])*)'/.exec(q);
    const name = nameMatch?.[1]?.replace(/\\'/g, "'").replace(/\\\\/g, '\\') ?? null;
    const foldersOnly = q.includes(`mimeType = '${FOLDER}'`);
    return { parent, name, foldersOnly };
  };

  const deleteRecursive = (id: string) => {
    nodes.delete(id);
    for (const [childId, node] of [...nodes.entries()]) {
      if (node.parentId === id) deleteRecursive(childId);
    }
  };

  const compare = (order: string) => (a: FakeDriveNode, b: FakeDriveNode) => {
    const newest = b.modifiedAt - a.modifiedAt;
    if (order.startsWith('modifiedTime')) return newest;
    const byName = a.name.localeCompare(b.name);
    return byName !== 0 || !order.includes('modifiedTime desc') ? byName : newest;
  };

  const addFile = (parentId: string, name: string, text: string): string => {
    const id = nextId();
    nodes.set(id, {
      id,
      name,
      mimeType: 'application/octet-stream',
      parentId,
      bytes: new TextEncoder().encode(text),
      modifiedAt: touch(),
    });
    return id;
  };

  const fetchImpl: typeof fetch = async (input, init = {}) => {
    calls += 1;
    if (opts.expireAfter !== undefined && calls > opts.expireAfter) {
      return new Response('Unauthorized', { status: 401 });
    }
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl);
    const method = (init.method ?? 'GET').toUpperCase();

    if (url.pathname === '/drive/v3/files' && method === 'GET') {
      const { parent, name, foldersOnly } = parseQuery(url.searchParams.get('q') ?? '');
      const matching = [...nodes.values()]
        .filter((n) => n.parentId === parent)
        .filter((n) => name === null || n.name === name)
        .filter((n) => !foldersOnly || n.mimeType === FOLDER)
        .sort(compare(url.searchParams.get('orderBy') ?? 'name'));
      return new Response(
        JSON.stringify({
          files: matching.map((n) => ({ id: n.id, name: n.name, mimeType: n.mimeType })),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }

    if (url.pathname === '/drive/v3/files' && method === 'POST') {
      const meta = JSON.parse(typeof init.body === 'string' ? init.body : '') as {
        name: string;
        mimeType: string;
        parents?: string[];
      };
      const id = nextId();
      nodes.set(id, {
        id,
        name: meta.name,
        mimeType: meta.mimeType,
        parentId: meta.parents?.[0] ?? 'root',
        bytes: new Uint8Array(0),
        modifiedAt: touch(),
      });
      return new Response(JSON.stringify({ id }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    const isUpload = url.pathname.startsWith('/upload/drive/v3/files');
    if (isUpload && (method === 'POST' || method === 'PATCH')) {
      uploads += 1;
      if (uploads === opts.failUploadNumber) {
        return new Response('Backend error', { status: 500 });
      }
    }

    if (url.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const ct = new Headers(init.headers).get('content-type') ?? '';
      const boundary = /boundary=([^\s;]+)/.exec(ct)?.[1] ?? '';
      const raw = new Uint8Array(await (init.body as Blob).arrayBuffer());
      const latin1 = new TextDecoder('latin1').decode(raw);
      const sep = `--${boundary}`;
      const parts = latin1.split(sep).slice(1, -1);
      const metaPart = parts[0] ?? '';
      const dataPart = parts[1] ?? '';
      const metaJson = metaPart.slice(metaPart.indexOf('\r\n\r\n') + 4, -2);
      const meta = JSON.parse(metaJson) as { name: string; parents?: string[] };
      const dataHeaderEnd = dataPart.indexOf('\r\n\r\n') + 4;
      const startIndex = latin1.indexOf(dataPart) + dataHeaderEnd;
      const endIndex = startIndex + dataPart.length - dataHeaderEnd - 2;
      const bytes = raw.slice(startIndex, endIndex);
      const id = nextId();
      nodes.set(id, {
        id,
        name: meta.name,
        mimeType: 'application/octet-stream',
        parentId: meta.parents?.[0] ?? 'root',
        bytes,
        modifiedAt: touch(),
      });
      return new Response(JSON.stringify({ id }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    const uploadPatch = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (uploadPatch && method === 'PATCH') {
      const node = nodes.get(decodeURIComponent(uploadPatch[1] ?? ''));
      if (!node) return new Response('Not found', { status: 404 });
      node.bytes = new Uint8Array(await (init.body as Blob).arrayBuffer());
      node.modifiedAt = touch();
      return new Response(JSON.stringify({ id: node.id }), { status: 200 });
    }

    const fileMatch = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (fileMatch) {
      const id = decodeURIComponent(fileMatch[1] ?? '');
      const node = nodes.get(id);
      if (method === 'GET' && url.searchParams.get('alt') === 'media') {
        if (!node) return new Response('Not found', { status: 404 });
        return new Response(node.bytes as BodyInit, { status: 200 });
      }
      if (method === 'DELETE') {
        if (node) deleteRecursive(id);
        return new Response(null, { status: 204 });
      }
    }

    return new Response(`Unhandled ${method} ${url.href}`, { status: 500 });
  };

  return { fetchImpl, nodes, addFile };
}
