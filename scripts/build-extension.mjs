// Builds the browser extension into extension/dist and zips it into the website,
// so people can download it from the start page (/cueup-extension.zip).
import { build as vite } from 'vite'
import { build as esbuild } from 'esbuild'
import { zipSync } from 'fflate'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const ext = join(root, 'extension')
// The browser tests build into a folder of their own (e2e/build.mjs).
const test = process.env.CUEUP_EXT_OUT
const out = test ? resolve(root, test) : join(ext, 'dist')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

// Where the web app lives. On Vercel this is filled in automatically.
const web =
  process.env.CUEUP_WEB_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:5173')
process.env.CUEUP_WEB_URL = web.replace(/\/$/, '')

await vite({ configFile: join(ext, 'vite.config.ts'), logLevel: 'warn', build: { outDir: out } })

for (const name of ['content', 'background']) {
  await esbuild({
    entryPoints: [join(ext, `src/${name}.ts`)],
    outfile: join(out, `${name}.js`),
    bundle: true,
    format: 'iife',
    target: 'es2022',
    minify: true,
    logLevel: 'warning',
  })
}

const icons = { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' }
const manifest = {
  manifest_version: 3,
  name: 'CueUp',
  version: pkg.version,
  description: 'Videos zusammen schauen. Öffnet sich als Seitenleiste neben jedem Video.',
  homepage_url: process.env.CUEUP_WEB_URL,
  minimum_chrome_version: '116',
  action: { default_title: 'CueUp öffnen', default_icon: icons },
  icons,
  side_panel: { default_path: 'sidepanel.html' },
  background: { service_worker: 'background.js' },
  // tabs: see which site you're on. scripting + activeTab: reach the video after you click.
  // offscreen: keeps the party connected while the side panel is closed. storage: remembers where the mini window sits.
  // Site access is asked for per site, only when you start or join a party there.
  permissions: ['sidePanel', 'tabs', 'activeTab', 'scripting', 'offscreen', 'storage'],
  optional_host_permissions: ['https://*/*', 'http://*/*'],
  web_accessible_resources: [{ resources: ['mini.html', 'assets/*'], matches: ['<all_urls>'] }],
}
// Nobody can click "Allow" in a test. 127.0.0.1 stays a website we may not touch.
if (test) manifest.host_permissions = ['http://localhost/*']
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2))

if (test) process.exit(0)

// Zip it.
const files = {}
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else files['cueup-extension/' + relative(out, p).split('\\').join('/')] = readFileSync(p)
  }
}
walk(out)
const zip = zipSync(files, { level: 9 })
writeFileSync(join(root, 'public/cueup-extension.zip'), zip)
if (existsSync(join(root, 'dist'))) writeFileSync(join(root, 'dist/cueup-extension.zip'), zip)
mkdirSync(out, { recursive: true })
console.log(`extension built for ${process.env.CUEUP_WEB_URL} (${(zip.length / 1024).toFixed(0)} KB zip)`)
