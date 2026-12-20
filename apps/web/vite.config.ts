import { execSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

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

const commitSha = process.env['VITE_COMMIT_SHA'] ?? gitValue('%H');
if (commitSha !== '') process.env['VITE_COMMIT_SHA'] = commitSha;
const buildDate = process.env['VITE_BUILD_DATE'] ?? gitValue('%cI');
if (buildDate !== '') process.env['VITE_BUILD_DATE'] = buildDate;
console.info('dewidebug vite build identity', {
  sha: process.env['VITE_COMMIT_SHA'] ?? 'none',
  date: process.env['VITE_BUILD_DATE'] ?? 'none',
});

export default defineConfig({
  base: process.env['VITE_BASE_PATH'] ?? '/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:8787', '/healthz': 'http://127.0.0.1:8787' },
  },
  build: {
    outDir: process.env['VITE_OUT_DIR'] ?? 'dist',
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
  },
});
