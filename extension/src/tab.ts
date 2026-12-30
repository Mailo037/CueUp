// The tab of the party, as the party sees it: many frames, one of them with the film.
import type { ToContent, ToPanel, VideoState } from './bridge'
import { NOTHING, PortPlayer } from './portPlayer'

type Port = chrome.runtime.Port
type Frame = { port: Port; top: boolean; st: VideoState }

/** Another frame has to show this much more video to take over. */
const CLEARLY = 1.5
/** Longer than this is no ad. */
const AD_MAX = 120

export class Tab {
  readonly player = new PortPlayer((m) => this.current && this.send(this.current.port, m))
  private frames = new Map<Port, Frame>()
  private current: Frame | null = null
  private length = 0

  constructor(
    private changed: () => void,
    /** Something else started on the same page, without a new address. */
    private onFilm: (time: number, paused: boolean) => void,
  ) {}

  get connected() {
    return this.frames.size > 0
  }
  /** The film, or null while there is none. */
  get film(): VideoState | null {
    return this.current?.st ?? null
  }
  /** Address of the page itself, not of a frame in it. */
  get url(): string {
    for (const f of this.frames.values()) if (f.top) return f.st.url
    return ''
  }
  /** Where big players come from that we can't see into. */
  get outside(): string[] {
    const inside = new Set<string>()
    const all = new Set<string>()
    for (const f of this.frames.values()) {
      f.st.frames.forEach((o) => all.add(o))
      try {
        inside.add(new URL(f.st.url).origin)
      } catch {
        /* no address yet */
      }
    }
    return [...all].filter((o) => !inside.has(o))
  }

  add(port: Port) {
    const f: Frame = { port, top: port.sender?.frameId === 0, st: { ...NOTHING, url: port.sender?.url ?? '' } }
    this.frames.set(port, f)
    port.onMessage.addListener((m: ToPanel) => this.onMessage(f, m))
    port.onDisconnect.addListener(() => {
      if (!this.frames.delete(port)) return
      if (this.current === f) this.pick()
      this.changed()
    })
    if (this.length) this.send(port, { t: 'length', v: this.length })
    this.changed()
  }

  /** How long the film is for the others. Helps to tell an ad before the film from the film. */
  setLength(v: number) {
    if (v === this.length) return
    this.length = v
    for (const p of this.frames.keys()) this.send(p, { t: 'length', v })
  }

  showMini(m: Extract<ToContent, { t: 'mini' }>) {
    for (const f of this.frames.values()) if (f.top) this.send(f.port, m)
  }

  /** Let go of the page. */
  release() {
    const ports = [...this.frames.keys()]
    this.frames.clear()
    this.current = null
    this.player.reset()
    for (const p of ports) {
      this.send(p, { t: 'end' })
      p.disconnect()
    }
  }

  private send(port: Port, m: ToContent) {
    try {
      port.postMessage(m)
    } catch {
      /* that frame is gone */
    }
  }

  private onMessage(f: Frame, m: ToPanel) {
    if (!this.frames.has(f.port)) return
    if (m.t !== 'state') {
      if (f !== this.current) return
      this.player.feed(m, this.ad)
      if (m.t === 'evt' && m.type === 'film') this.onFilm(m.time, f.st.paused)
      return
    }
    f.st = m
    this.pick()
    // First find out which film this is. The player gets steered as soon as it says it is ready.
    this.changed()
    if (this.current) this.player.feed(this.current.st, this.ad)
  }

  /** Follow the frame that shows the film. */
  private pick() {
    let best: Frame | null = null
    for (const f of this.frames.values()) if (f.st.score > (best?.st.score ?? 0)) best = f
    const cur = this.current && this.frames.has(this.current.port) ? this.current : null
    // Hidden for a moment (a banner over it, another view of the player) is not gone.
    const keep = cur && (!best || best === cur || this.isAdOver(cur, best) || best.st.score < cur.st.score * CLEARLY)
    const next = keep ? (cur.st.score > 0 || cur.st.ready ? cur : null) : best
    if (next === this.current) return
    this.current = next
    this.player.reset()
  }

  /** A short clip in a frame of its own, over the film that waits for it. */
  private isAdOver(film: Frame, other: Frame): boolean {
    const d = other.st.duration
    if (film === other || other.st.paused || !d || d > AD_MAX || other.st.score < film.st.score * 0.4) return false
    return film.st.duration > d * 2 && film.st.paused
  }

  /** Is an ad on, in the player or in a frame over it? */
  get ad(): boolean {
    const cur = this.current
    if (!cur) return false
    if (cur.st.ad) return true
    for (const f of this.frames.values()) if (this.isAdOver(cur, f)) return true
    return false
  }
}
