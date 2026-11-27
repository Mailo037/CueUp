// What a party can play. Everything a peer sends us goes through `sanitizeMedia`.

export type Media =
  | { kind: 'youtube'; id: string; url: string }
  | { kind: 'file'; url: string }
  | { kind: 'hls'; url: string }
  | { kind: 'page'; url: string; host: string }

const YT_ID = /^[A-Za-z0-9_-]{11}$/
const YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
])
const FILE_EXT = /\.(mp4|m4v|webm|ogv|ogg|mov|mp3|m4a|wav)$/i
const HLS_EXT = /\.m3u8$/i

/** Pull the first http(s) URL out of any text, e.g. what a phone share sheet hands us. */
export function findUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"']+/i)
  if (m) return m[0].replace(/[),.;!?]+$/, '')
  const t = text.trim()
  // "youtu.be/abc" or "www.youtube.com/..." typed without a scheme
  if (/^(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(t)) return 'https://' + t
  return null
}

function toUrl(raw: string): URL | null {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null
  } catch {
    return null
  }
}

/** Seconds from YouTube's t=1h2m3s, t=90 or start=90. */
export function parseYouTubeTime(value: string | null): number {
  if (!value) return 0
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value)
  const m = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/)
  if (!m) return 0
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
}

export function youTubeId(u: URL): string | null {
  const host = u.hostname.toLowerCase()
  let id: string | null = null
  if (host === 'youtu.be') id = u.pathname.split('/')[1] ?? null
  else if (YT_HOSTS.has(host)) {
    if (u.pathname === '/watch') id = u.searchParams.get('v')
    else {
      const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/)
      if (m) id = m[1]
    }
  }
  return id && YT_ID.test(id) ? id : null
}

export type Parsed = { media: Media; start: number }

/** Turn whatever the user pasted into something we can play. */
export function parseMedia(input: string): Parsed | null {
  const raw = findUrl(input)
  if (!raw) return null
  const u = toUrl(raw)
  if (!u) return null

  const id = youTubeId(u)
  if (id) {
    return {
      media: { kind: 'youtube', id, url: `https://www.youtube.com/watch?v=${id}` },
      start: parseYouTubeTime(u.searchParams.get('t') ?? u.searchParams.get('start')),
    }
  }
  if (HLS_EXT.test(u.pathname)) return { media: { kind: 'hls', url: u.href }, start: 0 }
  if (FILE_EXT.test(u.pathname)) return { media: { kind: 'file', url: u.href }, start: 0 }
  return { media: { kind: 'page', url: u.href, host: u.hostname.replace(/^www\./, '') }, start: 0 }
}

/** Validate media that came from another peer. Returns null if anything looks off. */
export function sanitizeMedia(m: unknown): Media | null {
  if (!m || typeof m !== 'object') return null
  const o = m as Record<string, unknown>
  if (typeof o.url !== 'string' || o.url.length > 2048) return null
  const u = toUrl(o.url)
  if (!u) return null
  switch (o.kind) {
    case 'youtube':
      return typeof o.id === 'string' && YT_ID.test(o.id)
        ? { kind: 'youtube', id: o.id, url: `https://www.youtube.com/watch?v=${o.id}` }
        : null
    case 'file':
      return { kind: 'file', url: u.href }
    case 'hls':
      return { kind: 'hls', url: u.href }
    case 'page':
      return { kind: 'page', url: u.href, host: u.hostname.replace(/^www\./, '') }
    default:
      return null
  }
}

export function sameMedia(a: Media | null, b: Media | null): boolean {
  if (!a || !b) return a === b
  if (a.kind !== b.kind) return false
  if (a.kind === 'youtube' && b.kind === 'youtube') return a.id === b.id
  return a.url === b.url
}

/** Can the web app play this itself, or does it need the browser extension? */
export function playsInWeb(m: Media | null): boolean {
  return !!m && m.kind !== 'page'
}

export function mediaLabel(m: Media): string {
  switch (m.kind) {
    case 'youtube':
      return 'YouTube'
    case 'page':
      return m.host
    default: {
      const u = toUrl(m.url)
      return u ? decodeURIComponent(u.pathname.split('/').pop() || u.hostname) : m.url
    }
  }
}
