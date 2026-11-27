// Content script. Injected into the tab of a party (and again after it reloads).
// - finds the page's main <video> and passes play/pause/seek to the party host
// - shows the floating mini window on the page when asked
import { VIDEO_PORT, type MiniMode, type ToContent, type ToPanel } from './bridge'

type W = Window & { __cueupLoaded?: boolean; __cueupConnect?: () => void }
const w = window as W

if (w.__cueupLoaded) w.__cueupConnect?.()
else {
  w.__cueupLoaded = true
  boot()
}

function boot() {
  let port: chrome.runtime.Port | null = null
  let video: HTMLVideoElement | null = null
  let detach = () => {}
  let buffering = false
  let timers: ReturnType<typeof setInterval>[] = []

  const post = (m: ToPanel) => {
    try {
      port?.postMessage(m)
    } catch {
      /* host is gone */
    }
  }

  // ---------------------------------------------------------------- the video

  const pick = (): HTMLVideoElement | null => {
    let best: HTMLVideoElement | null = null
    let bestArea = 0
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect()
      const area = r.width * r.height * (v.duration > 0 ? 2 : 1)
      if (area > bestArea) {
        best = v
        bestArea = area
      }
    }
    return best
  }

  const state = (): ToPanel => ({
    t: 'state',
    ready: !!video && video.readyState >= 1,
    time: video?.currentTime ?? 0,
    duration: video && Number.isFinite(video.duration) ? video.duration : 0,
    paused: video ? video.paused || video.ended : true,
    rate: video?.playbackRate ?? 1,
    buffering: buffering || !!video?.seeking,
  })

  const attach = (v: HTMLVideoElement) => {
    detach()
    video = v
    const evt = (type: 'play' | 'pause' | 'seek' | 'rate' | 'ended') => () => {
      if (type === 'pause' && v.ended) return
      post({ t: 'evt', type, time: v.currentTime, rate: v.playbackRate })
      post(state())
    }
    const handlers: [string, () => void][] = [
      ['play', evt('play')],
      ['pause', evt('pause')],
      ['seeked', evt('seek')],
      ['ratechange', evt('rate')],
      ['ended', evt('ended')],
      ['loadedmetadata', () => post(state())],
      ['seeking', () => post(state())],
      ['waiting', () => (buffering = true)],
      ['playing', () => (buffering = false)],
      ['canplay', () => (buffering = false)],
    ]
    for (const [n, h] of handlers) v.addEventListener(n, h)
    detach = () => {
      for (const [n, h] of handlers) v.removeEventListener(n, h)
      video = null
    }
    post(state())
  }

  // Sites swap their <video> element (next episode, ads). Keep following the main one.
  const follow = () => {
    const v = pick()
    if (v && v !== video) attach(v)
    else if (video && !video.isConnected) {
      detach()
      post(state())
    }
  }

  const run = async (m: Extract<ToContent, { t: 'cmd' }>) => {
    let ok = true
    const v = video
    if (v) {
      if (m.c === 'play') {
        try {
          await v.play()
        } catch (err) {
          ok = !(err instanceof DOMException && err.name === 'NotAllowedError')
        }
      } else if (m.c === 'pause') v.pause()
      else if (m.c === 'seek' && typeof m.v === 'number') v.currentTime = m.v
      else if (m.c === 'rate' && typeof m.v === 'number') v.playbackRate = m.v
    } else ok = false
    post({ t: 'res', id: m.id, ok })
    post(state())
  }

  // ---------------------------------------------------------------- the mini window

  let host: HTMLDivElement | null = null
  let frame: HTMLIFrameElement | null = null
  let pos = { right: 20, bottom: 20 }
  chrome.storage.local
    .get('miniPos')
    .then((r) => {
      if (r.miniPos) pos = r.miniPos as typeof pos
      place()
    })
    .catch(() => {})

  const SIZE: Record<MiniMode, [number, number]> = { open: [340, 480], bubble: [60, 60], off: [0, 0] }

  const place = () => {
    if (!host) return
    const [wdt, hgt] = SIZE[(host.dataset.mode as MiniMode) || 'bubble']
    pos.right = Math.min(Math.max(pos.right, 8), Math.max(8, innerWidth - wdt - 8))
    pos.bottom = Math.min(Math.max(pos.bottom, 8), Math.max(8, innerHeight - hgt - 8))
    host.style.right = pos.right + 'px'
    host.style.bottom = pos.bottom + 'px'
  }

  const onFrameMessage = (e: MessageEvent) => {
    if (!frame || e.source !== frame.contentWindow) return
    const d = e.data as { type?: string; dx?: number; dy?: number }
    if (d?.type === 'cueup:drag' && typeof d.dx === 'number' && typeof d.dy === 'number') {
      pos = { right: pos.right - d.dx, bottom: pos.bottom - d.dy }
      place()
    } else if (d?.type === 'cueup:drag-end') chrome.storage.local.set({ miniPos: pos }).catch(() => {})
  }

  // In fullscreen only the fullscreen element is visible, so the mini window moves into it.
  const onFullscreen = () => {
    if (!host) return
    const fs = document.fullscreenElement
    const target = fs && fs.tagName !== 'VIDEO' ? fs : document.documentElement
    if (host.parentElement !== target) target.appendChild(host)
  }

  const showMini = (show: boolean, mode: MiniMode) => {
    if (!show) {
      host?.remove()
      host = null
      frame = null
      removeEventListener('message', onFrameMessage)
      document.removeEventListener('fullscreenchange', onFullscreen)
      return
    }
    if (!host) {
      host = document.createElement('div')
      host.id = 'cueup-mini'
      const shadow = host.attachShadow({ mode: 'closed' })
      const style = document.createElement('style')
      style.textContent = `
        :host { all: initial; position: fixed; z-index: 2147483647; }
        iframe { display: block; border: 0; width: 340px; height: min(480px, calc(100vh - 32px));
          border-radius: 18px; background: transparent; color-scheme: normal;
          box-shadow: 0 1px 2px rgba(0,0,0,.12), 0 20px 60px -12px rgba(0,0,0,.45);
          transition: width .45s cubic-bezier(.16,1,.3,1), height .45s cubic-bezier(.16,1,.3,1), border-radius .45s cubic-bezier(.16,1,.3,1); }
        :host([data-mode="bubble"]) iframe { width: 60px; height: 60px; border-radius: 50%; }
        @media (prefers-reduced-motion: reduce) { iframe { transition: none; } }`
      frame = document.createElement('iframe')
      frame.title = 'CueUp'
      frame.allow = 'clipboard-write'
      frame.src = chrome.runtime.getURL('mini.html')
      shadow.append(style, frame)
      document.documentElement.appendChild(host)
      addEventListener('message', onFrameMessage)
      document.addEventListener('fullscreenchange', onFullscreen)
      onFullscreen()
    }
    host.dataset.mode = mode
    place()
  }
  addEventListener('resize', place)

  // ---------------------------------------------------------------- connection

  const stop = () => {
    timers.forEach(clearInterval)
    timers = []
    detach()
    showMini(false, 'off')
    port = null
  }

  const connect = () => {
    if (port) return
    const p = chrome.runtime.connect({ name: VIDEO_PORT })
    port = p
    p.onMessage.addListener((m: ToContent) => {
      if (m.t === 'cmd') void run(m)
      else if (m.t === 'mini') showMini(m.show, m.mode)
      else if (m.t === 'end') {
        p.disconnect()
        stop()
      }
    })
    p.onDisconnect.addListener(() => {
      void chrome.runtime.lastError
      if (port === p) stop()
    })
    follow()
    post(state())
    timers = [setInterval(follow, 1500), setInterval(() => post(state()), 500)]
  }

  w.__cueupConnect = connect
  connect()
}
