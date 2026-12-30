/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readApk } from './scripts/apk.mjs'
import { licences } from './scripts/licences.mjs'

/** Where the site will live. Vercel fills this in by itself. */
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
const site = (process.env.CUEUP_WEB_URL || (vercel ? `https://${vercel}` : '')).replace(/\/$/, '')

export default defineConfig({
  plugins: [
    react(),
    {
      // Messengers only show the preview picture if it has a full address.
      // No og:url: every party link is served this same page, and would then point to the start page.
      name: 'cueup-preview',
      transformIndexHtml: (html) => html.replace('content="/icons/og.png"', `content="${site}/icons/og.png"`),
    },
    licences(),
  ],
  define: {
    __APK_VERSION__: JSON.stringify(readApk('public/cueup.apk').version),
  },
  server: {
    watch: { ignored: ['**/extension/dist/**', '**/public/cueup-extension.zip'] },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
