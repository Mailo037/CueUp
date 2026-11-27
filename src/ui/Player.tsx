import { useEffect, useRef, useState } from 'react'
import { t } from '../copy'
import type { Media } from '../lib/media'
import { SyncController } from '../player/controller'
import { attachHls, VideoAdapter } from '../player/html5'
import type { PlayerAdapter } from '../player/types'
import { YouTubeAdapter } from '../player/youtube'
import type { Party } from '../sync/party'
import { Reactions } from './Reactions'

const mediaKey = (m: Media) => (m.kind === 'youtube' ? 'yt:' + m.id : m.url)

export function Player({ party, media }: { party: Party; media: Media }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const ctlRef = useRef<SyncController | null>(null)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const key = mediaKey(media)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    setError(null)
    setBlocked(false)
    let adapter: PlayerAdapter
    let detach = () => {}
    if (media.kind === 'youtube') {
      adapter = new YouTubeAdapter(host, media.id, party.expected())
    } else {
      const v = document.createElement('video')
      v.controls = true
      v.playsInline = true
      v.preload = 'auto'
      host.appendChild(v)
      if (media.kind === 'hls') attachHls(v, media.url).then((d) => (detach = d))
      else v.src = media.url
      adapter = new VideoAdapter(v)
    }
    const ctl = new SyncController(party, adapter, {
      tolerance: media.kind === 'youtube' ? 1.0 : 0.5,
      onBlocked: setBlocked,
      onError: setError,
    })
    ctlRef.current = ctl
    return () => {
      ctl.destroy()
      adapter.destroy()
      detach()
      host.replaceChildren()
      ctlRef.current = null
    }
    // The player is rebuilt only when the video itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [party, key])

  return (
    <div className="screen">
      <div className="screen-player" ref={hostRef} />
      <Reactions party={party} />
      {blocked && !error && (
        <div className="screen-banner" role="status">
          <p>{t.blocked}</p>
          <button className="btn btn-primary" type="button" onClick={() => ctlRef.current?.unblock()}>
            {t.watchNow}
          </button>
        </div>
      )}
      {error && (
        <div className="screen-error" role="alert">
          <p>{t.errors[error] ?? t.errors['load-failed']}</p>
        </div>
      )}
    </div>
  )
}
