// Renders the app and extension icons from one SVG. Run once: node scripts/make-icons.mjs
// Needs Playwright (dev only). Output is committed, so builds don't need it.
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const amber = '#F0A93A', ink = '#1C0F05', red = '#E0463C', night = '#110A0D'

// Play triangle with a cue dot, the same mark as in the app header.
const mark = (pad, bg, rx) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${rx}" fill="${bg}"/>
  <g transform="translate(${pad} ${pad}) scale(${(512 - pad * 2) / 512})">
    <path d="M190 140v232a18 18 0 0 0 27 15.4l186-116a18 18 0 0 0 0-30.8l-186-116A18 18 0 0 0 190 140z" fill="${ink}"/>
    <circle cx="398" cy="112" r="44" fill="${red}"/>
  </g>
</svg>`

const favicon = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect x="1" y="1" width="30" height="30" rx="9" fill="${amber}"/>
  <path d="M12 9.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L13.5 8.64A1 1 0 0 0 12 9.5z" fill="${ink}"/>
  <circle cx="24.5" cy="7.5" r="2.6" fill="${red}"/>
</svg>`

mkdirSync(`${root}/public/icons`, { recursive: true })
mkdirSync(`${root}/extension/public/icons`, { recursive: true })
writeFileSync(`${root}/public/icons/favicon.svg`, favicon.trim() + '\n')

const browser = await chromium.launch()
const page = await browser.newPage()
async function png(svg, size, out) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  await page.screenshot({ path: out, omitBackground: true })
}
await png(mark(0, amber, 112), 192, `${root}/public/icons/icon-192.png`)
await png(mark(0, amber, 112), 512, `${root}/public/icons/icon-512.png`)
await png(mark(64, amber, 0), 512, `${root}/public/icons/maskable-512.png`)
await png(mark(0, amber, 0), 180, `${root}/public/icons/apple-touch-icon.png`)
for (const s of [16, 32, 48, 128]) await png(mark(0, amber, s <= 32 ? 96 : 112), s, `${root}/extension/public/icons/icon-${s}.png`)

// Share image for link previews (WhatsApp, Discord, ...)
const font = (p) => `data:font/woff2;base64,${readFileSync(`${root}/node_modules/${p}`).toString('base64')}`
await page.setViewportSize({ width: 1200, height: 630 })
await page.setContent(`
<style>
@font-face{font-family:BS;src:url(${font('@fontsource-variable/big-shoulders-display/files/big-shoulders-display-latin-wght-normal.woff2')})}
@font-face{font-family:MR;src:url(${font('@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2')})}
html,body{margin:0}
body{width:1200px;height:630px;background:radial-gradient(110% 70% at 50% -20%,rgba(240,169,58,.28),transparent 60%),${night};color:#F6EADF;display:flex;flex-direction:column;justify-content:center;padding:0 96px;box-sizing:border-box;font-family:MR}
.row{display:flex;align-items:center;gap:24px;margin-bottom:36px}
.row svg{width:88px;height:88px}
.word{font:800 64px/1 BS;text-transform:uppercase}
h1{font:800 132px/.88 BS;text-transform:uppercase;margin:0;max-width:900px}
p{font-size:30px;color:#BBA196;margin:32px 0 0}
</style>
<div class="row">${favicon}<span class="word">CueUp</span></div>
<h1>Videos zusammen schauen.</h1>
<p>Link einfügen, Party-Link teilen, alle sehen dasselbe.</p>`)
await page.waitForTimeout(300)
await page.screenshot({ path: `${root}/public/icons/og.png` })
await browser.close()
console.log('icons written')
