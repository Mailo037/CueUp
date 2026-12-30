// A PlayerAdapter for the film on a web page, reached through the content script.
import { Emitter, type PlayerAdapter } from '../../src/player/types'
import type { ToContent, ToPanel, VideoState } from './bridge'

export const NOTHING: VideoState = {
  t: 'state',
  ready: false,
  time: 0,
  duration: 0,
  paused: true,
  rate: 1,
  buffering: false,
  ad: false,
  through: false,
  gen: 0,
  score: 0,
  main: false,
  url: '',
  frames: [],
}
/** The page didn't answer. Most likely it is still loading the video. */
const ANSWER_MS = 4000

export class PortPlayer implements PlayerAdapter {
  private ev = new Emitter()
  private st = NOTHING
  private at = performance.now()
  private nextId = 1
  private waiting = new Map<number, (ok: boolean) => void>()
  private ad = false
  ready = false

  constructor(private post: (m: ToContent) => void) {}

  /** What the page reports. `ad`: an ad runs, here or in a frame on top. */
  feed(m: ToPanel, ad: boolean) {
    if (m.t === 'state') {
      this.st = m
      this.at = performance.now()
      // The ad first: whoever hears "ready" may touch the player.
      if (ad !== this.ad) {
        this.ad = ad
        this.ev.emit({ type: 'ad', on: ad, time: ad || m.through ? m.time : undefined })
      }
      if (m.ready !== this.ready) {
        this.ready = m.ready
        if (m.ready) this.ev.emit({ type: 'ready' })
      }
    } else if (m.t === 'evt') {
      const stopped = m.type === 'pause' || m.type === 'page-pause' || m.type === 'ended'
      const paused = stopped || (m.type !== 'play' && this.st.paused)
      this.st = { ...this.st, time: m.time, rate: m.rate, paused }
      this.at = performance.now()
      if (m.type === 'seek') this.ev.emit({ type: 'seek', time: m.time })
      else if (m.type === 'rate') this.ev.emit({ type: 'rate', rate: m.rate })
      else if (m.type === 'page-pause') this.ev.emit({ type: 'pause', byPage: true })
      else if (m.type !== 'film') this.ev.emit({ type: m.type })
    } else {
      this.waiting.get(m.id)?.(m.ok)
      this.waiting.delete(m.id)
    }
  }

  /** Another frame, or none. */
  reset() {
    this.st = NOTHING
    this.ready = false
    this.answerAll()
    if (!this.ad) return
    this.ad = false
    this.ev.emit({ type: 'ad', on: false })
  }

  /** Tell a new listener how things stand. */
  announce() {
    if (this.ad) this.ev.emit({ type: 'ad', on: true, time: this.st.time })
  }

  private answerAll() {
    const all = [...this.waiting.values()]
    this.waiting.clear()
    for (const done of all) done(true)
  }

  private cmd(c: 'play' | 'pause' | 'seek' | 'rate', v?: number): Promise<boolean> {
    const id = this.nextId++
    return new Promise((resolve) => {
      this.waiting.set(id, resolve)
      this.post({ t: 'cmd', id, c, v })
      // Only the page can say that the browser blocked it. Silence just means it takes longer.
      setTimeout(() => {
        if (this.waiting.delete(id)) resolve(true)
      }, ANSWER_MS)
    })
  }

  getTime() {
    if (this.st.paused || this.st.buffering || this.ad) return this.st.time
    return this.st.time + ((performance.now() - this.at) / 1000) * this.st.rate
  }
  getDuration() {
    return this.st.duration
  }
  isPlaying() {
    return !this.st.paused
  }
  isBuffering() {
    return this.st.buffering
  }
  async play() {
    this.st = { ...this.st, paused: false }
    const ok = await this.cmd('play')
    if (!ok) this.st = { ...this.st, paused: true }
    return ok
  }
  pause() {
    this.st = { ...this.st, paused: true }
    void this.cmd('pause')
  }
  seek(t: number) {
    this.st = { ...this.st, time: t }
    this.at = performance.now()
    void this.cmd('seek', t)
  }
  getRate() {
    return this.st.rate
  }
  setRate(r: number) {
    this.st = { ...this.st, rate: r }
    void this.cmd('rate', r)
  }
  on(cb: Parameters<PlayerAdapter['on']>[0]) {
    this.ev.on(cb)
  }
  destroy() {
    this.answerAll()
  }
}
