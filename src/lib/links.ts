import { newCode } from './code'
import { parseMedia, type Media, type Parsed } from './media'

/** Short party links: YouTube gets ?yt=ID, everything else ?v=<url>. */
export function roomPath(code: string, media: Media | null, start = 0): string {
  const q = new URLSearchParams()
  if (media?.kind === 'youtube') q.set('yt', media.id)
  else if (media) q.set('v', media.url)
  if (start >= 1) q.set('t', String(Math.floor(start)))
  const s = q.toString()
  return `/r/${code}${s ? '?' + s : ''}`
}

export function roomUrl(origin: string, code: string, media: Media | null): string {
  return origin.replace(/\/$/, '') + roomPath(code, media)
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

export function newRoomPath(parsed: Parsed): string {
  return roomPath(newCode(), parsed.media, parsed.start)
}

/** Link for page parties: the original page plus the code, so the extension can pick it up. */
export function pageJoinUrl(pageUrl: string, code: string): string {
  const u = new URL(pageUrl)
  u.hash = 'cueup=' + code
  return u.href
}
