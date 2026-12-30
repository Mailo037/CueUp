import { useRef, useState } from 'react'
import { t } from '../copy'
import { isChannelLink, parseMedia, type Parsed } from '../lib/media'

/** A field for a video link that explains links we can't use, and asks before a link that needs the extension. */
export function useLink() {
  const [link, set] = useState('')
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null)
  const asked = useRef<string | null>(null)
  return {
    link,
    note,
    setLink(v: string) {
      set(v)
      setNote(null)
    },
    fail: (text: string) => setNote({ text, error: true }),
    clear() {
      set('')
      setNote(null)
      asked.current = null
    },
    /** The video behind the link, or null after telling what is wrong with it. */
    check(): Parsed | null {
      const p = parseMedia(link)
      if (!p || isChannelLink(p.media)) {
        setNote({ text: p ? t.noVideoLink : t.badLink, error: true })
        return null
      }
      if (p.media.kind === 'page' && asked.current !== p.media.url) {
        asked.current = p.media.url
        setNote({ text: t.pageLinkAsk(p.media.host), error: false })
        return null
      }
      return p
    },
  }
}
