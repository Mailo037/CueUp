import { codeFromText, newCode, normalizeCode } from './code'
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

const FP = /^[A-Za-z0-9_-]{8,24}$/

/** The host key id from a party link. */
export function hostFromQuery(search: string): string | null {
  const h = new URLSearchParams(search).get('h')
  return h && FP.test(h) ? h : null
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

/** Which party, and whose rules count there. */
export type Join = { code: string; fp: string | null }

/**
 * Link for page parties: the original page plus the code and the host's key id, so the extension
 * can pick it up. Some sites keep their own address behind the "#", so that stays in front.
 */
export function pageJoinUrl(pageUrl: string, code: string, fp?: string | null): string {
  const u = new URL(withoutJoin(pageUrl))
  const own = u.hash.replace(/^#/, '')
  // Behind a route like "#/film/42" it has to be a query, or the site takes it for a part of the route.
  const sep = !own ? '' : /^!?\//.test(own) && !own.includes('?') ? '?' : '&'
  u.hash = `${own}${sep}cueup=${code}${fp ? '.' + fp : ''}`
  return u.href
}

const JOIN = /[#&?]cueup=([A-Za-z0-9]{6})(?:\.([A-Za-z0-9_-]{8,24}))?(?=&|$)/

/** The party a page link carries. */
export function joinFromPage(url: string): Join | null {
  const at = url.indexOf('#')
  const m = at < 0 ? null : JOIN.exec(url.slice(at))
  const code = m && normalizeCode(m[1])
  return code ? { code, fp: m[2] ?? null } : null
}

/** A page link without our part, the way the site itself knows it. */
export function withoutJoin(url: string): string {
  const at = url.indexOf('#')
  if (at < 0) return url
  const hash = url.slice(at)
  const own = hash.replace(JOIN, (all) => (all[0] === '&' ? '' : all[0]))
  if (own === hash) return url
  return url.slice(0, at) + own.replace(/([#?])&/, '$1').replace(/[#?]$/, '')
}

/** The party in something pasted: a code, a party link, or a page link. */
export function joinFromText(text: string): Join | null {
  const raw = text.trim()
  const page = joinFromPage(raw)
  if (page) return page
  const code = codeFromText(raw)
  if (!code) return null
  const q = raw.indexOf('?')
  return { code, fp: q < 0 ? null : hostFromQuery(raw.slice(q).replace(/[\s#].*$/s, '')) }
}
