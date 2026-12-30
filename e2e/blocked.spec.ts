import { SITE, Viewer, expect, meet, playing, test, together } from './viewer'

// Recording a trace runs scripts in the page, and for Chrome each of them counts as a click.
test.use({ trace: 'off' })

test('a blocked video starts with one click, and the click pauses nobody (25)', async ({ lena }) => {
  const tom = await Viewer.open('Tom', true)
  try {
    await meet(lena, tom)
    await lena.press('play')
    // Joining was a click, and Chrome counts that for the page as well. A reload starts over.
    await tom.page.goto(SITE + 'player.html')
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
