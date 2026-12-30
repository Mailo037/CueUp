// People with the extension. Each has a browser of their own; the test server connects them.
import { test as base, chromium, expect, type BrowserContext, type Page } from '@playwright/test'
import { resolve } from 'node:path'

export const SITE = 'http://localhost:4972/_test/'
const EXT = resolve(import.meta.dirname, '../dist-e2e/extension')

export class Viewer {
  page!: Page
  panel!: Page
  tabId = 0
  errors: string[] = []

  constructor(
    readonly name: string,
    readonly context: BrowserContext,
    private id: string,
  ) {}

  /** `strict`: the browser blocks videos until the first click, like it does for everyone. */
  static async open(name: string, strict = false): Promise<Viewer> {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      locale: 'de-DE',
      viewport: { width: 1280, height: 800 },
      args: [
        `--disable-extensions-except=${EXT}`,
        `--load-extension=${EXT}`,
        `--autoplay-policy=${strict ? 'document-user-activation-required' : 'no-user-gesture-required'}`,
      ],
    })
    await context.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort())
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
    return new Viewer(name, context, new URL(worker.url()).host)
  }

  async worker() {
    return this.context.serviceWorkers()[0] ?? (await this.context.waitForEvent('serviceworker'))
  }

  /** Open a page, and the side panel for it (as a tab, that is all a test can do). */
  async go(url: string) {
    this.page = this.context.pages()[0] ?? (await this.context.newPage())
    await this.page.goto(url.startsWith('http') ? url : SITE + url)
    this.tabId = await this.tabOf(this.page)
    await this.openPanel()
  }

  async tabOf(page: Page): Promise<number> {
    const url = page.url()
    const found = await (await this.worker()).evaluate(async (u) => (await chrome.tabs.query({})).filter((t) => t.url === u), url)
    // Scripts from a test count as a click for the page. Leave it alone if we can.
    if (found.length === 1) return found[0].id!
    const mark = 'tab-' + Math.random()
    const title = await page.title()
    await page.evaluate((m) => void (document.title = m), mark)
    const w = await this.worker()
    let id = 0
    await expect
      .poll(async () => {
        id = await w.evaluate(async (m) => (await chrome.tabs.query({})).find((t) => t.title === m)?.id ?? 0, mark)
        return id
      })
      .toBeGreaterThan(0)
    await page.evaluate((m) => void (document.title = m), title)
    return id
  }

  async openPanel(tabId = this.tabId) {
    this.panel = await this.context.newPage()
    this.panel.on('pageerror', (e) => this.errors.push(String(e)))
    await this.panel.addInitScript((n) => localStorage.getItem('cueup.name') || localStorage.setItem('cueup.name', n), this.name)
    await this.panel.goto(`chrome-extension://${this.id}/sidepanel.html?tab=${tabId}`)
  }

  async start(): Promise<string> {
    await this.panel.getByRole('button', { name: 'Party auf dieser Seite starten' }).click()
    await this.panel.locator('.sp-party .people-list').waitFor()
    return this.panel.evaluate(async () => ((await chrome.storage.session.get('party')).party as { code: string }).code)
  }
  async join(code: string) {
    await this.panel.fill('#sp-code', code)
    await this.panel.click('.sp-join button[type=submit]')
    await this.panel.locator('.sp-party .people-list').waitFor()
  }

  /** The mini window on the page. */
  async mini() {
    await expect.poll(() => this.page.frames().some((f) => f.url().includes('mini.html'))).toBe(true)
    return this.page.frames().find((f) => f.url().includes('mini.html'))!
  }

  /** The film, wherever it is on the page. */
  film() {
    const frame = this.page.frames().find((f) => f.url().includes('player.html')) ?? this.page.mainFrame()
    return frame.evaluate(() => {
      const v = (window as unknown as { film: () => HTMLVideoElement }).film()
      return { time: v.currentTime, paused: v.paused, src: v.currentSrc.replace(/.*\//, '').replace(/\?.*/, '') }
    })
  }
  /** Call one of the functions of e2e/pages/player.html. */
  async call(name: string, ...args: unknown[]) {
    const frame = this.page.frames().find((f) => f.url().includes('player.html')) ?? this.page.mainFrame()
    await frame.evaluate(
      ([n, a]) => void (window as unknown as Record<string, (...x: unknown[]) => void>)[n as string](...(a as unknown[])),
      [name, args],
    )
  }
  async press(what: 'play' | 'pause') {
    const frame = this.page.frames().find((f) => f.url().includes('player.html')) ?? this.page.mainFrame()
    await frame.evaluate((w) => void (window as unknown as { film: () => HTMLVideoElement }).film()[w](), what)
  }
  async jump(to: number) {
    const frame = this.page.frames().find((f) => f.url().includes('player.html')) ?? this.page.mainFrame()
    await frame.evaluate((t) => void ((window as unknown as { film: () => HTMLVideoElement }).film().currentTime = t), to)
  }
}

/** Lena starts a party on a page, Tom comes in with the code. */
export async function meet(lena: Viewer, tom: Viewer, url = 'player.html', tomUrl = url) {
  await Promise.all([lena.go(url), tom.go(tomUrl)])
  const code = await lena.start()
  await tom.join(code)
  await expect(tom.panel.locator('.people-list')).toContainText('Lena')
  await expect(lena.panel.locator('.people-list')).toContainText('Tom')
  return code
}

export const test = base.extend<{ lena: Viewer; tom: Viewer }>({
  lena: async ({}, use, info) => {
    const v = await Viewer.open('Lena')
    await use(v)
    await done(v, info.status === info.expectedStatus)
  },
  tom: async ({}, use, info) => {
    const v = await Viewer.open('Tom')
    await use(v)
    await done(v, info.status === info.expectedStatus)
  },
})

async function done(v: Viewer, ok: boolean) {
  if (!ok)
    for (const p of v.context.pages()) {
      const text = await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400)).catch(() => 'closed')
      console.log(`${v.name} at ${p.url()}\n  ${text}\n  ${v.errors.join('\n  ')}`)
    }
  await v.context.close()
}

export const playing = (v: Viewer) => expect.poll(async () => (await v.film()).paused, { message: `${v.name} plays` }).toBe(false)
export const paused = (v: Viewer) => expect.poll(async () => (await v.film()).paused, { message: `${v.name} waits` }).toBe(true)
export const together = (a: Viewer, b: Viewer) =>
  expect
    .poll(async () => {
      const [x, y] = await Promise.all([a.film(), b.film()])
      return x.src === y.src ? Math.abs(x.time - y.time) : 999
    })
    .toBeLessThan(1)
export { expect }
