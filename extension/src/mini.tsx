// The floating mini window on the page. Two shapes:
// - bubble: a small round button you can drag anywhere, with a count of new messages
// - open: a small card with the party code, chat and reactions
// It shows the party running in the offscreen document, so it works with the side panel closed.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createRoot } from 'react-dom/client'
import './fonts'
import '../../src/styles/app.css'
import './ext.css'
import { t } from '../../src/copy'
import { roomUrl } from '../../src/lib/links'
import { timecode } from '../../src/lib/time'
import { Chat } from '../../src/ui/Chat'
import { applyDesign } from '../../src/ui/design'
import { IconCheck, IconCopy } from '../../src/ui/Icons'
import { inkOn } from '../../src/ui/ink'
import { Mark } from '../../src/ui/Logo'
import { SecretCode } from '../../src/ui/Host'
import { ReactionBar, Reactions } from '../../src/ui/Reactions'
import { useSnapshot } from '../../src/ui/useParty'
import { MINI_PORT } from './bridge'
import { IconMinimize, IconPanel } from './icons'
import { Link, useLink } from './remote'

const WEB = (import.meta.env.VITE_CUEUP_WEB as string) || 'http://localhost:5173'
const link = new Link(MINI_PORT)
void link.open(false)

/** Drag the window by moving the pointer. The page moves the frame, we only report the distance. */
function useDrag(onTap?: () => void) {
  const last = useRef<{ x: number; y: number; moved: number } | null>(null)
  return {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest('button:not([data-drag])')) return
      e.currentTarget.setPointerCapture(e.pointerId)
      last.current = { x: e.screenX, y: e.screenY, moved: 0 }
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const l = last.current
      if (!l) return
      const dx = e.screenX - l.x
      const dy = e.screenY - l.y
      if (!dx && !dy) return
      l.x = e.screenX
      l.y = e.screenY
      l.moved += Math.abs(dx) + Math.abs(dy)
      parent.postMessage({ type: 'cueup:drag', dx, dy }, '*')
    },
    onPointerUp: () => {
      const l = last.current
      last.current = null
      if (!l) return
      if (l.moved > 4) parent.postMessage({ type: 'cueup:drag-end' }, '*')
      else onTap?.()
    },
  }
}

function Mini() {
  const st = useLink(link)
  const snap = useSnapshot(st.session ? link.party : null)
  const chats = snap ? snap.feed.filter((f) => f.type === 'chat' && f.from !== snap.selfId).length : 0
  const [seen, setSeen] = useState(chats)
  const open = st.mini === 'open'
  useEffect(() => {
    if (open) setSeen(chats)
  }, [open, chats])

  if (!st.session || !snap) return null
  if (!open) return <Bubble unread={Math.max(0, chats - seen)} live={snap.status === 'live'} />
  return <Card />
}

function Bubble({ unread, live }: { unread: number; live: boolean }) {
  const drag = useDrag(() => link.post({ t: 'mini', mode: 'open' }))
  return (
    <button type="button" data-drag className="mini-bubble" aria-label={t.ext.miniOpen} {...drag}>
      <Mark size={28} />
      {live && <span className="mini-live" aria-hidden="true" />}
      {unread > 0 && <span className="mini-badge">{unread > 9 ? '9+' : unread}</span>}
    </button>
  )
}

function Card() {
  const st = useLink(link)
  const snap = useSnapshot(link.party)!
  const s = st.session!
  const drag = useDrag()
  const [copied, setCopied] = useState(false)
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 500)
    return () => clearInterval(id)
  }, [])
  const url = roomUrl(WEB, s.code, { kind: 'page', url: s.url, host: s.host }, snap.host.fp)
  const label = snap.status === 'connecting' ? t.connecting : snap.status === 'alone' ? t.alone : t.inRoom(snap.members.length)

  return (
    <div className="mini">
      <header className="mini-head" {...drag}>
        <Mark size={22} />
        <SecretCode code={s.code} className="mini-code" />
        <div className="mini-actions">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={copied ? t.copied : t.copyLink}
            data-tip={copied ? t.copied : t.copyLink}
            data-tip-show={copied ? '' : undefined}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url)
                setCopied(true)
                setTimeout(() => setCopied(false), 1800)
              } catch {
                /* clipboard blocked */
              }
            }}
          >
            <span className="swap" key={String(copied)}>
              {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
            </span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={t.ext.openPanel}
            data-tip={t.ext.openPanel}
            onClick={() => {
              chrome.sidePanel.open({ windowId: s.windowId }).catch(() => {})
              link.post({ t: 'mini', mode: 'bubble' })
            }}
          >
            <IconPanel size={16} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={t.ext.minimize}
            data-tip={t.ext.minimize}
            onClick={() => link.post({ t: 'mini', mode: 'bubble' })}
          >
            <IconMinimize size={16} />
          </button>
        </div>
      </header>
      <div className="mini-body-inner">
        <div className={`mini-bar status status-${snap.status}`}>
          <span className="status-dot" aria-hidden="true" />
          <span className="swap" key={label}>
            {label}
          </span>
          <span className="mini-faces">
            {snap.members.map((m) => (
              <span key={m.id} className="avatar avatar-xs" style={{ background: m.color, color: inkOn(m.color) }} title={m.name}>
                {m.name.slice(0, 1).toUpperCase()}
              </span>
            ))}
          </span>
          <span className="timecode">{timecode(link.party.expected())}</span>
        </div>
        {st.flags.blocked && <p className="sp-notice sp-notice-strong">{t.ext.blocked}</p>}
        {!st.flags.hasVideo && <p className="sp-notice">{t.ext.waitingVideo}</p>}
        {snap.removed && <p className="sp-notice sp-notice-error">{snap.removed === 'banned' ? t.banned : t.kicked}</p>}
        <Chat compact party={link.party} snap={snap} />
        {snap.can.react && <ReactionBar party={link.party} />}
      </div>
      <Reactions party={link.party} />
    </div>
  )
}

applyDesign()
document.documentElement.lang = t.lang
document.documentElement.classList.add('in-mini')
createRoot(document.getElementById('root')!).render(<Mini />)
