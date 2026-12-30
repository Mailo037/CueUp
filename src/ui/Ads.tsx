import { useRef } from 'react'
import { t } from '../copy'
import type { Member, PartyLike, Snapshot } from '../sync/party'
import { usePresence } from './motion'

/** Who the party is waiting for, in one sentence. Null while nobody has an ad. */
export function adText(snap: Snapshot): string | null {
  if (!snap.held) return null
  if (snap.ads.some((a) => a.self)) return t.ads.self
  return snap.ads.length > 1 ? t.ads.many(snap.ads.length) : t.ads.one(snap.ads[0]?.name ?? '?')
}

/**
 * Over the video while everyone waits for someone's ad. Whoever has the ad doesn't get it there:
 * it would sit on top of the ad and its skip button. Unless nobody without an ad may say
 * "don't wait".
 */
export function AdBanner({
  party,
  snap,
  own = false,
  className = 'screen-banner',
}: {
  party: PartyLike
  snap: Snapshot
  /** Not over the video, so it can also be about your own ad. */
  own?: boolean
  className?: string
}) {
  const adOf = (id: string) => snap.ads.some((a) => a.id === id)
  const may = (m: Member) => !snap.policy || m.host || (snap.policy.allow.control && !m.deny.includes('control'))
  const upToMe = snap.can.control && snap.members.length > 1 && !snap.members.some((m) => !adOf(m.id) && may(m))
  const text = !own && !upToMe && adOf(snap.selfId) ? null : adText(snap)
  const last = useRef(text)
  if (text) last.current = text
  const pop = usePresence(text !== null, 200)
  if (!pop.mounted) return null
  return (
    <div className={className} role="status" data-leaving={pop.leaving ? '' : undefined}>
      <p>{text ?? last.current}</p>
      {snap.can.control && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => party.dontWait()}>
          {t.ads.skip}
        </button>
      )}
    </div>
  )
}
