import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
  preview: { host: '127.0.0.1', port: 4179, strictPort: true },
  server: { host: '127.0.0.1', port: 4178 },
  test: { include: ['tests/unit/**/*.test.js'], environment: 'node' }
});
