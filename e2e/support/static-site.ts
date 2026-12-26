import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
export const BASE_PATH = '/per-chordas-ad-astra/';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.bcmap': 'application/octet-stream',
};

export function ensureStaticBuild(
  outDir = 'dist-static',
  extraEnv: Record<string, string> = {},
): string {
  const dist = join(ROOT, 'apps', 'web', outDir);
  if (existsSync(join(dist, 'index.html'))) return dist;
  execFileSync('pnpm', ['--filter', '@pcaa/web', 'build'], {
    cwd: ROOT,
    env: {
      ...process.env,
      VITE_STORAGE_MODE: 'static',
      VITE_BASE_PATH: BASE_PATH,
      VITE_OUT_DIR: outDir,
      ...extraEnv,
    },
    stdio: 'inherit',
  });
  return dist;
}

export interface Gate {
  page: string | null;
}

export function startStaticServer(
  dist: string,
  gate: Gate = { page: null },
): Promise<{ server: Server; url: string }> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (!reqUrl.pathname.startsWith(BASE_PATH)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      if (gate.page !== null) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(gate.page);
        return;
      }
      const rel = reqUrl.pathname.slice(BASE_PATH.length) || 'index.html';
      const target = resolve(dist, rel);
      if (!target.startsWith(dist) || !existsSync(target)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'content-type': MIME[extname(target)] ?? 'application/octet-stream' });
      res.end(readFileSync(target));
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Unexpected server address'));
        return;
      }
      resolvePromise({
        server,
        url: `http://127.0.0.1:${String(address.port)}${BASE_PATH}`,
      });
    });
  });
}

export async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((done) => {
    server.close(() => {
      done();
    });
  });
}
