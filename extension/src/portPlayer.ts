// A PlayerAdapter for a <video> on a web page, reached through the content script.
import { Emitter, type PlayerAdapter } from '../../src/player/types'
import type { ToContent, ToPanel, VideoState } from './bridge'

export class PortPlayer implements PlayerAdapter {
  private ev = new Emitter()
  private st: VideoState = { t: 'state', ready: false, time: 0, duration: 0, paused: true, rate: 1, buffering: false }
  private at = performance.now()
  private nextId = 1
  private waiting = new Map<number, (ok: boolean) => void>()
  ready = false
  onPresence?: (hasVideo: boolean) => void

  constructor(private port: chrome.runtime.Port) {
    port.onMessage.addListener((m: ToPanel) => {
      if (m.t === 'state') {
        this.st = m
        this.at = performance.now()
        this.onPresence?.(m.ready)
        if (m.ready && !this.ready) {
          this.ready = true
          this.ev.emit({ type: 'ready' })
        } else if (!m.ready && this.ready) this.ready = false
      } else if (m.t === 'evt') {
        this.st = {
          ...this.st,
          time: m.time,
          rate: m.rate,
          paused: m.type === 'pause' || m.type === 'ended' ? true : m.type === 'play' ? false : this.st.paused,
        }
        this.at = performance.now()
        if (m.type === 'seek') this.ev.emit({ type: 'seek', time: m.time })
        else if (m.type === 'rate') this.ev.emit({ type: 'rate', rate: m.rate })
        else this.ev.emit({ type: m.type })
      } else if (m.t === 'res') {
        this.waiting.get(m.id)?.(m.ok)
        this.waiting.delete(m.id)
      }
    })
    port.onDisconnect.addListener(() => {
      this.ready = false
      for (const done of this.waiting.values()) done(true)
      this.waiting.clear()
    })
  }

  private send(m: ToContent) {
    try {
      this.port.postMessage(m)
    } catch {
      /* the page went away; the panel reconnects on the next load */
    }
  }
  private cmd(c: 'play' | 'pause' | 'seek' | 'rate', v?: number): Promise<boolean> {
    const id = this.nextId++
    return new Promise((resolve) => {
      this.waiting.set(id, resolve)
      this.send({ t: 'cmd', id, c, v })
      setTimeout(() => {
        if (this.waiting.delete(id)) resolve(false)
      }, 4000)
    })
  }

  getTime() {
    if (this.st.paused || this.st.buffering) return this.st.time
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
  play() {
    this.st = { ...this.st, paused: false }
    return this.cmd('play')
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
  destroy() {}
}
