// Adapter for a plain <video> element: direct files, HLS streams,
// and (inside the extension) the video on any web page.
import { Emitter, type PlayerAdapter } from './types'

export class VideoAdapter implements PlayerAdapter {
  private ev = new Emitter()
  private buffering = false
  private cleanup: (() => void)[] = []
  ready = false

  constructor(
    readonly video: HTMLVideoElement,
    private own = true,
  ) {
    const on = <K extends keyof HTMLMediaElementEventMap>(name: K, fn: () => void) => {
      video.addEventListener(name, fn)
      this.cleanup.push(() => video.removeEventListener(name, fn))
    }
    const markReady = () => {
      if (this.ready) return
      this.ready = true
      this.ev.emit({ type: 'ready' })
    }
    on('loadedmetadata', markReady)
    if (video.readyState >= 1) queueMicrotask(markReady)
    on('play', () => this.ev.emit({ type: 'play' }))
    on('pause', () => {
      // A pause right at the end is just the video finishing.
      if (!video.ended) this.ev.emit({ type: 'pause' })
    })
    on('seeked', () => this.ev.emit({ type: 'seek', time: video.currentTime }))
    on('ratechange', () => this.ev.emit({ type: 'rate', rate: video.playbackRate }))
    on('ended', () => this.ev.emit({ type: 'ended' }))
    on('waiting', () => (this.buffering = true))
    on('playing', () => (this.buffering = false))
    on('canplay', () => (this.buffering = false))
    on('error', () => this.ev.emit({ type: 'error', code: 'load-failed' }))
  }

  getTime() {
    return this.video.currentTime || 0
  }
  getDuration() {
    const d = this.video.duration
    return Number.isFinite(d) ? d : 0
  }
  isPlaying() {
    return !this.video.paused && !this.video.ended
  }
  isBuffering() {
    return this.buffering || this.video.seeking || this.video.readyState < 3
  }
  async play() {
    try {
      await this.video.play()
      return true
    } catch (e) {
      return !(e instanceof DOMException && e.name === 'NotAllowedError')
    }
  }
  pause() {
    this.video.pause()
  }
  seek(t: number) {
    if (Math.abs(this.video.currentTime - t) > 0.05) this.video.currentTime = t
  }
  getRate() {
    return this.video.playbackRate
  }
  setRate(r: number) {
    this.video.playbackRate = r
  }
  on(cb: Parameters<PlayerAdapter['on']>[0]) {
    this.ev.on(cb)
  }
  destroy() {
    for (const c of this.cleanup) c()
    if (this.own) {
      this.video.removeAttribute('src')
      this.video.load()
    }
  }
}

/** How often a stream may stall on the network before we call it broken. */
const HLS_RETRIES = 3

/** Attach an HLS stream. Safari plays .m3u8 natively, other browsers need hls.js. */
export async function attachHls(video: HTMLVideoElement, url: string, onFail: () => void): Promise<() => void> {
  if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = url
    return () => {}
  }
  let Hls: typeof import('hls.js').default
  try {
    Hls = (await import('hls.js')).default
  } catch {
    onFail()
    return () => {}
  }
  if (!Hls.isSupported()) {
    video.src = url
    return () => {}
  }
  const hls = new Hls()
  let timer: ReturnType<typeof setTimeout> | undefined
  let stalls = 0
  let repaired = false
  hls.on(Hls.Events.FRAG_LOADED, () => (stalls = 0))
  hls.on(Hls.Events.ERROR, (_e, d) => {
    if (!d.fatal) return
    if (d.type === Hls.ErrorTypes.NETWORK_ERROR && hls.levels.length && stalls++ < HLS_RETRIES) {
      timer = setTimeout(() => hls.startLoad(), 2000)
      return
    }
    if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !repaired) {
      repaired = true
      hls.recoverMediaError()
      return
    }
    hls.destroy()
    onFail()
  })
  hls.loadSource(url)
  hls.attachMedia(video)
  return () => {
    clearTimeout(timer)
    hls.destroy()
  }
}
