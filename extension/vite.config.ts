import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

// Builds the extension pages (popup + in-page panel). The content script is built
// separately with esbuild, because content scripts can't be ES modules.
export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [react()],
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
        popup: resolve(import.meta.dirname, 'popup.html'),
        overlay: resolve(import.meta.dirname, 'overlay.html'),
      },
    },
  },
})
