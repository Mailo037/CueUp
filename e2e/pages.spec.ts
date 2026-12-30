// The extension and the odd things websites do: frames, hidden players, other addresses, lost access.
import { person, offline } from './people'
import { SITE, Viewer, expect, meet, paused, playing, test, together } from './viewer'

test('a player from another website in a frame, with an ad (6, 23)', async ({ lena, tom }) => {
  await meet(lena, tom, 'embed.html')
  await lena.press('play')
  await playing(tom)
  await together(lena, tom)
  await tom.page.waitForTimeout(1500)
  await lena.call('adSwap')
  await paused(tom)
  await expect(tom.panel.getByText('Bei Lena läuft Werbung. Alle warten.')).toBeVisible()
  await playing(tom)
  await together(lena, tom)
})

test('a frame that comes only later (23)', async ({ lena, tom }) => {
  await Promise.all([lena.go('player.html'), tom.go('embed.html?late')])
  // Nothing to see yet, but joining works anyway.
  await expect(tom.panel.getByText('Auf dieser Seite finden wir kein Video.')).toBeVisible()
  await tom.page.evaluate(() => (window as unknown as { load: () => void }).load())
  await tom.panel.getByRole('button', { name: 'Nochmal prüfen' }).click()
  await tom.start()
  await expect.poll(async () => (await tom.film()).src).toBe('film.webm')
  await expect(tom.panel.getByText('Kein Video gefunden')).toHaveCount(0)
})

test('a player hidden in a closed shadow root (23)', async ({ lena, tom }) => {
  await meet(lena, tom, 'player.html?shadow')
  await lena.press('play')
  await playing(tom)
  await tom.page.waitForTimeout(1500)
  await lena.call('adSwap')
  await paused(tom)
  await playing(tom)
})

test('says when it has no access, to a frame or to the page (23, 26)', async ({ tom }) => {
  await tom.go('player.html')
  await tom.start()
  await tom.page.goto(SITE + 'embed.html?from=127.0.0.1:4972')
  await expect(tom.panel.getByText('Das Video kommt von 127.0.0.1.')).toBeVisible()
  await tom.page.goto('http://127.0.0.1:4972/_test/player.html')
  await expect(tom.panel.getByText('CueUp darf auf 127.0.0.1 nicht zugreifen.')).toBeVisible()
  await expect(tom.panel.getByRole('button', { name: 'Zugriff erlauben' })).toBeVisible()
  await tom.page.goto(SITE + 'player.html')
  await expect(tom.panel.getByRole('button', { name: 'Zugriff erlauben' })).toHaveCount(0)
})

test('a start page with a trailer is not the next episode (7)', async ({ lena, tom }) => {
  await meet(lena, tom)
  await lena.press('play')
  await playing(tom)
  await lena.page.goto(SITE + 'start.html')
  await tom.page.waitForTimeout(4000)
  await expect(tom.panel.getByText('etwas anderes')).toHaveCount(0)
  expect((await tom.film()).paused).toBe(false)
})

test('leaves your video alone while the party watches something else (21)', async ({ lena, context }) => {
  await offline(context)
  await lena.go('player.html')
  const code = await lena.start()
  const tom = await person(context, 'Tom')
  await tom.goto(`/r/${code}`)
  await expect(lena.panel.locator('.people-list')).toContainText('Tom')
  await lena.press('play')
  await tom.getByRole('button', { name: 'Anderes Video' }).click()
  await tom.fill('#change-link', 'http://localhost:4972/_test/episode2.webm')
  await tom.click('form.change button[type=submit]')
  await expect(lena.panel.getByText('Die Party schaut gerade ein Video auf der CueUp-Webseite.')).toBeVisible()
  await lena.press('play')
  await lena.page.waitForTimeout(2500)
  expect((await lena.film()).paused).toBe(false)
  await expect(tom.locator('.screen video')).toBeVisible()
  // Lena wants to stay with hers.
  await lena.panel.getByRole('button', { name: 'Dieses Video hier nehmen' }).click()
  await paused(lena)
})

