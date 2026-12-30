// Content script. Injected into every frame of the party's tab (and again after it reloads).
// - finds the film in this frame and passes play/pause/seek and ads to the party
// - tells where big embedded players come from, in case we can't look into them
// - shows the floating mini window on the page when asked (only the page itself, not its frames)
import { VIDEO_PORT, type ToContent, type ToPanel, type ToWorker } from './bridge'
import { area, findAll, visible } from './dom'
import { Film, type FilmEvent } from './film'
import { float, type Float } from './float'
import { compare } from './page'

type W = Window & { __cueupLoaded?: boolean; __cueupConnect?: () => void }
const w = window as W

if (w.__cueupLoaded) w.__cueupConnect?.()
else {
  w.__cueupLoaded = true
  boot()
}

function boot() {
  const top = window === window.top
  let port: chrome.runtime.Port | null = null
  let film: Film | null = null
  let mini: Float | null = null
  let timers: ReturnType<typeof setInterval>[] = []
  let frames: string[] = []
  let told = ''
  /** Embedded frames we asked to be let into, and how often. */
  let asked = new Map<HTMLIFrameElement, { src: string; at: number; n: number }>()

  const post = (m: ToPanel) => {
    try {
      port?.postMessage(m)
    } catch {
      /* the party is gone */
    }
  }

  const state = (): ToPanel => {
    const v = film?.video
    const finite = (n: number) => (Number.isFinite(n) ? n : 0)
    return {
      t: 'state',
      ready: !!film?.ready,
      time: film?.time ?? 0,
      duration: finite(film?.length ?? 0),
      paused: film?.paused ?? true,
      rate: v?.playbackRate ?? 1,
      buffering: !!film?.buffering || (!!v?.seeking && !film?.ad),
      ad: !!film?.ad,
      through: !!film?.through,
      gen: film?.gen ?? 0,
      score: film?.score ?? 0,
      main: !!film?.main,
      url: location.href,
      frames,
    }
  }

  /** With a film: always. Without one: only what's new, a page can have dozens of frames. */
  const report = (force = false) => {
    const m = state()
    const s = JSON.stringify(m)
    if (!force && !film?.video && s === told) return
    told = s
    post(m)
  }

  const onFilm = (type: FilmEvent, time: number) => {
    post({ t: 'evt', type, time, rate: film?.video?.playbackRate ?? 1 })
    report()
  }

  const run = async (m: Extract<ToContent, { t: 'cmd' }>) => {
    let ok = true
    const v = film?.video
    // The ad runs on its own. What the party wants comes after it.
    if (v && film?.steerable()) {
      if (m.c === 'play') {
        try {
          await v.play()
        } catch (err) {
          ok = !(err instanceof DOMException && err.name === 'NotAllowedError')
        }
      } else if (m.c === 'pause') {
        film.rest()
        v.pause()
      } else if (m.c === 'seek' && typeof m.v === 'number') v.currentTime = m.v
      else if (m.c === 'rate' && typeof m.v === 'number') v.playbackRate = m.v
    }
    post({ t: 'res', id: m.id, ok })
    film?.tick()
    report()
  }

  // ---------------------------------------------------------------- frames in here

  const letIn = () => {
    const m: ToWorker = { t: 'cueup:inject' }
    chrome.runtime.sendMessage(m).catch(() => {})
  }

  /** Players often sit in a frame, and that often comes later or changes with the next episode. */
  const lookAtFrames = () => {
    const now = performance.now()
    const mine = film?.length ? film.score / 2 : 0
    const from = new Set<string>()
    const next: typeof asked = new Map()
    let ask = false
    for (const f of findAll<HTMLIFrameElement>('iframe')) {
      if (!visible(f)) continue
      const size = area(f)
      if (size < innerWidth * innerHeight * 0.15) continue
      const old = asked.get(f)
      const a = old?.src === f.src ? old : { src: f.src, at: now, n: 0 }
      next.set(f, a)
      // It loads at its own pace. Try right away, and twice more a bit later.
      if (now - a.at >= [0, 2000, 7000][a.n]) {
        a.n++
        ask = true
      }
      try {
        const u = new URL(f.src)
        if (/^https?:$/.test(u.protocol) && u.origin !== location.origin && size > mine) from.add(u.origin)
      } catch {
        /* about:blank and the like */
      }
    }
    asked = next
    frames = [...from].slice(0, 5)
    if (ask) letIn()
  }
  const onLoad = (e: Event) => {
    if (e.target instanceof HTMLIFrameElement && area(e.target) > 0) letIn()
  }

  // ---------------------------------------------------------------- connection

  const stop = () => {
    timers.forEach(clearInterval)
    timers = []
    document.removeEventListener('load', onLoad, true)
    film?.stop()
    film = null
    mini?.show(false, 'off')
    told = ''
    asked = new Map()
    port = null
  }

  const connect = () => {
    if (port) return
    let p: chrome.runtime.Port
    try {
      p = chrome.runtime.connect({ name: VIDEO_PORT })
    } catch {
      return // the extension was updated, this copy is from before
    }
    port = p
    const f = new Film(
      onFilm,
      () => report(),
      (a, b) => compare(a, b) === 'same',
    )
    film = f
    p.onMessage.addListener((m: ToContent) => {
      if (m.t === 'cmd') void run(m)
      else if (m.t === 'length') f.setPartyLength(m.v)
      else if (m.t === 'mini' && top) {
        mini ??= float()
        mini.show(m.show, m.mode)
      } else if (m.t === 'end') {
        p.disconnect()
        if (port === p) stop()
      }
    })
    p.onDisconnect.addListener(() => {
      void chrome.runtime.lastError
      if (port === p) stop()
    })
    document.addEventListener('load', onLoad, true)
    f.tick()
    lookAtFrames()
    report(true)
    timers = [setInterval(() => f.tick(), 250), setInterval(() => report(), 500), setInterval(lookAtFrames, 1000)]
  }

  w.__cueupConnect = connect
  connect()
}
