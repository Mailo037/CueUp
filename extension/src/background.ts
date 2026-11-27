// Background worker.
// - clicking the CueUp icon opens the side panel
// - after the party's tab reloads or shows the next episode, it puts CueUp back into the page
// - ends the party host when you leave
import type { Session } from './bridge'

const openOnClick = () => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})
chrome.runtime.onInstalled.addListener(openOnClick)
chrome.runtime.onStartup.addListener(openOnClick)
openOnClick()

const current = async (): Promise<Session | null> => ((await chrome.storage.session.get('party')).party as Session) ?? null

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== 'complete') return
  const s = await current()
  if (s?.tabId === tabId) chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] }).catch(() => {})
})

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const s = await current()
  if (s?.tabId === tabId) chrome.runtime.sendMessage({ t: 'cueup:tab-gone', tabId }).catch(() => {})
})

chrome.runtime.onMessage.addListener((m: { t?: string }) => {
  if (m?.t !== 'cueup:end') return
  chrome.storage.session.remove('party').catch(() => {})
  // Give the party a moment to say goodbye before the host page closes.
  setTimeout(() => chrome.offscreen.closeDocument().catch(() => {}), 400)
})
