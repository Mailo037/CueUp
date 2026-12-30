import { test as base, expect, type BrowserContext, type Page } from '@playwright/test'

/** Stands in for YouTube's player. `window.fakeAd(true)` freezes its clock, like a real ad does. */
const FAKE_YOUTUBE = `
window.YT = { Player: class {
  constructor(el, o) {
    this.o = o; this.s = -1; this.at = o.playerVars.start || 0; this.since = 0; this.rate = 1; this.ad = false
    const box = document.createElement('div'); box.className = 'fake-yt'; box.textContent = o.videoId; el.replaceWith(box)
    box.style.cssText = 'position:absolute;inset:0;display:grid;place-items:center;color:#fff;background:#333'
    window.fakePlayer = this
    window.fakeAd = (on) => { const t = this.getCurrentTime(); this.ad = on; this.at = t; this.since = performance.now() }
    window.fakeError = (n) => o.events.onError({ data: n })
    setTimeout(() => o.events.onReady(), 50)
  }
  set(s) { this.at = this.getCurrentTime(); this.since = performance.now(); if (s !== this.s) { this.s = s; setTimeout(() => this.o.events.onStateChange({ data: s }), 10) } }
  getCurrentTime() { return this.s === 1 && !this.ad ? this.at + (performance.now() - this.since) / 1000 : this.at }
  getDuration() { return 212 }
  getPlayerState() { return this.s }
  getPlaybackRate() { return this.rate }
  setPlaybackRate(r) { this.rate = r }
  playVideo() { this.set(1) }
  pauseVideo() { this.set(2) }
  seekTo(t) { this.at = t; this.since = performance.now() }
  destroy() {}
} }
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady()
`

export type Person = Page & { who: string; errors: string[] }

/** One browser where nothing leaves the computer. */
export async function offline(context: BrowserContext) {
  await context.route(/^https?:\/\/(?!localhost)/, (r) => r.abort())
  await context.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_YOUTUBE }))
}

/** A page for one person, with a name, a device id and saved settings of its own. */
export async function person(context: BrowserContext, who: string, saved: Record<string, string> = {}): Promise<Person> {
  const page = (await context.newPage()) as Person
  page.who = who
  page.errors = []
  page.on('pageerror', (e) => page.errors.push(String(e)))
  await page.addInitScript(
    ([who, saved]) => {
      // All people here share one browser. Keep what they save apart.
      const p = Storage.prototype
      const { getItem, setItem, removeItem } = p
      const key = (s: Storage, k: string) => (s === localStorage ? who + '/' + k : k)
      p.getItem = function (k) {
        return getItem.call(this, key(this, k))
      }
      p.setItem = function (k, v) {
        setItem.call(this, key(this, k), v)
      }
      p.removeItem = function (k) {
        removeItem.call(this, key(this, k))
      }
      if (!localStorage.getItem('cueup.name')) localStorage.setItem('cueup.name', who as string)
      for (const [k, v] of Object.entries(saved as Record<string, string>)) if (!localStorage.getItem(k)) localStorage.setItem(k, v)
    },
    [who, saved] as const,
  )
  return page
}

export const FILM = 'http://localhost:4972/_test/film.webm'
export const link = (code: string, media = '', extra = '') => `/r/${code}?${media ? 'v=' + encodeURIComponent(media) : ''}${extra}`
export const video = (p: Page) =>
  p.locator('.screen video').evaluate((v: HTMLVideoElement) => ({ time: v.currentTime, paused: v.paused, ready: v.readyState }))
export const press = (p: Page, what: 'play' | 'pause') => p.locator('.screen video').evaluate((v: HTMLVideoElement, w) => void v[w](), what)

let n = 0
/** A party code nobody else in this run uses. */
export function newCode() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  let x = Date.now() * 100 + process.pid * 7 + n++
  let out = ''
  for (let i = 0; i < 6; i++, x = Math.floor(x / abc.length)) out += abc[x % abc.length]
  return out
}

export const test = base.extend<{ code: string }>({
  code: async ({ context }, use, info) => {
    await offline(context)
    await use(newCode())
    if (info.status === info.expectedStatus) return
    // The report only shows the first page. Say what everyone saw.
    for (const p of context.pages() as Person[]) {
      const text = await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300)).catch(() => 'closed')
      console.log(`${p.who ?? 'page'} at ${p.url()}\n  ${text}\n  ${(p.errors ?? []).join('\n  ')}`)
    }
  },
})
export { expect }
