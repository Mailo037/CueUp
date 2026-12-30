// The floating mini window on the page. Three shapes:
// - bubble: a small round button you can drag anywhere, with a count of new messages
// - note: the bubble has something to say, like why your video stopped, or that the party moved on
// - open: a small card with the party code, chat and reactions
// It shows the party running in the offscreen document, so it works with the side panel closed.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './fonts'
import '../../src/styles/app.css'
import './ext.css'
import { t } from '../../src/copy'
import { timecode } from '../../src/lib/time'
import type { Snapshot } from '../../src/sync/party'
import { AdBanner } from '../../src/ui/Ads'
import { Chat } from '../../src/ui/Chat'
import { applyDesign } from '../../src/ui/design'
import { IconChat, IconCheck, IconCopy } from '../../src/ui/Icons'
import { inkOn } from '../../src/ui/ink'
import { Mark } from '../../src/ui/Logo'
import { SecretCode } from '../../src/ui/Host'
import { ReactionBar, Reactions } from '../../src/ui/Reactions'
import { statusKind, statusLabel } from '../../src/ui/status'
import { useSnapshot } from '../../src/ui/useParty'
import { MINI_PORT, type Flags, type Session } from './bridge'
import { IconMinimize, IconPanel } from './icons'
import { Away, partyLink } from './notices'
import { Link, useLink } from './remote'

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
  const open = st.mini === 'open'
  const heard = snap?.heard ?? 0
  useEffect(() => {
    if (open) link.markRead(heard)
  }, [open, heard])

  if (!st.session || !snap) return null
  if (open) return <Card />
  const note = noteFor(st.session, snap, st.flags)
  if (note) return <Note>{note}</Note>
  return <Bubble unread={Math.max(0, heard - st.read)} live={snap.status === 'live'} />
}

/** What you should know although only the bubble is there. */
function noteFor(session: Session, snap: Snapshot, flags: Flags): ReactNode {
  if (snap.removed) return <p className="sp-notice sp-notice-error">{snap.removed === 'banned' ? t.banned : t.kicked}</p>
  if (flags.blocked) return <p className="sp-notice sp-notice-strong">{t.ext.blocked}</p>
  if (flags.away) return <Away link={link} session={session} snap={snap} flags={flags} />
  // Not to whoever has the ad: it would only get in the way of the skip button.
  if (snap.held && !snap.ads.some((a) => a.self)) return <AdBanner party={link.party} snap={snap} className="sp-notice sp-notice-strong" />
  return null
}

const noteHeight = (h: number) => parent.postMessage({ type: 'cueup:note', h }, '*')

function Note({ children }: { children: ReactNode }) {
  const drag = useDrag()
  const ref = useRef<HTMLDivElement>(null)
  // Only the page can make our frame bigger. Tell it how much room the text needs.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => noteHeight(el.offsetHeight))
    ro.observe(el)
    return () => {
      ro.disconnect()
      noteHeight(0)
    }
  }, [])
  return (
    <div className="mini mini-note" ref={ref}>
      <header className="mini-head" {...drag}>
        <Mark size={22} />
        <span className="mini-name">CueUp</span>
        <div className="mini-actions">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={t.ext.miniOpen}
            data-tip={t.ext.miniOpen}
            onClick={() => link.post({ t: 'mini', mode: 'open' })}
          >
            <IconChat size={16} />
          </button>
        </div>
      </header>
      {children}
    </div>
  )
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
  const url = partyLink(s, snap)
  const label = statusLabel(snap)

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
        <div className={`mini-bar status status-${statusKind(snap)}`}>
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
        {snap.removed ? (
          <p className="sp-notice sp-notice-error">{snap.removed === 'banned' ? t.banned : t.kicked}</p>
        ) : (
          <>
            <Away link={link} session={s} snap={snap} flags={st.flags} />
            {!st.flags.hasVideo && !st.flags.away && <p className="sp-notice">{t.ext.waitingVideo}</p>}
          </>
        )}
        <AdBanner party={link.party} snap={snap} className="sp-notice sp-notice-strong" />
        <Chat compact party={link.party} snap={snap} draft={{ text: link.draft, save: link.saveDraft }} />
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
