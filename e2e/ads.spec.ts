// The harder kinds of ads, and things that only look like one.
import { SITE, expect, meet, paused, playing, test, together, type Viewer } from './viewer'

/** Not the line in the chat, that one stays. */
const waiting = (v: Viewer) => v.panel.getByText(/^Bei .* läuft Werbung\. (Alle|Die anderen) warten/)

for (const both of [false, true])
  test(`an ad in the stream itself comes once and is over (6): ${both ? 'for both' : 'for one'}`, async ({ lena, tom }) => {
    await meet(lena, tom)
    await lena.jump(20)
    for (const v of both ? [lena, tom] : [lena]) await v.call('adStitched', 24, 29)
    await lena.press('play')
    await playing(tom)
    await expect(waiting(tom)).toBeVisible()
    await expect(waiting(tom)).toHaveCount(0, { timeout: 15_000 })
    await playing(tom)
    await together(lena, tom)
    // The film goes on behind the ad, and nobody sees it a second time.
    const { time } = await lena.film()
    expect(time).toBeGreaterThan(28)
    await lena.page.waitForTimeout(3000)
    expect((await lena.film()).time).toBeGreaterThan(time + 2)
    await expect(waiting(tom)).toHaveCount(0)
    await together(lena, tom)
  })

test('the next episode starts with an ad (6, 7)', async ({ lena, tom }) => {
  await meet(lena, tom)
  await lena.jump(40)
  await lena.press('play')
  await playing(tom)
  await together(lena, tom)
  await lena.call('next', 'ad')
  await expect(tom.panel.getByText('Die Party schaut gerade etwas anderes auf localhost.')).toBeVisible({ timeout: 15_000 })
  await expect.poll(async () => (await lena.film()).src, { timeout: 15_000 }).toBe('episode2.webm')
  await tom.panel.getByRole('button', { name: 'Mitkommen' }).click()
  await expect.poll(async () => (await tom.film().catch(() => null))?.src).toBe('episode2.webm')
  await playing(tom)
  await together(lena, tom)
})

test('the next episode in a small player on a big screen (7)', async ({ lena, tom }) => {
  await meet(lena, tom)
  await lena.page.setViewportSize({ width: 2560, height: 1440 })
  await lena.press('play')
  await playing(tom)
  await lena.page.waitForTimeout(1500)
  await lena.call('next', 'source')
  await expect(tom.panel.getByText('Die Party schaut gerade etwas anderes auf localhost.')).toBeVisible()
})

test('buttons and hints about ads are no ads (6)', async ({ lena, tom }) => {
  await meet(lena, tom)
  await lena.call('controls')
  await lena.press('play')
  await playing(tom)
  await together(lena, tom)
  await tom.page.waitForTimeout(1800)
  await tom.press('pause')
  await paused(lena)
  await lena.page.waitForTimeout(3000)
  await expect(waiting(tom)).toHaveCount(0)
  await tom.press('play')
  await playing(lena)
  await together(lena, tom)
})

test('both have an ad: each can go on without waiting (6)', async ({ lena, tom }) => {
  await meet(lena, tom)
  await lena.press('play')
  await playing(tom)
  await lena.page.waitForTimeout(1500)
  await Promise.all([lena.call('adOver'), tom.call('adOver')])
  await expect(lena.panel.getByRole('button', { name: 'Nicht warten' })).toBeVisible()
  await tom.panel.getByRole('button', { name: 'Nicht warten' }).click()
  await expect(waiting(lena)).toHaveCount(0)
  await expect.poll(async () => (await lena.film()).paused, { timeout: 15_000 }).toBe(false)
  await playing(tom)
  await together(lena, tom)
})

test('a small teaser does not hide that the real player is out of reach (23)', async ({ tom }) => {
  await tom.go('player.html')
  await tom.start()
  await tom.page.goto(SITE + 'embed.html?teaser&from=127.0.0.1:4972')
  await expect(tom.panel.getByText('Das Video kommt von 127.0.0.1.')).toBeVisible()
})
