// The CueUp side panel. Opens next to the page when you click the CueUp icon.
// Before a party: shows what you can do on the current tab.
// During a party: code, people, chat and reactions. The party itself runs in the
// offscreen document, so closing the panel doesn't end it.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import './fonts'
import '../../src/styles/app.css'
import './ext.css'
import { t } from '../../src/copy'
import { codeFromText, newCode } from '../../src/lib/code'
import { newRoomPath, roomUrl } from '../../src/lib/links'
import { youTubeId, type Media } from '../../src/lib/media'
import { KEYS, load, save } from '../../src/lib/storage'
import { timecode } from '../../src/lib/time'
import { COLORS, type PartyLike, type Snapshot } from '../../src/sync/party'
import { Chat } from '../../src/ui/Chat'
import { applyDesign } from '../../src/ui/design'
import { DesignPicker } from '../../src/ui/DesignPicker'
import { DeniedToast, HostSettings, SecretCode } from '../../src/ui/Host'
import { IconCheck, IconCopy, IconLeave } from '../../src/ui/Icons'
import { Mark } from '../../src/ui/Logo'
import { People } from '../../src/ui/People'
import { ReactionBar } from '../../src/ui/Reactions'
import { useSnapshot, type Me } from '../../src/ui/useParty'
import { PANEL_PORT, type Session } from './bridge'
import { IconFloat } from './icons'
import { endParty, Link, useLink } from './remote'

const WEB = (import.meta.env.VITE_CUEUP_WEB as string) || 'http://localhost:5173'
// `?tab=123` pins the panel to one tab instead of following the active one (used by tests).
const PINNED = Number(new URLSearchParams(location.search).get('tab')) || null

type TabInfo = { id: number; windowId: number; url: string; host: string; title: string; icon?: string }
type Mode =
  | { kind: 'loading' }
  | { kind: 'restricted' }
  | { kind: 'join'; code: string }
  | { kind: 'youtube'; media: Media }
  | { kind: 'page' }
  | { kind: 'novideo' }

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function myColor(): string {
  let c = load(KEYS.color)
  if (!c || !COLORS.includes(c)) {
    c = COLORS[Math.floor(Math.random() * COLORS.length)]
    save(KEYS.color, c)
  }
  return c
}

const toInfo = (tab: chrome.tabs.Tab | undefined): TabInfo | null =>
  tab?.id != null && tab.url
    ? { id: tab.id, windowId: tab.windowId, url: tab.url, host: hostOf(tab.url), title: tab.title ?? '', icon: tab.favIconUrl }
    : null

/** The tab the panel is looking at. Follows tab switches and page loads. */
function useCurrentTab(): TabInfo | null {
  const [tab, setTab] = useState<TabInfo | null>(null)
  useEffect(() => {
    const refresh = async () => {
      if (PINNED) return setTab(toInfo(await chrome.tabs.get(PINNED).catch(() => undefined)))
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true })
      setTab(toInfo(active))
    }
    refresh()
    const onUpdated = (_id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (info.url || info.status === 'complete') refresh()
    }
    chrome.tabs.onActivated.addListener(refresh)
    chrome.tabs.onUpdated.addListener(onUpdated)
    return () => {
      chrome.tabs.onActivated.removeListener(refresh)
      chrome.tabs.onUpdated.removeListener(onUpdated)
    }
  }, [])
  return tab
}

async function detect(tab: TabInfo): Promise<Mode> {
  const { url } = tab
  if (!/^https?:/.test(url) || /chromewebstore\.google\.com|chrome\.google\.com\/webstore/.test(url)) return { kind: 'restricted' }
  const hash = url.match(/[#&]cueup=([A-Za-z0-9]{6})/)
  const code = hash && codeFromText(hash[1])
  if (code) return { kind: 'join', code }
  const id = youTubeId(new URL(url))
  if (id) return { kind: 'youtube', media: { kind: 'youtube', id, url: `https://www.youtube.com/watch?v=${id}` } }
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => document.querySelectorAll('video').length })
    return res?.result ? { kind: 'page' } : { kind: 'novideo' }
  } catch {
    // No access yet. We'll ask when you start.
    return { kind: 'page' }
  }
}

const inject = (tabId: number) => chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] })

const link = new Link(PANEL_PORT)
link.open(false).then((ok) => {
  if (ok) void tellWindow()
})
async function tellWindow() {
  const win = await chrome.windows.getCurrent().catch(() => null)
  if (win?.id != null) link.post({ t: 'panel', windowId: win.id })
}

function App() {
  const tab = useCurrentTab()
  const st = useLink(link)
  if (!st.ready) return null
  return st.session ? <PartyView session={st.session} current={tab} /> : <Start tab={tab} />
}

// ---------------------------------------------------------------- before a party

