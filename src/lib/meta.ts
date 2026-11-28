// Best-effort video title lookup (currently YouTube oEmbed) with in-memory cache.
// Fails quietly if offline or blocked, falling back to mediaLabel.
import { useEffect, useState } from 'react'
import { mediaLabel, type Media } from './media'

const cache = new Map<string, string>()
const inflight = new Map<string, Promise<string | null>>()

export function cachedTitle(media: Media | null): string | null {
  if (!media || media.kind !== 'youtube') return null
  return cache.get(media.id) ?? null
}

export function rememberTitle(media: Media, title: string | undefined): void {
  if (media.kind === 'youtube' && title?.trim()) cache.set(media.id, title.trim().slice(0, 120))
}

export function fetchTitle(media: Media): Promise<string | null> {
  if (media.kind !== 'youtube') return Promise.resolve(null)
  const hit = cache.get(media.id)
  if (hit) return Promise.resolve(hit)
  let p = inflight.get(media.id)
  if (!p) {
    p = fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(media.url)}&format=json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: unknown) => {
        const raw = d && typeof d === 'object' ? (d as Record<string, unknown>).title : null
        const title = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 120) : null
        if (title) cache.set(media.id, title)
        return title
      })
      .catch(() => null)
      .finally(() => {
        inflight.delete(media.id)
      })
    inflight.set(media.id, p)
  }
  return p
}

export function mediaTitle(media: Media, stored?: string): string {
  const clean = stored?.trim()
  if (clean) return clean
  const hit = cachedTitle(media)
  if (hit) return hit
  if (media.kind === 'youtube') return `YouTube · ${media.id}`
  return mediaLabel(media)
}

export function useVideoTitle(media: Media | null, stored?: string): string {
  const ytId = media?.kind === 'youtube' ? media.id : null
  const ytUrl = media?.kind === 'youtube' ? media.url : null
  const [fetched, setFetched] = useState<string | null>(() => (media ? cachedTitle(media) : null))

  useEffect(() => {
    if (!media) {
      setFetched(null)
      return
    }
    if (stored?.trim()) {
      rememberTitle(media, stored)
      setFetched(stored.trim())
      return
    }
    if (!ytId || !ytUrl) {
      setFetched(null)
      return
    }
    const hit = cache.get(ytId)
    if (hit) {
      setFetched(hit)
      return
    }
    setFetched(null)
    let alive = true
    void fetchTitle({ kind: 'youtube', id: ytId, url: ytUrl }).then((t) => {
      if (alive && t) setFetched(t)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ytId, ytUrl, stored])

  if (!media) return ''
  return stored?.trim() || fetched || (media.kind === 'youtube' ? `YouTube · ${media.id}` : mediaLabel(media))
}
