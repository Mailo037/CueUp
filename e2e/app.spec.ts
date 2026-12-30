import type { Browser } from '@playwright/test'
import { FILM, expect, link, newCode, person, press, test, video } from './people'

const WEB = 'http://localhost:4971'

test('menus work with the keyboard (39)', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  const tom = await person(context, 'Tom')
  await lena.goto(link(code, FILM, '&new=1'))
  await tom.goto(link(code))
  await expect(lena.locator('.people-list')).toContainText('Tom')
  const design = lena.getByRole('button', { name: /^Design/ })
  await design.focus()
  await lena.keyboard.press('Enter')
  await expect(lena.getByRole('menuitemradio', { name: 'Klar' })).toBeFocused()
  await lena.keyboard.press('ArrowDown')
  await expect(lena.getByRole('menuitemradio', { name: 'Kino' })).toBeFocused()
  await lena.keyboard.press('Escape')
  await expect(design).toBeFocused()
  await expect(lena.getByRole('menu')).toHaveCount(0)
  // Tab closes it as well, and goes on right after the button.
  await lena.keyboard.press('Enter')
  await expect(
    lena
      .getByRole('menuitemradio', { name: 'Kino' })
      .or(lena.getByRole('menuitemradio', { name: 'Klar' }))
      .first(),
  ).toBeVisible()
  await lena.keyboard.press('Tab')
  await expect(lena.getByRole('menu')).toHaveCount(0)
  expect(await lena.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY')
  await lena.keyboard.press('Shift+Tab')
  await expect(design).toBeFocused()
  // Rights of one person: checkboxes, so it's a dialog.
  await lena.getByRole('button', { name: 'Optionen für Tom' }).press('Enter')
  await expect(lena.getByRole('dialog', { name: 'Optionen für Tom' })).toBeVisible()
  await expect(lena.getByRole('checkbox', { name: 'Schreiben im Chat' })).toBeFocused()
  await lena.keyboard.press('Escape')
  // Mentions: the field tells which entry is chosen.
  await lena.fill('#chat-input', '@')
  const field = lena.locator('#chat-input')
  const id = await field.getAttribute('aria-activedescendant')
  await expect(lena.locator(`[id="${id}"]`)).toHaveText(/Tom/)
  expect(await field.getAttribute('aria-controls')).toBe(await lena.getByRole('listbox').getAttribute('id'))
  await lena.keyboard.press('Enter')
  await expect(field).toHaveValue('@Tom ')
})

test('unread counter keeps counting in a long chat (36)', async ({ context, code }) => {
  const lena = await person(context, 'Lena', { 'cueup.layout': 'focus' })
  const tom = await person(context, 'Tom')
  await lena.goto(link(code, FILM, '&new=1'))
  await tom.goto(link(code))
  await expect(tom.locator('.people-list')).toContainText('Lena')
  await tom.locator('#chat-input').evaluate(async (el: HTMLInputElement) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    for (let i = 0; i < 230; i++) {
      set.call(el, 'Nachricht ' + i)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((r) => setTimeout(r))
      el.form!.requestSubmit()
      await new Promise((r) => setTimeout(r))
    }
  })
  await expect(lena.locator('.focus-chat-btn .count-badge')).toHaveText('99+')
  await lena.locator('.focus-chat-btn').click()
  await expect(lena.locator('.feed')).toContainText('Nachricht 229')
  await lena.getByRole('button', { name: /^Layout/ }).click()
  await lena.getByRole('menuitemradio', { name: 'Nur Video' }).click()
  await tom.fill('#chat-input', 'noch eine')
  await tom.press('#chat-input', 'Enter')
  await expect(lena.locator('.focus-chat-btn .count-badge')).toHaveText('1')
})

test('reactions show up with reduced motion (20)', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  await lena.emulateMedia({ reducedMotion: 'reduce' })
  await lena.goto(link(code, FILM, '&new=1'))
  await lena.locator('.reaction-btn').first().click()
  const r = lena.locator('.reaction')
  await expect(r).toBeVisible()
  expect(await r.evaluate((e) => getComputedStyle(e).opacity)).toBe('1')
  await expect(r).toHaveCount(0, { timeout: 5000 })
})

test('a phone that puts the page to sleep does not stop the others (16)', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  const tom = await person(context, 'Tom')
  await lena.goto(link(code, FILM, '&new=1'))
  await tom.goto(link(code))
  await expect(tom.locator('.screen video')).toBeVisible()
  await press(lena, 'play')
  await expect.poll(async () => (await video(tom)).time).toBeGreaterThan(0.5)
  await tom.waitForTimeout(1800)
  const see = (hidden: boolean) =>
    tom.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { get: () => h, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      if (h) document.querySelector('video')!.pause()
    }, hidden)
  await see(true)
  await lena.waitForTimeout(2500)
  expect((await video(lena)).paused).toBe(false)
  expect((await video(tom)).paused).toBe(true)
  await see(false)
  await expect.poll(async () => (await video(tom)).paused).toBe(false)
  await expect.poll(async () => Math.abs((await video(tom)).time - (await video(lena)).time)).toBeLessThan(0.8)
})

