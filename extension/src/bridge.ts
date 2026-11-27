// Messages between the content script (owns the page's <video>) and the overlay iframe
// (runs the party). They travel over a private MessageChannel, so the page can't listen in.

export type VideoState = {
  t: 'state'
  ready: boolean
  time: number
  duration: number
  paused: boolean
  rate: number
  buffering: boolean
}

export type ToOverlay =
  | VideoState
  | { t: 'evt'; type: 'play' | 'pause' | 'seek' | 'rate' | 'ended'; time: number; rate: number }
  | { t: 'res'; id: number; ok: boolean }

export type ToContent =
  | { t: 'cmd'; id: number; c: 'play' | 'pause' | 'seek' | 'rate'; v?: number }
  | { t: 'size'; minimized: boolean }
  | { t: 'close' }

export type OverlayParams = {
  code: string
  name: string
  color: string
  url: string
  web: string
}

export function encodeParams(p: OverlayParams): string {
  return new URLSearchParams(p).toString()
}

export function decodeParams(hash: string): OverlayParams | null {
  const q = new URLSearchParams(hash.replace(/^#/, ''))
  const code = q.get('code')
  const url = q.get('url')
  if (!code || !url) return null
  return { code, url, name: q.get('name') || 'Gast', color: q.get('color') || '#F2A93B', web: q.get('web') || '' }
}
