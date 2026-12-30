// What can go wrong between the party and the tab, each with the button that fixes it.
// The side panel shows all of it, the mini window the parts that matter on the page.
import { useEffect, useState, type ReactNode } from 'react'
import { t } from '../../src/copy'
import { roomUrl } from '../../src/lib/links'
import type { Media } from '../../src/lib/media'
import type { Snapshot } from '../../src/sync/party'
import type { Flags, Session } from './bridge'
import { hostOf } from './page'
import { askAccess, injectAgain, lacking, type Link } from './remote'

export const WEB = (import.meta.env.VITE_CUEUP_WEB as string) || 'http://localhost:5173'

/** The link for friends. Always with the video the party watches now. */
export const partyLink = (s: Session, snap: Snapshot | null) =>
  roomUrl(WEB, s.code, snap?.state.media ?? { kind: 'page', url: s.url, host: s.host }, snap?.host.fp ?? s.fp)

function Button({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="btn btn-secondary btn-sm" onClick={onClick}>
      {children}
    </button>
  )
}

const onWebsite = (m: Media): m is Extract<Media, { kind: 'page' | 'youtube' }> => m.kind === 'page' || m.kind === 'youtube'

/** The party moved on to another page. */
export function Away({ link, session, snap, flags }: { link: Link; session: Session; snap: Snapshot; flags: Flags }) {
  const media = snap.state.media
  if (!flags.away || !media) return null
  return (
    <div className="sp-notice sp-notice-strong" role="status">
      <p>{onWebsite(media) ? t.ext.away(hostOf(media.url)) : t.ext.awayWeb}</p>
      <div className="sp-notice-actions">
        {onWebsite(media) ? (
          <Button
            onClick={async () => {
              await askAccess([new URL(media.url).origin])
              await chrome.tabs.update(session.tabId, { url: media.url })
            }}
          >
            {t.ext.comeAlong}
          </Button>
        ) : (
          <Button onClick={() => void chrome.tabs.create({ url: partyLink(session, snap) })}>{t.ext.openWeb}</Button>
        )}
        {flags.hasVideo && <Button onClick={() => link.post({ t: 'here' })}>{t.ext.takeThis}</Button>}
      </div>
    </div>
  )
}

/** Chrome lets us into a website only after you said yes. That can be missing, or be taken back. */
export function Access({ session, flags }: { session: Session; flags: Flags }) {
  const [frames, setFrames] = useState<string[]>([])
  const key = flags.frames.join(' ')
  useEffect(() => {
    let alive = true
    void lacking(key ? key.split(' ') : []).then((f) => alive && setFrames(f))
    return () => {
      alive = false
    }
  }, [key])
  const origin = flags.noAccess
  if (flags.tabGone || (!origin && !frames.length)) return null
  const all = [...(origin ? [origin] : []), ...frames]
  return (
    <div className="sp-notice sp-notice-strong" role="status">
      <p>{origin ? t.ext.lostAccess(hostOf(origin)) : t.ext.frameAccess(hostOf(frames[0]))}</p>
      <Button
        onClick={async () => {
          if (!(await askAccess(all))) return
          setFrames([])
          void injectAgain(session.tabId)
        }}
      >
        {t.ext.allowAccess}
      </Button>
    </div>
  )
}
