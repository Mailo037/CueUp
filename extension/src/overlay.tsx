import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './fonts'
import '../../src/styles/app.css'
import './ext.css'
import { t } from '../../src/copy'
import { roomUrl } from '../../src/lib/links'
import { timecode } from '../../src/lib/time'
import { SyncController } from '../../src/player/controller'
import type { Party, Snapshot } from '../../src/sync/party'
import { Chat } from '../../src/ui/Chat'
import { applyDesign } from '../../src/ui/design'
import { IconCheck, IconCopy } from '../../src/ui/Icons'
import { Mark } from '../../src/ui/Logo'
import { ReactionBar } from '../../src/ui/Reactions'
import { useParty, useSnapshot } from '../../src/ui/useParty'
import { decodeParams } from './bridge'
import { PortPlayer } from './portPlayer'

const params = decodeParams(location.hash)

// Listen right away: the page sends the port on iframe load, which can happen before React mounts.
const portReady = new Promise<PortPlayer>((resolve) => {
  const on = (e: MessageEvent) => {
    if (e.source !== window.parent || e.data?.type !== 'cueup:port' || !e.ports[0]) return
    removeEventListener('message', on)
    resolve(new PortPlayer(e.ports[0]))
  }
  addEventListener('message', on)
})

function usePort(): PortPlayer | null {
  const [player, setPlayer] = useState<PortPlayer | null>(null)
  useEffect(() => {
    portReady.then(setPlayer)
  }, [])
  return player
}

function Overlay() {
  const p = params!
  const host = new URL(p.url).hostname.replace(/^www\./, '')
  const player = usePort()
  const [initial] = useState(() => ({ media: { kind: 'page' as const, url: p.url, host }, start: 0 }))
  const { party, failed } = useParty(p.code, { name: p.name, color: p.color }, initial)
  const snap = useSnapshot(party)
  const [blocked, setBlocked] = useState(false)
  const [hasVideo, setHasVideo] = useState(true)
  const [min, setMin] = useState(false)
  const ctl = useRef<SyncController | null>(null)

  useEffect(() => {
    if (!party || !player) return
    player.onPresence = setHasVideo
    const c = new SyncController(party, player, { tolerance: 0.6, onBlocked: setBlocked })
    ctl.current = c
    return () => c.destroy()
  }, [party, player])

  const toggle = () => {
    setMin((m) => !m)
    player?.minimize(!min)
  }
  const leave = () => {
    party?.leave()
    player?.close()
  }

  const link = roomUrl(p.web, p.code, { kind: 'page', url: p.url, host })

  return (
    <div className={min ? 'ov ov-min' : 'ov'}>
      <header className="ov-head">
        <Mark size={24} />
        <div className="ticket ticket-sm" aria-label={`${t.code} ${p.code}`}>
          <span className="ticket-code">{p.code}</span>
        </div>
        {snap && <StatusDot snap={snap} />}
        <div className="ov-actions">
          <CopyButton text={link} />
          <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={min ? t.ext.expand : t.ext.minimize} onClick={toggle}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              {min ? <path d="m6 15 6-6 6 6" /> : <path d="m6 9 6 6 6-6" />}
            </svg>
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={leave}>
            {t.leave}
          </button>
        </div>
      </header>
      {!min && (
        <div className="ov-body">
          {failed && <p className="note note-error">{t.connectFailed}</p>}
          {!hasVideo && <p className="ov-note">{t.ext.waitingVideo}</p>}
          {blocked && (
            <div className="ov-note ov-blocked">
              <p>{t.blocked}</p>
              <button className="btn btn-primary btn-sm" type="button" onClick={() => ctl.current?.unblock()}>
                {t.watchNow}
              </button>
            </div>
          )}
          {party && snap ? <Body party={party} snap={snap} /> : <p className="loading">{t.connecting}</p>}
        </div>
      )}
    </div>
  )
}

function StatusDot({ snap }: { snap: Snapshot }) {
  const label = snap.status === 'connecting' ? t.connecting : snap.status === 'alone' ? t.alone : t.inRoom(snap.members.length)
  return (
    <span className={`status status-${snap.status}`} title={label}>
      <span className="status-dot" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  )
}

function Body({ party, snap }: { party: Party; snap: Snapshot }) {
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 500)
    return () => clearInterval(id)
  }, [])
  const label = snap.status === 'connecting' ? t.connecting : snap.status === 'alone' ? t.alone : t.inRoom(snap.members.length)
  return (
    <>
      <div className="ov-row">
        <span className="ov-faces">
          {snap.members.map((m) => (
            <span key={m.id} className="avatar avatar-sm" style={{ background: m.color }} title={m.name}>
              {m.name.slice(0, 1).toUpperCase()}
            </span>
          ))}
        </span>
        <span className="ov-label">{label}</span>
        <span className="timecode">{timecode(party.expected())}</span>
      </div>
      {snap.members.length === 1 && snap.status !== 'connecting' && <p className="ov-note">{t.inviteBody}</p>}
      <Chat party={party} feed={snap.feed} selfId={snap.selfId} />
      <ReactionBar party={party} />
    </>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm btn-icon"
      aria-label={copied ? t.copied : t.copyLink}
      title={copied ? t.copied : t.copyLink}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        } catch {
          prompt(t.copyLink, text)
        }
      }}
    >
      {copied ? <IconCheck size={15} /> : <IconCopy size={15} />}
    </button>
  )
}

applyDesign()
document.documentElement.lang = t.lang
document.documentElement.classList.add('in-overlay')
if (params) createRoot(document.getElementById('root')!).render(<Overlay />)
