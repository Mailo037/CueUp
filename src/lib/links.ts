import { newCode } from './code'
import { parseMedia, type Media, type Parsed } from './media'

/**
 * Short party links: YouTube gets ?yt=ID, other links ?v=<url>, files from a computer nothing.
 * `host` is the short id of the host's key (?h=), so guests know whose rules to follow.
 */
export function roomPath(code: string, media: Media | null, start = 0, host?: string | null): string {
  const q = new URLSearchParams()
  if (media?.kind === 'youtube') q.set('yt', media.id)
  // A file from someone's computer has no address. The party tells newcomers about it.
  else if (media && media.kind !== 'local') q.set('v', media.url)
  if (start >= 1) q.set('t', String(Math.floor(start)))
  if (host) q.set('h', host)
  const s = q.toString()
  return `/r/${code}${s ? '?' + s : ''}`
}

export function roomUrl(origin: string, code: string, media: Media | null, host?: string | null): string {
  return origin.replace(/\/$/, '') + roomPath(code, media, 0, host)
}

/** The host key id from a party link. */
export function hostFromQuery(search: string): string | null {
  const h = new URLSearchParams(search).get('h')
  return h && /^[A-Za-z0-9_-]{8,24}$/.test(h) ? h : null
}

/** Read the media a party link carries, if any. */
export function mediaFromQuery(search: string): Parsed | null {
  const q = new URLSearchParams(search)
  const start = Number(q.get('t')) || 0
  const yt = q.get('yt')
  if (yt) {
    const p = parseMedia('https://youtu.be/' + yt)
    return p ? { media: p.media, start } : null
  }
  const v = q.get('v')
  if (v) {
    const p = parseMedia(v)
    return p ? { media: p.media, start: start || p.start } : null
  }
  return null
}

/** A new party. `new=1` tells the room that you started it, so this browser becomes the host. */
export function newRoomPath(parsed: Parsed | null): string {
  const path = roomPath(newCode(), parsed?.media ?? null, parsed?.start ?? 0)
  return path + (path.includes('?') ? '&' : '?') + 'new=1'
}

/** Link for page parties: the original page plus the code, so the extension can pick it up. */
export function pageJoinUrl(pageUrl: string, code: string): string {
  const u = new URL(pageUrl)
  u.hash = 'cueup=' + code
  return u.href
}
