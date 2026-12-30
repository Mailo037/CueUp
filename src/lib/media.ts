// What a party can play. Everything a peer sends us goes through `sanitizeMedia`.

export type Media =
  | { kind: 'youtube'; id: string; url: string }
  | { kind: 'file'; url: string }
  | { kind: 'hls'; url: string }
  | { kind: 'page'; url: string; host: string }
  /** A file on someone's computer. It never leaves that computer except piece by piece, straight to the others. */
  | { kind: 'local'; id: string; name: string; size: number; mime: string; dev: string }

export type LocalMedia = Extract<Media, { kind: 'local' }>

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

const LOCAL_ID = /^[A-Za-z0-9]{8,24}$/
const DEV_ID = /^[A-Za-z0-9_-]{1,32}$/
/** Never "text/html" or the like: a shared file is served from our own address. */
const MIME = /^(?:video|audio)\/[a-z0-9.+-]{1,80}$/

/** Name cleaned up for showing it: no control characters, no folders. */
export function cleanFileName(v: unknown): string {
  if (typeof v !== 'string') return ''
  return v
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .split(/[\\/]/)
    .pop()!
    .trim()
    .slice(0, 200)
}

const LOCAL_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
}

/** The type of a file, from the browser or else from its name. */
export function fileType(name: string, type = ''): string {
  if (MIME.test(type)) return type
  return LOCAL_TYPES[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'
}

/** Validate media that came from another peer. Returns null if anything looks off. */
export function sanitizeMedia(m: unknown): Media | null {
  if (!m || typeof m !== 'object') return null
  const o = m as Record<string, unknown>
  if (o.kind === 'local') {
    const name = cleanFileName(o.name)
    const size = o.size
    if (typeof o.id !== 'string' || !LOCAL_ID.test(o.id) || typeof o.dev !== 'string' || !DEV_ID.test(o.dev)) return null
    if (!name || typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) return null
    return { kind: 'local', id: o.id, name, size, mime: fileType(name, typeof o.mime === 'string' ? o.mime : ''), dev: o.dev }
  }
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
  if (a.kind === 'local' && b.kind === 'local') return a.id === b.id
  if (a.kind === 'local' || b.kind === 'local') return false
  return a.url === b.url
}

/** A YouTube link without a video in it: a channel, a playlist, the start page. */
export function isChannelLink(m: Media): boolean {
  if (m.kind !== 'page') return false
  const host = new URL(m.url).hostname.toLowerCase()
  return host === 'youtu.be' || YT_HOSTS.has(host)
}

/** Can the web app play this itself, or does it need the browser extension? */
export function playsInWeb(m: Media | null): boolean {
  return !!m && m.kind !== 'page'
}

/** "%20" as a space again. Many links carry a lone "%", which can't be decoded; those stay as they are. */
export function readable(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

export function mediaLabel(m: Media): string {
  switch (m.kind) {
    case 'youtube':
      return 'YouTube'
    case 'page':
      return m.host
    case 'local':
      return m.name
    default: {
      const u = toUrl(m.url)
      return u ? readable(u.pathname.split('/').pop() || u.hostname) : m.url
    }
  }
}
