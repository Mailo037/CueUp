// Side panel and mini window: two windows, one chat.
import { SITE, expect, meet, paused, playing, test, type Viewer } from './viewer'

const say = async (v: Viewer, text: string) => {
  await v.panel.fill('#chat-input', text)
  await v.panel.press('#chat-input', 'Enter')
}

test('the mini window counts only what you have not read (36, 40)', async ({ lena, tom }) => {
  await meet(lena, tom)
  await say(lena, 'eins')
  await expect(tom.panel.locator('.feed')).toContainText('eins')
  await tom.panel.fill('#chat-input', 'noch nicht fert')
  await tom.panel.close()
  let mini = await tom.mini()
  await expect(mini.locator('.mini-bubble')).toBeVisible()
  // Read in the panel, so nothing is new.
  await expect(mini.locator('.mini-badge')).toHaveCount(0)
  await say(lena, 'zwei')
  await say(lena, 'drei')
  await expect(mini.locator('.mini-badge')).toHaveText('2')
  // Still two after the page has loaded again.
  await tom.page.reload()
  mini = await tom.mini()
  await expect(mini.locator('.mini-badge')).toHaveText('2')
  await mini.locator('.mini-bubble').click()
  await expect(mini.locator('.feed')).toContainText('drei')
  // What was half written in the panel is here now.
  await expect(mini.locator('#chat-input')).toHaveValue('noch nicht fert')
  await mini.getByRole('button', { name: 'Verkleinern' }).click()
  await expect(mini.locator('.mini-bubble')).toBeVisible()
  await expect(mini.locator('.mini-badge')).toHaveCount(0)
})

test('the page says why the film stopped, also with the panel closed (6)', async ({ lena, tom }) => {
  await meet(lena, tom)
  await lena.press('play')
  await playing(tom)
  await tom.panel.close()
  await tom.page.waitForTimeout(1500)
  await lena.call('adClass', 8000)
  await paused(tom)
  const mini = await tom.mini()
  await expect(mini.getByText('Bei Lena läuft Werbung. Alle warten.')).toBeVisible()
  await mini.getByRole('button', { name: 'Nicht warten' }).click()
  await playing(tom)
  await expect(mini.locator('.mini-bubble')).toBeVisible()
})

test('reactions show up in the side panel (28)', async ({ lena, tom }) => {
  await meet(lena, tom)
  await lena.panel.getByRole('button', { name: 'Reagieren: 🔥' }).click()
  await expect(tom.panel.locator('.reaction-emoji')).toHaveText('🔥')
})

test('other tabs do not take the cursor away (42)', async ({ tom }) => {
  await tom.go('player.html')
  await tom.panel.locator('#sp-name').click()
  await tom.panel.keyboard.type('Tomm')
  const other = await tom.context.newPage()
  await other.goto(SITE + 'start.html')
  await tom.page.evaluate(() => void (document.title = 'Neuer Titel'))
  await tom.panel.bringToFront()
  await tom.panel.waitForTimeout(800)
  await tom.panel.keyboard.type('y')
  await expect(tom.panel.locator('#sp-name')).toHaveValue('TomTommy')
})

test('the tab moves to a window of its own (27)', async ({ lena, tom }) => {
  await meet(lena, tom)
  const worker = await tom.worker()
  const id = await worker.evaluate(async (tabId) => (await chrome.windows.create({ tabId }))!.id, tom.tabId)
  await expect
    .poll(() => tom.panel.evaluate(async () => ((await chrome.storage.session.get('party')).party as { windowId: number }).windowId))
    .toBe(id)
  // No side panel in that window, so the bubble comes up on the page.
  const mini = await tom.mini()
  await expect(mini.locator('.mini-bubble')).toBeVisible()
  await lena.press('play')
  await playing(tom)
})
