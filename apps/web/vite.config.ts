import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const PWA_ON = true;
const PRECACHE_MAX_BYTES = 1_500_000;

function workerBuild(): Plugin {
  return {
    name: 'pcaa-worker-build',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const outputs = Object.values(bundle);
      const worker = bundle['sw.js'];
      const page = outputs.find(
        (output) => output.type === 'chunk' && output.isEntry && output.name === 'index',
      );
      if (worker?.type !== 'chunk' || !page)
        throw new Error('The build has no service worker or no page');
      if (worker.imports.length + worker.dynamicImports.length + worker.exports.length > 0)
        throw new Error('The service worker must be one file: it shares a module with the page');
      const files = outputs
        .filter(({ fileName }) => fileName.startsWith('assets/') && !fileName.endsWith('.map'))
        .filter((output) => {
          const content = output.type === 'chunk' ? output.code : output.source;
          return Buffer.byteLength(content) <= PRECACHE_MAX_BYTES;
        })
        .map((output) => output.fileName);
      const build = JSON.stringify({
        builtAt: Date.now(),
        entry: page.fileName,
        files: [...files, 'favicon.svg'],
      });
      const code = worker.code.replace(/(["'`])__PCAA_BUILD__\1/, () => JSON.stringify(build));
      if (code === worker.code)
        throw new Error('The service worker has no place for the build list');
      worker.code = code;
      console.info('dewidebug worker build', { entry: page.fileName, files: files.length });
    },
  };
}

function gitValue(format: string): string {
  try {
    return execSync(`git log -1 --format=${format} HEAD`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '');
  const commitSha = process.env['VITE_COMMIT_SHA'] ?? fileEnv['VITE_COMMIT_SHA'] ?? gitValue('%H');
  if (commitSha !== '') process.env['VITE_COMMIT_SHA'] = commitSha;
  const buildDate = process.env['VITE_BUILD_DATE'] ?? fileEnv['VITE_BUILD_DATE'] ?? gitValue('%cI');
  if (buildDate !== '') process.env['VITE_BUILD_DATE'] = buildDate;
  console.info('dewidebug vite build identity', {
    sha: process.env['VITE_COMMIT_SHA'] ?? 'none',
    date: process.env['VITE_BUILD_DATE'] ?? 'none',
  });

  return {
    base: process.env['VITE_BASE_PATH'] ?? '/',
    plugins: [react(), workerBuild()],
    define: { __PWA_ON__: JSON.stringify(PWA_ON) },
    server: {
      port: 5173,
      proxy: { '/api': 'http://127.0.0.1:8787', '/healthz': 'http://127.0.0.1:8787' },
    },
    build: {
      outDir: process.env['VITE_OUT_DIR'] ?? 'dist',
      sourcemap: true,
      chunkSizeWarningLimit: 1500,
      rolldownOptions: {
        input: {
          index: resolve(import.meta.dirname, 'index.html'),
          sw: resolve(import.meta.dirname, 'src/pwa/sw.ts'),
        },
        output: {
          entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
        },
      },
    },
  };
});
