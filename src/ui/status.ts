import { t } from '../copy'
import type { Snapshot } from '../sync/party'

/** For the coloured dot: `status-live`, `status-held` and so on. */
export const statusKind = (snap: Snapshot) => (snap.held ? 'held' : snap.status)

/** How things stand, in a word or two. */
export function statusLabel(snap: Snapshot): string {
  if (snap.held) return t.ads.pause
  switch (snap.status) {
    case 'connecting':
      return t.connecting
    case 'alone':
      return t.alone
    case 'offline':
      return t.offline
    case 'blocked':
      return t.netBlocked
    case 'live':
      return t.inRoom(snap.members.length)
  }
}
