// Background worker.
// - clicking the CueUp icon opens the side panel
// - puts CueUp into the party's tab: after it reloads, for the next episode, into players in frames
// - ends the party host when you leave
import type { FromWorker, Session, ToWorker } from './bridge'

const openOnClick = () => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})
chrome.runtime.onInstalled.addListener(openOnClick)
chrome.runtime.onStartup.addListener(openOnClick)
openOnClick()

const current = async (): Promise<Session | null> => ((await chrome.storage.session.get('party')).party as Session) ?? null
const tell = (m: FromWorker) => chrome.runtime.sendMessage(m).catch(() => {})

/** The script checks by itself whether it is already there, so asking twice does no harm. */
async function inject(tabId: number) {
  const files = ['content.js']
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files })
  } catch {
    // One frame we may not enter must not keep us out of the page itself.
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files })
    } catch {
      const url = (await chrome.tabs.get(tabId).catch(() => null))?.url
      if (url && /^https?:/.test(url)) tell({ t: 'cueup:locked', tabId, origin: new URL(url).origin })
    }
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  // The title comes long before the last picture has loaded.
  if (info.status !== 'complete' && !info.title) return
  if ((await current())?.tabId === tabId) void inject(tabId)
})

chrome.permissions.onAdded.addListener(async () => {
  const s = await current()
  if (s) void inject(s.tabId)
})

chrome.tabs.onRemoved.addListener(async (tabId) => {
  if ((await current())?.tabId === tabId) tell({ t: 'cueup:tab-gone', tabId })
})

chrome.tabs.onAttached.addListener(async (tabId, info) => {
  const s = await current()
  if (s?.tabId !== tabId) return
  await chrome.storage.session.set({ party: { ...s, windowId: info.newWindowId } })
  tell({ t: 'cueup:tab-moved', tabId, windowId: info.newWindowId })
})

chrome.runtime.onMessage.addListener((m: ToWorker, sender) => {
  if (m?.t === 'cueup:inject') {
    const tabId = m.tabId ?? sender.tab?.id
    if (tabId !== undefined) void current().then((s) => (s?.tabId === tabId ? inject(tabId) : undefined))
  } else if (m?.t === 'cueup:end') {
    chrome.storage.session.remove('party').catch(() => {})
    // Give the party a moment to say goodbye before the host page closes.
    setTimeout(() => chrome.offscreen.closeDocument().catch(() => {}), 400)
  }
})
