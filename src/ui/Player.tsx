import { useEffect, useRef, useState } from 'react'
import { t } from '../copy'
import type { LocalMedia, Media } from '../lib/media'
import { streamUrl } from '../lib/stream'
import { SyncController } from '../player/controller'
import { attachHls, VideoAdapter } from '../player/html5'
import type { PlayerAdapter } from '../player/types'
import { YouTubeAdapter } from '../player/youtube'
import { WHOLE_MAX } from '../sync/files'
import type { FileSource, Party } from '../sync/party'
import { FileButton } from './FilePick'
import { usePresence } from './motion'
import { Reactions } from './Reactions'

const mediaKey = (m: Media) => (m.kind === 'youtube' ? 'yt:' + m.id : m.kind === 'local' ? 'local:' + m.id : m.url)

function makeVideo(host: HTMLElement) {
  const v = document.createElement('video')
  v.controls = true
  v.playsInline = true
  v.preload = 'auto'
  host.appendChild(v)
  return v
}

export function Player({
  party,
  media,
  source,
  owner,
}: {
  party: Party
  media: Media
  /** For a file from someone's computer: can it load right now? */
  source?: FileSource | null
  /** Name of the person whose file it is. */
  owner?: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const ctlRef = useRef<SyncController | null>(null)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const lastError = useRef<string | null>(null)
  if (error) lastError.current = error
  const mine = source?.state === 'mine'
  // A file you share plays straight from your disk; rebuild when that changes.
  const key = mediaKey(media) + (mine ? ':own' : '') + ':' + attempt

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    setError(null)
    setBlocked(false)
    setLoading(null)
    let adapter: PlayerAdapter
    let detach = () => {}
    let gone = false
    if (media.kind === 'youtube') {
      adapter = new YouTubeAdapter(host, media.id, party.expected())
    } else {
      const v = makeVideo(host)
      if (media.kind === 'hls') attachHls(v, media.url).then((d) => (detach = d))
      else if (media.kind === 'local') {
        loadLocal(party, media, v, {
          gone: () => gone,
          progress: setLoading,
          fail: setError,
        }).then((d) => (gone ? d() : (detach = d)))
      } else v.src = media.url
      adapter = new VideoAdapter(v)
      if (media.kind === 'local') {
        // Code 4: the browser can't decode this file (format or codec).
        v.addEventListener('error', () => v.error?.code === 4 && setError('file-format'))
      }
    }
    const ctl = new SyncController(party, adapter, {
      tolerance: media.kind === 'youtube' ? 1.0 : 0.5,
      onBlocked: setBlocked,
      onError: (code) => setError((e) => (e === 'file-format' ? e : code)),
    })
    ctlRef.current = ctl
    return () => {
      gone = true
      ctl.destroy()
      adapter.destroy()
      detach()
      host.replaceChildren()
      ctlRef.current = null
    }
    // The player is rebuilt only when the video itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [party, key])

  // The owner was gone and is back: try again.
  const state = source?.state
  useEffect(() => {
    if (media.kind === 'local' && !mine && state === 'ready' && error && error !== 'file-format') setAttempt((a) => a + 1)
  }, [media.kind, mine, state, error])

  const who = owner ?? t.file.someone
  // What to say about a file from someone's computer, if anything.
  const fileMsg: { text: string; pick?: boolean; blocking: boolean } | null =
    media.kind !== 'local' || !source
      ? null
      : source.state === 'pick'
        ? { text: t.file.pickAgain, pick: true, blocking: true }
        : source.state === 'waiting'
          ? { text: t.file.waiting(who), blocking: true }
          : source.state === 'away'
            ? { text: t.file.away, blocking: true }
            : loading !== null
              ? { text: t.file.loading(Math.floor(loading * 100)), blocking: false }
              : null
  const lastFile = useRef(fileMsg)
  if (fileMsg) lastFile.current = fileMsg
  const filePop = usePresence(fileMsg !== null, 200)
  const shownFile = fileMsg ?? lastFile.current
  const fileBlocks = !!fileMsg?.blocking
  const bannerPop = usePresence(blocked && !error && !fileMsg, 200)
  const errPop = usePresence(error !== null && !fileBlocks, 200)
  const shownErr = error ?? lastError.current

  return (
    <div className="screen">
      <div className="screen-player" ref={hostRef} />
      <Reactions party={party} />
      {filePop.mounted && shownFile && (
        <div className="screen-banner" role="status" data-leaving={filePop.leaving ? '' : undefined}>
          <p>{shownFile.text}</p>
          {shownFile.pick && (
            <FileButton className="btn btn-primary" label={t.file.pick} onFile={(f) => party.shareFile(f)}>
              {t.file.pick}
            </FileButton>
          )}
        </div>
      )}
      {bannerPop.mounted && (
        <div className="screen-banner" role="status" data-leaving={bannerPop.leaving ? '' : undefined}>
          <p>{t.blocked}</p>
          <button className="btn btn-primary" type="button" onClick={() => ctlRef.current?.unblock()}>
            {t.watchNow}
          </button>
        </div>
      )}
      {errPop.mounted && shownErr && (
        <div className="screen-error" role="alert" data-leaving={errPop.leaving ? '' : undefined}>
          <p>{t.errors[shownErr] ?? t.errors['load-failed']}</p>
        </div>
      )}
    </div>
  )
}

/**
 * Point the video at a shared file: straight from disk for its owner, otherwise streamed
 * piece by piece from the owner's computer. Returns how to clean up.
 */
async function loadLocal(
  party: Party,
  m: LocalMedia,
  v: HTMLVideoElement,
  cb: { gone: () => boolean; progress: (p: number | null) => void; fail: (code: string) => void },
): Promise<() => void> {
  const own = party.files.blob(m.id)
  if (own) {
    const url = URL.createObjectURL(own)
    v.src = url
    return () => URL.revokeObjectURL(url)
  }
  const s = await streamUrl(m, (start, end) => party.files.read(m, start, end))
  if (s) {
    if (!cb.gone()) v.src = s.url
    return s.stop
  }
  // No service worker here (some private windows): fetch the whole file first, then play.
  // Only for files that fit in memory.
  if (m.size > WHOLE_MAX) {
    cb.fail('file-no-stream')
    return () => {}
  }
  let url = ''
  cb.progress(0)
  party.files
    .readAll(m, (p) => !cb.gone() && cb.progress(p))
    .then((blob) => {
      if (cb.gone()) return
      url = URL.createObjectURL(blob)
      v.src = url
      cb.progress(null)
    })
    .catch(() => {
      if (cb.gone()) return
      cb.progress(null)
      cb.fail('file-away')
    })
  return () => url && URL.revokeObjectURL(url)
}
