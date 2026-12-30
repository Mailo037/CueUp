import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Parsed } from '../lib/media'
import { deviceId } from '../lib/device'
import { becomeHost, hostIdentity, hostTrust } from '../lib/hostkey'
import { Party, type PartyLike, type Snapshot } from '../sync/party'
import { openTransport } from '../sync/transport'

export type Me = { name: string; color: string }

/**
 * Join a room once we know who you are. Leaves the room on unmount.
 * `host.link`: host key id from the party link. `host.create`: you just started this party.
 */
export function useParty(code: string, me: Me | null, initial: Parsed | null, host: { link: string | null; create: boolean }) {
  const [party, setParty] = useState<Party | null>(null)
  const [failed, setFailed] = useState(false)
  const ready = me !== null

  useEffect(() => {
    if (!ready || !me) return
    let alive = true
    let p: Party | null = null
    setFailed(false)
    ;(async () => {
      if (host.create) await becomeHost(code)
      const identity = await hostIdentity(code)
      const tr = await openTransport(code)
      if (!alive) return tr.leave()
      p = new Party(tr, {
        name: me.name,
        color: me.color,
        media: initial?.media ?? null,
        start: initial?.start ?? 0,
        device: deviceId(),
        room: code,
        host: identity,
        trust: hostTrust(code, host.link),
        started: host.create,
      })
      setParty(p)
    })().catch(() => alive && setFailed(true))
    return () => {
      alive = false
      p?.leave()
      setParty(null)
    }
    // Joining again on every name change would drop the connection; names go through party.setName.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, ready])

  return { party, failed }
}

const empty = () => () => {}
export function useSnapshot(party: PartyLike | null): Snapshot | null {
  return useSyncExternalStore(party ? party.subscribe : empty, party ? party.getSnapshot : () => null)
}
