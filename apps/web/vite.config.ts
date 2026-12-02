import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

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
