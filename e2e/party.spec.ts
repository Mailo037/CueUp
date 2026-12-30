import { FILM, expect, link, person, press, test, video } from './people'

test('join by code alone and see the same video (2)', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  const tom = await person(context, 'Tom')
  await lena.goto(link(code, FILM, '&new=1'))
  await expect(lena.locator('.screen video')).toBeVisible()
  await tom.goto('/')
  await tom.fill('#code', code)
  await tom.click('form.join button[type=submit]')
  await expect(tom.locator('.screen video')).toBeVisible()
  await expect(lena.locator('.people-list')).toContainText('Tom')
  await press(lena, 'play')
  await expect.poll(async () => (await video(tom)).paused).toBe(false)
  await expect.poll(async () => Math.abs((await video(tom)).time - (await video(lena)).time)).toBeLessThan(0.8)
  // Right after a command the player may stop by itself, so a pause counts only a moment later.
  await tom.waitForTimeout(1800)
  await press(tom, 'pause')
  await expect.poll(async () => (await video(lena)).paused).toBe(true)
  // The host mark survives, because Lena started this party.
  await expect(tom.locator('.host-tag')).toHaveCount(1)
})

test('a link with a lone % breaks nothing (3)', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  const tom = await person(context, 'Tom')
  await lena.goto(link(code, '', '&new=1'))
  await tom.goto(link(code))
  await expect(lena.locator('.people-list')).toContainText('Tom')
  await lena.fill('#change-link', 'https://example.com/film%20100%.mp4')
  await lena.click('form.change button[type=submit]')
  await expect(tom.locator('.now-playing')).toContainText('film%20100%.mp4')
  await expect(lena.locator('.now-playing')).toContainText('film%20100%.mp4')
  expect([...lena.errors, ...tom.errors]).toEqual([])
})

test('the end of the video stays the end, then the next one starts (1, 13)', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  const tom = await person(context, 'Tom')
  const AD = 'http://localhost:4972/_test/ad.webm'
  await lena.goto(link(code, AD, '&new=1'))
  await tom.goto(link(code))
  await expect(tom.locator('.screen video')).toBeVisible()
  const jumps = await lena.locator('.screen video').evaluateHandle((v: HTMLVideoElement) => {
    const out: number[] = []
    let last = 0
    v.addEventListener('timeupdate', () => {
      if (v.currentTime < last - 0.2) out.push(v.currentTime)
      last = v.currentTime
    })
    return out
  })
  await press(lena, 'play')
  await expect.poll(async () => (await video(lena)).time, { timeout: 15_000 }).toBeGreaterThan(5.5)
  await lena.waitForTimeout(3000)
  expect((await video(lena)).paused).toBe(true)
  expect((await video(lena)).time).toBeGreaterThan(5.5)
  expect(await jumps.jsonValue()).toEqual([])
  // Now with something in the playlist.
  await tom.fill('#pl-input', FILM)
  await tom.press('#pl-input', 'Enter')
  await lena.locator('.screen video').evaluate((v: HTMLVideoElement) => (v.currentTime = 3))
  await press(lena, 'play')
  await expect(lena.locator('.now-playing')).toHaveText('film.webm', { timeout: 15_000 })
  await expect.poll(async () => (await video(tom)).paused).toBe(false)
  await expect.poll(async () => (await video(tom)).time).toBeGreaterThan(0.5)
})

test('an ad on YouTube stops everyone until it is over', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  const tom = await person(context, 'Tom')
  await lena.goto(`/r/${code}?yt=dQw4w9WgXcQ&new=1`)
  await tom.goto(link(code))
  type W = { fakePlayer: { s: number; getCurrentTime(): number; playVideo(): void }; fakeAd(on: boolean): void }
  const state = (p: typeof lena) => p.evaluate(() => (window as unknown as W).fakePlayer.s)
  await expect(tom.locator('.fake-yt')).toBeVisible()
  await expect(lena.locator('.people-list')).toContainText('Tom')
  await lena.waitForTimeout(500)
  await lena.evaluate(() => (window as unknown as W).fakePlayer.playVideo())
  await expect.poll(() => state(tom)).toBe(1)
  await lena.waitForTimeout(1500)
  await tom.evaluate(() => (window as unknown as W).fakeAd(true))
  await expect(lena.locator('.screen-banner')).toContainText('Bei Tom läuft Werbung. Alle warten.')
  await expect.poll(() => state(lena)).toBe(2)
  // The one with the ad keeps playing it, and nothing covers the ad.
  await expect(tom.locator('.now-playing')).toContainText('Bei dir läuft Werbung')
  await expect(tom.locator('.screen-banner')).toHaveCount(0)
  expect(await state(tom)).toBe(1)
  await tom.evaluate(() => (window as unknown as W).fakeAd(false))
  await expect.poll(() => state(lena)).toBe(1)
  await expect(lena.locator('.screen-banner')).toHaveCount(0)
  const at = (p: typeof lena) => p.evaluate(() => (window as unknown as W).fakePlayer.getCurrentTime())
  await expect.poll(async () => Math.abs((await at(lena)) - (await at(tom)))).toBeLessThan(1)
  // And going on without the one with the ad.
  await tom.evaluate(() => (window as unknown as W).fakeAd(true))
  await lena.locator('.screen-banner button').click()
  await expect.poll(() => state(lena)).toBe(1)
})

test('errors offer a way on (11, 13, 19)', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  await lena.goto(`/r/${code}?yt=dQw4w9WgXcQ&new=1`)
  await expect(lena.locator('.fake-yt')).toBeVisible()
  await lena.fill('#pl-input', FILM)
  await lena.press('#pl-input', 'Enter')
  await lena.waitForTimeout(300)
  await lena.evaluate(() => (window as unknown as { fakeError(n: number): void }).fakeError(150))
  await lena.locator('.screen-error').getByRole('button', { name: 'Nächstes Video' }).click()
  await expect(lena.locator('.now-playing')).toHaveText('film.webm')
  await expect(lena.locator('.screen-error')).toHaveCount(0)
  // A stream that doesn't exist.
  await lena.getByRole('button', { name: 'Anderes Video' }).click()
  await lena.fill('#change-link', 'http://localhost:4972/_test/nope.m3u8')
  await lena.click('form.change button[type=submit]')
  await expect(lena.locator('.screen-error')).toContainText('Das Video lädt nicht', { timeout: 30_000 })
  await expect(lena.locator('.screen-error').getByRole('button', { name: 'Nochmal versuchen' })).toBeVisible()
})

test('page links ask first, channel links say what is missing (18)', async ({ context, code }) => {
  const lena = await person(context, 'Lena')
  await lena.goto(link(code, FILM, '&new=1'))
  await lena.getByRole('button', { name: 'Anderes Video' }).click()
  const submit = lena.locator('form.change button[type=submit]')
  await lena.fill('#change-link', 'https://www.youtube.com/playlist?list=PL123')
  await submit.click()
  await expect(lena.locator('form.change .note')).toContainText('Kanal oder eine ganze Playlist')
  await lena.fill('#change-link', 'https://mediathek.example/film/12#/start')
  await submit.click()
  await expect(lena.locator('form.change .note')).toContainText('CueUp-Erweiterung')
  await expect(lena.locator('.screen video')).toBeVisible()
  await submit.click()
  await expect(lena.locator('.empty-title')).toContainText('mediathek.example')
  const href = await lena.locator('.empty-actions a').first().getAttribute('href')
  expect(href).toMatch(new RegExp(`^https://mediathek\\.example/film/12#/start\\?cueup=${code}\\.[\\w-]{8,24}$`))
})
