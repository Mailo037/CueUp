import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { licences } from '../scripts/licences.mjs'

// Builds the extension pages: side panel, mini window and the hidden party host.
// The content script and the background worker are built
// separately with esbuild, because they can't load ES module chunks.
export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [react(), licences()],
  envDir: resolve(import.meta.dirname, '..'),
  define: {
    'import.meta.env.VITE_CUEUP_WEB': JSON.stringify(process.env.CUEUP_WEB_URL ?? ''),
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: {
        sidepanel: resolve(import.meta.dirname, 'sidepanel.html'),
        offscreen: resolve(import.meta.dirname, 'offscreen.html'),
        mini: resolve(import.meta.dirname, 'mini.html'),
      },
    },
  },
})
