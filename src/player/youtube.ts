// Adapter for the YouTube IFrame player.
// YouTube has no "seeked" event, so we watch the clock and treat jumps as seeks.
// It doesn't report ads either. We read them from a clock that stands still (see frozen.ts).
import { FrozenClock } from './frozen'
import { Emitter, type PlayerAdapter, type PlayerError } from './types'

/* Minimal typings for the parts of the YouTube API we use. */
interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  seekTo(s: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getDuration(): number
  getPlayerState(): number
  getPlaybackRate(): number
  setPlaybackRate(r: number): void
  /** Not documented, and missing in some versions. 1 means: an ad is playing. */
  getAdState?(): number
  destroy(): void
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer
}
declare global {
  interface Window {
    YT?: YTNamespace
    onYouTubeIframeAPIReady?: () => void
  }
}

/** So long may our own seek take to show up on the clock. */
const SEEK_SHOWS_MS = 5000

const S = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 }

let apiPromise: Promise<YTNamespace> | null = null
function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  apiPromise ??= new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      prev?.()
      resolve(window.YT!)
    }
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    s.async = true
    s.onerror = () => {
      apiPromise = null
      reject(new Error('YouTube API failed to load'))
    }
    document.head.appendChild(s)
  })
  return apiPromise
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class YouTubeAdapter implements PlayerAdapter {
  private ev = new Emitter()
  private p: YTPlayer | null = null
  private poll: ReturnType<typeof setInterval> | null = null
  private pauseTimer: ReturnType<typeof setTimeout> | null = null
  private lastT = 0
  private lastWall = 0
  /** The clock at the last look. */
  private seen = { time: 0, at: 0 }
  /** Our own seek, until the clock shows it. */
  private aim: { from: number; at: number } | null = null
  private state = S.UNSTARTED
  private dead = false
  private frozen = new FrozenClock()
  private ad = false
  /** The length of the video. An ad brings its own, much shorter one. */
  private full = 0
  ready = false

  constructor(host: HTMLElement, videoId: string, start = 0) {
    const el = document.createElement('div')
    host.appendChild(el)
    loadApi()
      .then((YT) => {
        if (this.dead) return
        this.p = new YT.Player(el, {
          videoId,
          width: '100%',
          height: '100%',
          host: 'https://www.youtube-nocookie.com',
          playerVars: { playsinline: 1, rel: 0, modestbranding: 1, start: Math.floor(start) },
          events: {
            onReady: () => {
              this.ready = true
              this.lastT = this.getTime()
              this.lastWall = performance.now()
              this.poll = setInterval(() => this.watchClock(), 250)
              this.ev.emit({ type: 'ready' })
            },
            onStateChange: (e: { data: number }) => this.onState(e.data),
            onPlaybackRateChange: (e: { data: number }) => this.ev.emit({ type: 'rate', rate: e.data }),
            onError: (e: { data: number }) => {
              const code: PlayerError = e.data === 101 || e.data === 150 ? 'embed-blocked' : e.data === 100 ? 'not-found' : 'load-failed'
              this.ev.emit({ type: 'error', code })
            },
          },
        })
      })
      .catch(() => this.ev.emit({ type: 'error', code: 'load-failed' }))
  }

  private onState(s: number) {
    this.state = s
    if (this.pauseTimer) {
      clearTimeout(this.pauseTimer)
      this.pauseTimer = null
    }
    if (this.ad && s !== S.PLAYING && s !== S.BUFFERING && s !== S.PAUSED) this.watchClock()
    if (s === S.PLAYING) this.ev.emit({ type: 'play' })
    else if (s === S.ENDED) this.ev.emit({ type: 'ended' })
    else if (s === S.PAUSED) {
      // Dragging the progress bar pauses for a moment. Only report a pause that sticks.
      this.pauseTimer = setTimeout(() => {
        this.pauseTimer = null
        if (this.state !== S.PAUSED) return
        // Whoever pauses during an ad wants a break. That is a normal pause.
        if (this.ad) this.watchClock()
        this.ev.emit({ type: 'pause' })
      }, 350)
    }
  }

  private watchClock() {
    if (!this.p) return
    const t = this.getTime()
    const wall = performance.now()
    const was = this.ad
    // At the end of an ad the controller puts the video where it belongs. Our `t` is old by then.
    if (this.lookForAd(t, wall) || was) return
    const moving = this.state === S.PLAYING
    const advance = moving ? ((wall - this.lastWall) / 1000) * this.getRate() : 0
    const jumped = Math.abs(t - this.lastT - advance) > 1.2
    this.lastWall = wall
    if (jumped && this.lost(t, wall)) return
    this.aim = null
    this.lastT = t
    if (jumped) this.ev.emit({ type: 'seek', time: t })
  }

  /** The clock goes on as if we had never moved it. That is an ad which has just begun, and not the viewer. */
  private lost(t: number, wall: number): boolean {
    if (!this.aim || wall - this.aim.at > SEEK_SHOWS_MS) return false
    const since = t - this.aim.from
    return since > -0.1 && since < ((wall - this.aim.at) / 1000) * this.getRate() + 0.5
  }

  private lookForAd(t: number, wall: number): boolean {
    // Not sure yet that this pause sticks.
    if (this.ad && this.pauseTimer) return true
    const d = this.p?.getDuration?.() ?? 0
    const playing = this.state === S.PLAYING
    const sure = this.p?.getAdState?.() === 1 || (playing && d > 0 && d <= 300 && d < this.full / 2)
    // An ad before the video has a length of its own. Only a clock that runs is the video's.
    const step = t - this.seen.time
    const runs = playing && step > 0.05 && step < ((wall - this.seen.at) / 1000) * this.getRate() + 0.5
    this.seen = { time: t, at: wall }
    if (!sure && runs) this.full = Math.max(this.full, d)
    const ad = this.frozen.look(playing, t, wall, sure)
    if (ad || this.ad) {
      this.lastT = t
      this.lastWall = wall
      this.aim = null
    }
    if (ad !== this.ad) {
      this.ad = ad
      this.ev.emit({ type: 'ad', on: ad, time: ad ? this.frozen.at : undefined, paused: !ad && this.state === S.PAUSED })
    }
    return ad
  }

  sync() {
    this.watchClock()
  }
  getTime() {
    return this.p?.getCurrentTime?.() ?? 0
  }
  /** 0 until the video runs. Before that it could be the length of an ad. */
  getDuration() {
    // Something live gets longer all the time, also while it is paused.
    return this.full && !this.ad ? Math.max(this.full, this.p?.getDuration?.() ?? 0) : this.full
  }
  isPlaying() {
    // While a pause is still being confirmed, keep treating the player as playing.
    return this.state === S.PLAYING || this.state === S.BUFFERING || this.pauseTimer !== null
  }
  isBuffering() {
    return this.state === S.BUFFERING || this.frozen.still
  }
  async play() {
    if (!this.p) return false
    this.p.playVideo()
    for (let i = 0; i < 8; i++) {
      await sleep(200)
      if (this.isPlaying()) return true
    }
    return false
  }
  pause() {
    this.p?.pauseVideo()
  }
  seek(t: number) {
    if (!this.p) return
    const now = performance.now()
    this.aim = { from: this.getTime(), at: now }
    this.p.seekTo(t, true)
    this.lastT = t
    this.lastWall = now
  }
  getRate() {
    return this.p?.getPlaybackRate?.() ?? 1
  }
  setRate(r: number) {
    this.p?.setPlaybackRate(r)
  }
  on(cb: Parameters<PlayerAdapter['on']>[0]) {
    this.ev.on(cb)
  }
  destroy() {
    this.dead = true
    if (this.poll) clearInterval(this.poll)
    if (this.pauseTimer) clearTimeout(this.pauseTimer)
    try {
      this.p?.destroy()
    } catch {
      /* already gone */
    }
  }
}