function Start({ tab }: { tab: TabInfo | null }) {
  const [mode, setMode] = useState<Mode>({ kind: 'loading' })
  const [name, setName] = useState(() => load(KEYS.name) ?? '')
  const [nameError, setNameError] = useState(false)
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const check = useCallback(() => {
    if (!tab) return
    setMode({ kind: 'loading' })
    detect(tab).then(setMode)
  }, [tab])
  useEffect(() => {
    setError(null)
    check()
  }, [check])

  const me = (): Me | null => {
    const n = name.replace(/\s+/g, ' ').trim().slice(0, 24)
    if (!n) {
      setNameError(true)
      document.getElementById('sp-name')?.focus()
      return null
    }
    save(KEYS.name, n)
    return { name: n, color: myColor() }
  }

  const begin = async (roomCode: string, create = false) => {
    const who = me()
    if (!who || !tab || busy) return
    setBusy(true)
    setError(null)
    // Ask once per site, so the panel can follow the video after reloads and new episodes.
    await chrome.permissions.request({ origins: [new URL(tab.url).origin + '/*'] }).catch(() => false)
    const session: Session = {
      code: roomCode,
      tabId: tab.id,
      windowId: tab.windowId,
      url: tab.url.split('#')[0],
      host: tab.host,
      me: who,
      create,
    }
    try {
      // The party runs in a hidden extension page, so it survives closing this panel.
      await link.open(true)
      await tellWindow()
      link.post({ t: 'start', session })
      await chrome.storage.session.set({ party: session })
      await inject(tab.id)
    } catch {
      endParty(link)
      setError(t.ext.needAccess)
    } finally {
      setBusy(false)
    }
  }

  const startYouTube = async (media: Media) => {
    if (!tab) return
    let start = 0
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          const v = document.querySelector('video')
          if (!v) return 0
          v.pause()
          return v.currentTime
        },
      })
      start = Number(res?.result) || 0
    } catch {
      /* start from the beginning */
    }
    await chrome.tabs.create({ url: WEB + newRoomPath({ media, start }), index: (await chrome.tabs.get(tab.id)).index + 1 })
  }

  const joinCode = (e: FormEvent) => {
    e.preventDefault()
    const c = codeFromText(code)
    if (!c) return setCodeError(true)
    void begin(c)
  }

  const canAct = mode.kind === 'join' || mode.kind === 'page' || mode.kind === 'youtube'

  return (
    <div className="sp">
      <header className="sp-head">
        <span className="logo">
          <Mark size={26} />
          <span className="logo-word">CueUp</span>
        </span>
        <DesignPicker />
      </header>

      <main className="sp-main sp-start">
        <h1 className="display sp-title">{t.ext.title}</h1>
        {tab && (
          <p className="sp-site">
            {tab.icon ? <img src={tab.icon} alt="" width={16} height={16} /> : <span className="sp-site-dot" />}
            <span>{tab.host || tab.title}</span>
          </p>
        )}

        {canAct && (
          <div className="sp-field">
            <label htmlFor="sp-name" className="label">
              {t.gateLabel}
            </label>
            <input
              id="sp-name"
              className="input"
              maxLength={24}
              autoComplete="nickname"
              placeholder={t.gatePlaceholder}
              value={name}
              aria-invalid={nameError}
              onChange={(e) => {
                setName(e.target.value)
                setNameError(false)
              }}
            />
            {nameError && <p className="note note-error">{t.ext.nameFirst}</p>}
          </div>
        )}

        {mode.kind === 'loading' && <p className="loading">{t.connecting}</p>}
        {mode.kind === 'restricted' && <p className="sp-msg">{t.ext.restricted}</p>}
        {mode.kind === 'novideo' && (
          <div className="sp-actions">
            <p className="sp-msg">{t.ext.noVideo}</p>
            <button className="btn btn-secondary btn-block" type="button" onClick={check}>
              {t.ext.checkAgain}
            </button>
          </div>
        )}

        {mode.kind === 'join' && (
          <div className="sp-actions">
            <button className="btn btn-primary btn-block" type="button" disabled={busy} onClick={() => begin(mode.code)}>
              {t.ext.joinFound(mode.code)}
            </button>
            <p className="note">{t.ext.pageHint}</p>
          </div>
        )}

        {mode.kind === 'youtube' && (
          <div className="sp-actions">
            <button className="btn btn-primary btn-block" type="button" onClick={() => startYouTube(mode.media)}>
              {t.ext.startYouTube}
            </button>
            <p className="note">{t.ext.ytHint}</p>
            <button className="btn btn-secondary btn-block" type="button" disabled={busy} onClick={() => begin(newCode(), true)}>
              {t.ext.startHereYouTube}
            </button>
            <p className="note">{t.ext.pageHint}</p>
          </div>
        )}

        {mode.kind === 'page' && (
          <div className="sp-actions">
            <button className="btn btn-primary btn-block" type="button" disabled={busy} onClick={() => begin(newCode(), true)}>
              {t.ext.startHere}
            </button>
            <p className="note">{t.ext.pageHint}</p>
          </div>
        )}

        {error && (
          <p className="sp-notice sp-notice-error" role="alert">
            {error}
          </p>
        )}

        {canAct && (
          <form className="sp-join" onSubmit={joinCode} noValidate>
            <span className="sp-or">{t.or}</span>
            <label htmlFor="sp-code" className="label">
              {t.ext.joinWithCode}
            </label>
            <div className="field-row">
              <input
                id="sp-code"
                className="input input-code"
                autoComplete="off"
                spellCheck={false}
                placeholder={t.codePlaceholder}
                value={code}
                aria-invalid={codeError}
                onChange={(e) => {
                  setCode(e.target.value)
                  setCodeError(false)
                }}
              />
              <button className="btn btn-secondary" type="submit" disabled={busy}>
                {t.join}
              </button>
            </div>
            {codeError && <p className="note note-error">{t.badCode}</p>}
          </form>
        )}
      </main>

      <footer className="sp-foot">
        <a href={WEB} target="_blank" rel="noopener noreferrer">
          {t.ext.openApp}
        </a>
      </footer>
    </div>
  )
}

