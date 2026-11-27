import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import './fonts'
import '../../src/styles/app.css'
import './ext.css'
import { t } from '../../src/copy'
import { codeFromText, newCode } from '../../src/lib/code'
import { roomPath } from '../../src/lib/links'
import { youTubeId, type Media } from '../../src/lib/media'
import { KEYS, load, save } from '../../src/lib/storage'
import { COLORS } from '../../src/sync/party'
import { applyDesign } from '../../src/ui/design'
import { DesignPicker } from '../../src/ui/DesignPicker'
import { Mark } from '../../src/ui/Logo'
import type { OverlayParams } from './bridge'

const WEB = (import.meta.env.VITE_CUEUP_WEB as string) || 'http://localhost:5173'

type Mode =
  | { kind: 'loading' }
  | { kind: 'restricted' }
  | { kind: 'join'; code: string }
  | { kind: 'youtube'; media: Media }
  | { kind: 'page' }
  | { kind: 'novideo' }

function myColor(): string {
  let c = load(KEYS.color)
  if (!c || !COLORS.includes(c)) {
    c = COLORS[Math.floor(Math.random() * COLORS.length)]
    save(KEYS.color, c)
  }
  return c
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  return tab
}

async function detect(tab: chrome.tabs.Tab): Promise<Mode> {
  const url = tab.url ?? ''
  if (!/^https?:/.test(url) || /chromewebstore\.google\.com|chrome\.google\.com\/webstore/.test(url)) return { kind: 'restricted' }
  const hash = url.match(/[#&]cueup=([A-Za-z0-9]{6})/)
  const code = hash && codeFromText(hash[1])
  if (code) return { kind: 'join', code }
  const id = youTubeId(new URL(url))
  if (id) return { kind: 'youtube', media: { kind: 'youtube', id, url: `https://www.youtube.com/watch?v=${id}` } }
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id! },
      func: () => document.querySelectorAll('video').length,
    })
    return res?.result ? { kind: 'page' } : { kind: 'novideo' }
  } catch {
    return { kind: 'restricted' }
  }
}

function Popup() {
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null)
  const [mode, setMode] = useState<Mode>({ kind: 'loading' })
  const [name, setName] = useState(() => load(KEYS.name) ?? '')
  const [nameError, setNameError] = useState(false)
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState(false)

  useEffect(() => {
    activeTab()
      .then(async (tb) => {
        setTab(tb)
        setMode(await detect(tb))
      })
      .catch(() => setMode({ kind: 'restricted' }))
  }, [])

  const me = () => {
    const n = name.replace(/\s+/g, ' ').trim().slice(0, 24)
    if (!n) {
      setNameError(true)
      document.getElementById('ext-name')?.focus()
      return null
    }
    save(KEYS.name, n)
    return { name: n, color: myColor() }
  }

  const startOnPage = async (roomCode: string) => {
    const who = me()
    if (!who || !tab?.id || !tab.url) return
    const params: OverlayParams = { code: roomCode, name: who.name, color: who.color, url: tab.url.split('#')[0], web: WEB }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (p: OverlayParams) => {
        ;(window as Window & { __cueup?: OverlayParams }).__cueup = p
      },
      args: [params],
    })
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] })
    window.close()
  }

  const startYouTube = async (media: Media) => {
    if (!tab?.id) return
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
    await chrome.tabs.create({ url: WEB + roomPath(newCode(), media, start) })
    window.close()
  }

  const joinCode = (e: FormEvent) => {
    e.preventDefault()
    const c = codeFromText(code)
    if (!c) return setCodeError(true)
    void startOnPage(c)
  }

  const needsName = mode.kind === 'join' || mode.kind === 'page' || mode.kind === 'youtube'

  return (
    <div className="popup">
      <header className="popup-head">
        <span className="logo">
          <Mark size={26} />
          <span className="logo-word">CueUp</span>
        </span>
        <DesignPicker />
      </header>

      {needsName && (
        <div className="popup-field">
          <label htmlFor="ext-name" className="label">
            {t.gateLabel}
          </label>
          <input
            id="ext-name"
            className="input"
            maxLength={24}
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

      {mode.kind === 'loading' && <p className="note">{t.connecting}</p>}
      {mode.kind === 'restricted' && <p className="popup-msg">{t.ext.restricted}</p>}
      {mode.kind === 'novideo' && <p className="popup-msg">{t.ext.noVideo}</p>}

      {mode.kind === 'join' && (
        <button className="btn btn-primary btn-block" type="button" onClick={() => startOnPage(mode.code)}>
          {t.ext.joinFound(mode.code)}
        </button>
      )}

      {mode.kind === 'youtube' && (
        <div className="popup-actions">
          <button className="btn btn-primary btn-block" type="button" onClick={() => startYouTube(mode.media)}>
            {t.ext.startYouTube}
          </button>
          <p className="note">{t.ext.ytHint}</p>
          <button className="btn btn-secondary btn-block" type="button" onClick={() => startOnPage(newCode())}>
            {t.ext.startHereYouTube}
          </button>
          <p className="note">{t.ext.pageHint}</p>
        </div>
      )}

      {mode.kind === 'page' && (
        <div className="popup-actions">
          <button className="btn btn-primary btn-block" type="button" onClick={() => startOnPage(newCode())}>
            {t.ext.startHere}
          </button>
          <p className="note">{t.ext.pageHint}</p>
        </div>
      )}

      {(mode.kind === 'page' || mode.kind === 'youtube' || mode.kind === 'novideo') && (
        <form className="popup-join" onSubmit={joinCode} noValidate>
          <label htmlFor="ext-code" className="label">
            {t.ext.joinWithCode}
          </label>
          <div className="field-row">
            <input
              id="ext-code"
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
            <button className="btn btn-secondary" type="submit" disabled={mode.kind === 'novideo'}>
              {t.join}
            </button>
          </div>
          {codeError && <p className="note note-error">{t.badCode}</p>}
        </form>
      )}

      <a className="popup-link" href={WEB} target="_blank" rel="noopener noreferrer">
        {t.ext.openApp}
      </a>
    </div>
  )
}

applyDesign()
document.documentElement.lang = t.lang
document.documentElement.classList.add('in-popup')
createRoot(document.getElementById('root')!).render(<Popup />)
