import { useEffect, useRef, useState } from 'react'
import { t } from '../copy'
import type { LocalMedia, Media } from '../lib/media'
import { streamUrl } from '../lib/stream'
import { SyncController } from '../player/controller'
import { attachHls, VideoAdapter } from '../player/html5'
import type { PlayerAdapter } from '../player/types'
import { YouTubeAdapter } from '../player/youtube'
import { WHOLE_MAX } from '../sync/files'
import type { FileSource, Party, Snapshot } from '../sync/party'
import { AdBanner } from './Ads'
import { FileButton } from './FilePick'
import { IconReload, IconSkipNext } from './Icons'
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

/** Errors where a second try can help. */
const RETRY = ['load-failed', 'file-away']

/** Phones stop a video when the page goes out of sight. That is not someone pressing pause. */
function useHidden() {
  const hiddenAt = useRef(-Infinity)
  useEffect(() => {
    const on = () => {
      if (document.hidden) hiddenAt.current = performance.now()
    }
    on()
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return () =>
    document.hidden &&
    !document.pictureInPictureElement &&
    (matchMedia('(pointer: coarse)').matches || performance.now() - hiddenAt.current < 1500)
}

export function Player({
  party,
  snap,
  media,
  source,
  owner,
}: {
  party: Party
  snap: Snapshot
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
  const background = useHidden()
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
      if (media.kind === 'hls') attachHls(v, media.url, () => !gone && setError('load-failed')).then((d) => (gone ? d() : (detach = d)))
      else if (media.kind === 'local') {
        loadLocal(party, media, v, {
          gone: () => gone,
          progress: setLoading,
          fail: setError,
        }).then((d) => (gone ? d() : (detach = d)))
      } else v.src = media.url
      adapter = new VideoAdapter(v)
      if (media.kind === 'local') {
        // The browser can't play this file. Only true if any of it got here, otherwise it just didn't arrive (2: network).
        v.addEventListener('error', () => {
          const here = mine || (v.error?.code !== MediaError.MEDIA_ERR_NETWORK && party.files.arrived(media.id))
          setError(here ? 'file-format' : 'file-away')
        })
      }
    }
    const ctl = new SyncController(party, adapter, {
      tolerance: media.kind === 'youtube' ? 1.0 : 0.5,
      onBlocked: setBlocked,
      onError: (code) => setError((e) => e ?? code),
      background,
      stale: () => !party.state.media || mediaKey(party.state.media) !== mediaKey(media),
    })
    ctlRef.current = ctl
    const wake = () => !document.hidden && ctl.wake()
    document.addEventListener('visibilitychange', wake)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', wake)
      ctl.destroy()
      adapter.destroy()
      detach()
      host.replaceChildren()
      ctlRef.current = null
    }
    // The player is rebuilt only when the video itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [party, key])

  // The owner was gone and is back: try again. Once, so a file that never works doesn't load forever.
  const state = source?.state
  const failed = useRef(false)
  failed.current = error !== null && RETRY.includes(error)
  useEffect(() => {
    if (state === 'ready' && failed.current) setAttempt((a) => a + 1)
  }, [state])

  const who = owner ?? t.file.someone
  // What to say about a file from someone's computer, if anything.
  const fileMsg: { text: string; pick?: boolean; blocking: boolean } | null =
    media.kind !== 'local' || !source
      ? null
      : source.state === 'pick'
        ? { text: t.file.pickAgain, pick: true, blocking: true }
        : source.state === 'waiting'
          ? { text: t.file.waiting(who), blocking: true }
          : source.state === 'away' || source.state === 'far'
            ? { text: source.state === 'away' ? t.file.away : t.file.far(who), blocking: true }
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
  const canSkip = snap.can.media && party.nextPlaylistItem() !== null

  return (
    <div className="screen">
      <div className="screen-player" ref={hostRef} />
      <Reactions party={party} />
      {!error && !fileMsg && <AdBanner party={party} snap={snap} />}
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
          {(RETRY.includes(shownErr) || canSkip) && (
            <div className="screen-error-actions">
              {RETRY.includes(shownErr) && (
                <button className="btn btn-secondary" type="button" onClick={() => setAttempt((a) => a + 1)}>
                  <IconReload size={16} />
                  {t.retry}
                </button>
              )}
              {canSkip && (
                <button className="btn btn-secondary" type="button" onClick={() => party.playNext()}>
                  <IconSkipNext size={16} />
                  {t.playlistNext}
                </button>
              )}
            </div>
          )}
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