test('a shared film plays, also after a hard reload, and is never a page (10, 12, 43)', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  const tom = await person(context, 'Tom')
  await lena.goto(link(code, '', '&new=1'))
  await tom.goto(link(code))
  await expect(lena.locator('.people-list')).toContainText('Tom')
  await lena.locator('.change input[type=file]').setInputFiles('e2e/media/film.webm')
  await expect.poll(async () => (await video(tom)).ready).toBeGreaterThan(1)
  await press(lena, 'play')
  await expect.poll(async () => (await video(tom)).time).toBeGreaterThan(1)
  // Shift + reload: the page starts without its service worker.
  const cdp = await context.newCDPSession(tom)
  await cdp.send('Page.reload', { ignoreCache: true })
  await tom.waitForLoadState('load')
  await expect.poll(async () => (await video(tom)).time, { timeout: 15_000 }).toBeGreaterThan(1)
  const src = await tom.locator('.screen video').evaluate((v: HTMLVideoElement) => v.src)
  expect(src).toContain('/__cueup/file/')
  // The same address opened as a page.
  const page = await context.newPage()
  const res = await page.goto(src.replace(/type=[^&]*/, 'type=text%2Fhtml'))
  expect(res!.status()).toBe(403)
  // Fetched, it is never HTML.
  const type = await tom.evaluate(
    async (u) => {
      const r = await fetch(u, { headers: { range: 'bytes=0-9' } })
      return [r.status, r.headers.get('content-type'), r.headers.get('x-content-type-options')]
    },
    src.replace(/type=[^&]*/, 'type=text%2Fhtml'),
  )
  expect(type).toEqual([206, 'application/octet-stream', 'nosniff'])
})

test('a file that does not arrive is not called a wrong format (11)', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  const tom = await person(context, 'Tom')
  await lena.goto(link(code, '', '&new=1'))
  await tom.goto(link(code))
  await expect(lena.locator('.people-list')).toContainText('Tom')
  // A file the browser really can't play.
  await lena
    .locator('.change input[type=file]')
    .setInputFiles({ name: 'film.mkv', mimeType: 'video/x-matroska', buffer: Buffer.alloc(300_000, 7) })
  await expect(tom.locator('.screen-error')).toContainText('Dieser Browser kann die Datei nicht abspielen')
  await expect(tom.locator('.screen-error button')).toHaveCount(0)
})

test('starts without internet after the first visit (32)', async ({ context }) => {
  const lena = await person(context, 'Lena')
  await lena.goto('/')
  await lena.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((r) => setTimeout(r, 500))))
  // The browser's own memory doesn't count, only what we keep.
  const cdp = await context.newCDPSession(lena)
  await cdp.send('Network.clearBrowserCache')
  await context.setOffline(true)
  await lena.reload()
  await expect(lena.getByRole('heading', { level: 1 })).toBeVisible()
})

test('an error page is never kept for later (32)', async ({ context }) => {
  const lena = await person(context, 'Lena')
  await lena.goto('/')
  await lena.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((r) => setTimeout(r, 500))))
  const cached = () =>
    lena.evaluate(async () => {
      const c = await caches.open((await caches.keys())[0])
      const urls = (await c.keys()).map((k) => k.url)
      const html: string[] = []
      for (const k of await c.keys())
        if ((await c.match(k))!.headers.get('content-type')?.includes('text/html')) html.push(new URL(k.url).pathname)
      return { root: await (await c.match('/'))!.text(), html, n: urls.length }
    })
  expect((await cached()).root).toContain('<div id="root">')
  await lena.request.get(WEB + '/_test/broken')
  expect((await lena.goto('/r/' + newCode()))?.status()).toBe(500)
  await lena.request.get(WEB + '/_test/fixed')
  // A script from an older release: gone, and never answered with the start page.
  const old = await lena.request.get('/assets/index-OLD.js')
  expect(old.status()).toBe(404)
  await lena.goto('/')
  await lena.waitForTimeout(300)
  const after = await cached()
  expect(after.root).toContain('<div id="root">')
  expect(after.html).toEqual(['/'])
})

test.describe('in the Android app', () => {
  const start = async (browser: Browser, version: string) => {
    const ctx = await browser.newContext({ userAgent: `Mozilla/5.0 (Linux; Android 14) Chrome/140.0 Mobile CueUpAndroid/${version}` })
    await ctx.addInitScript(() => Object.assign(window, { CueUpNative: { share() {}, copy() {} } }))
    const page = await ctx.newPage()
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    return page
  }

  test('an old app hears about the new one, and has no button that does nothing (29)', async ({ browser }) => {
    const page = await start(browser, '1.1.0')
    await expect(page.getByText('Es gibt eine neue Version der App')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Neue Version laden' })).toHaveAttribute('href', '/cueup.apk')
    await expect(page.getByRole('button', { name: 'Datei vom PC' })).toHaveCount(0)
    await page.context().close()
  })

  test('an app that is up to date stays quiet (29)', async ({ browser }) => {
    const page = await start(browser, '99.0.0')
    await expect(page.getByRole('button', { name: 'Datei vom PC' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Neue Version laden' })).toHaveCount(0)
    await page.context().close()
  })
})

test('the licences of the libraries are on the website (47)', async ({ page, request }) => {
  await page.goto('/')
  const href = await page.getByRole('link', { name: 'Lizenzen' }).getAttribute('href')
  const text = await (await request.get(href!)).text()
  for (const lib of ['react ', 'hls.js ', 'trystero ', '@fontsource-variable/geist ']) expect(text).toContain(`\n${lib}`)
})