// ---------------------------------------------------------------- during a party

function PartyView({ session, current }: { session: Session; current: TabInfo | null }) {
  const st = useLink(link)
  const snap = useSnapshot(link.party)
  const { flags } = st
  const elsewhere = !flags.tabGone && current && current.id !== session.tabId && !PINNED
  const url = roomUrl(WEB, session.code, { kind: 'page', url: session.url, host: session.host }, snap?.host.fp)

  return (
    <div className="sp">
      <header className="sp-head">
        <Mark size={26} />
        <div className="ticket">
          <SecretCode code={session.code} />
        </div>
        <div className="sp-head-end">
          <CopyLink text={url} />
          {snap?.host.me && <HostSettings party={link.party} snap={snap} />}
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={t.ext.miniWindow}
            data-tip={t.ext.miniWindow}
            onClick={() => {
              link.post({ t: 'mini', mode: 'open' })
              window.close()
            }}
          >
            <IconFloat />
          </button>
          <button type="button" className="btn btn-ghost btn-icon" aria-label={t.leave} data-tip={t.leave} onClick={() => endParty(link)}>
            <IconLeave />
          </button>
        </div>
      </header>

      <main className="sp-main sp-party">
        {snap && <LiveBar party={link.party} snap={snap} />}

        {flags.failed && <p className="sp-notice sp-notice-error">{t.connectFailed}</p>}
        {snap?.removed && (
          <div className="sp-notice sp-notice-error">
            <p>{snap.removed === 'banned' ? t.banned : t.kicked}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => endParty(link)}>
              {t.leave}
            </button>
          </div>
        )}
        {snap && <DeniedToast denied={snap.denied} />}
        {elsewhere && (
          <div className="sp-notice">
            <p>{t.ext.otherTab(session.host)}</p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                chrome.tabs.update(session.tabId, { active: true })
                chrome.windows.update(session.windowId, { focused: true })
              }}
            >
              {t.ext.toTab}
            </button>
          </div>
        )}
        {flags.tabGone && <p className="sp-notice">{t.ext.tabGone}</p>}
        {!flags.tabGone && !flags.hasVideo && <p className="sp-notice">{t.ext.waitingVideo}</p>}
        {flags.blocked && <p className="sp-notice sp-notice-strong">{t.ext.blocked}</p>}
        {snap && snap.members.length === 1 && snap.status !== 'connecting' && (
          <div className="sp-notice sp-invite">
            <p>{t.inviteBody}</p>
            <code className="sp-link">{url}</code>
          </div>
        )}

        {snap ? (
          <>
            <People
              party={link.party}
              members={snap.members}
              policy={snap.policy}
              isHost={snap.host.me}
              onRename={(n) => save(KEYS.name, n)}
            />
            <Chat party={link.party} snap={snap} />
            {snap.can.react && <ReactionBar party={link.party} />}
          </>
        ) : (
          <p className="loading">{t.connecting}</p>
        )}
      </main>

      <footer className="sp-foot sp-foot-party">
        <p>{t.ext.keepsRunning}</p>
        <label className="check">
          <input
            type="checkbox"
            checked={st.mini !== 'off'}
            onChange={(e) => link.post({ t: 'mini', mode: e.target.checked ? 'bubble' : 'off' })}
          />
          <span>{t.ext.miniToggle}</span>
        </label>
      </footer>
    </div>
  )
}

function LiveBar({ party, snap }: { party: PartyLike; snap: Snapshot }) {
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 500)
    return () => clearInterval(id)
  }, [])
  const label = snap.status === 'connecting' ? t.connecting : snap.status === 'alone' ? t.alone : t.inRoom(snap.members.length)
  return (
    <div className={`status status-${snap.status} sp-live`}>
      <span className="status-dot" aria-hidden="true" />
      <span className="status-label swap" key={label}>
        {label}
      </span>
      <span className="timecode">{timecode(party.expected())}</span>
    </div>
  )
}

function CopyLink({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="btn btn-ghost btn-icon"
      aria-label={copied ? t.copied : t.copyLink}
      data-tip={copied ? t.copied : t.copyLink}
      data-tip-show={copied ? '' : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1800)
        } catch {
          /* clipboard blocked: the link is also shown in the panel */
        }
      }}
    >
      <span className="swap" key={String(copied)}>
        {copied ? <IconCheck /> : <IconCopy />}
      </span>
    </button>
  )
}

applyDesign()
document.documentElement.lang = t.lang
createRoot(document.getElementById('root')!).render(<App />)