test('whoever was removed has their own video back (22)', async ({ lena, tom }) => {
  await meet(lena, tom)
  await lena.panel.getByRole('button', { name: /Tom/ }).first().click()
  await lena.panel.getByRole('button', { name: 'Entfernen' }).click()
  await expect(tom.panel.locator('.sp-notice-error')).toBeVisible()
  await tom.press('play')
  await tom.page.waitForTimeout(2500)
  expect((await tom.film()).paused).toBe(false)
  await tom.press('pause')
  await tom.page.waitForTimeout(2500)
  expect((await tom.film()).paused).toBe(true)
})

test('a slow video is not a blocked one (25)', async ({ lena, tom }) => {
  await meet(lena, tom, 'player.html', 'player.html?slow=7000')
  await lena.press('play')
  await tom.page.waitForTimeout(6000)
  await expect(tom.panel.getByText('Klick einmal auf das Video')).toHaveCount(0)
  await playing(tom)
  await together(lena, tom)
  await expect(tom.panel.getByText('Klick einmal auf das Video')).toHaveCount(0)
})

test('a blocked video starts with one click, and the click pauses nobody (25)', async ({ lena }) => {
  const tom = await Viewer.open('Tom', true)
  try {
    await meet(lena, tom)
    await lena.press('play')
    // Joining was a click, and Chrome counts that for the page as well. A new website starts over.
    await tom.page.goto('http://localhost:4971/_test/player.html')
    await expect(tom.panel.getByText('Klick einmal auf das Video')).toBeVisible()
    await tom.page.bringToFront()
    await tom.page.mouse.click(450, 200)
    await playing(tom)
    await expect(tom.panel.getByText('Klick einmal auf das Video')).toHaveCount(0)
    await tom.page.waitForTimeout(1500)
    expect((await lena.film()).paused).toBe(false)
    await together(lena, tom)
  } finally {
    await tom.context.close()
  }
})

test('the tab is closed: carry on in another one (27)', async ({ lena, tom }) => {
  await meet(lena, tom)
  await lena.press('play')
  await playing(tom)
  await tom.page.close()
  await expect(tom.panel.getByText('Der Tab mit dem Video ist zu.')).toHaveCount(0)
  const other = await tom.context.newPage()
  await other.goto(SITE + 'player.html')
  const id = await tom.tabOf(other)
  await tom.panel.close()
  await tom.openPanel(id)
  tom.page = other
  await expect(tom.panel.getByText('Der Tab mit dem Video ist zu.')).toBeVisible()
  await tom.panel.getByRole('button', { name: 'In diesem Tab weiterschauen' }).click()
  await playing(tom)
  await together(lena, tom)
  expect((await lena.film()).paused).toBe(false)
})

test('the page keeps its own address behind the # (24, 41)', async ({ lena, tom }) => {
  await lena.go('router.html#/film/2')
  const code = await lena.start()
  // The website of the party link sends Tom to the page, with the party and its host in the address.
  const fp = await lena.panel.evaluate(async () => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('cueup.trust') || k.startsWith('cueup.host'))
    return key ?? ''
  })
  expect(fp).not.toBe('')
  await expect(lena.panel.locator('.sp-link')).toContainText('router.html%23%2Ffilm%2F2')
  const link = new URL((await lena.panel.locator('.sp-link').textContent())!)
  const host = link.searchParams.get('h')
  expect(host).toBeTruthy()
  await tom.go(`router.html#/film/2&cueup=${code}.${host}`)
  await expect.poll(async () => (await tom.film()).src).toBe('episode2.webm')
  await tom.panel.getByRole('button', { name: `Party ${code} beitreten` }).click()
  await expect(tom.panel.locator('.people-list')).toContainText('Lena')
  const session = await tom.panel.evaluate(async () => (await chrome.storage.session.get('party')).party as { fp: string; url: string })
  expect(session.fp).toBe(host)
  expect(session.url).toBe(SITE + 'router.html#/film/2')
  await lena.press('play')
  await playing(tom)
})
