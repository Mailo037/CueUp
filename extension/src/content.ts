// Content script. Injected only when you click the CueUp icon on a page (activeTab).
// It finds the page's main <video>, shows the CueUp panel, and passes play/pause/seek
// between the video and the panel. The party itself runs inside the panel.
import { encodeParams, type OverlayParams, type ToContent, type ToOverlay } from './bridge'

type Api = { start: (p: OverlayParams) => void }
type W = Window & { __cueup?: OverlayParams; __cueupApi?: Api }
const w = window as W
let stopCurrent: (() => void) | null = null

if (w.__cueupApi) {
  if (w.__cueup) w.__cueupApi.start(w.__cueup)
} else {
  w.__cueupApi = { start }
  if (w.__cueup) start(w.__cueup)
}

function start(params: OverlayParams) {
  stopCurrent?.()
  document.getElementById('cueup-host')?.remove()

  // ---- the panel ----
  const host = document.createElement('div')
  host.id = 'cueup-host'
  const shadow = host.attachShadow({ mode: 'closed' })
  const style = document.createElement('style')
  style.textContent = `
    :host { all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; }
    iframe { display: block; width: 340px; height: min(520px, calc(100vh - 32px)); border: 0; border-radius: 16px;
      box-shadow: 0 18px 60px rgba(0,0,0,.45); background: transparent; color-scheme: normal; }
    iframe.min { height: 60px; }
    @media (max-width: 420px) { iframe { width: calc(100vw - 32px); } }`
  const frame = document.createElement('iframe')
  frame.allow = 'clipboard-write; autoplay'
  frame.title = 'CueUp'
  frame.src = chrome.runtime.getURL('overlay.html') + '#' + encodeParams(params)
  shadow.append(style, frame)
  document.documentElement.appendChild(host)

  const channel = new MessageChannel()
  const port = channel.port1
  frame.addEventListener('load', () => {
    frame.contentWindow?.postMessage({ type: 'cueup:port' }, new URL(frame.src).origin, [channel.port2])
  }, { once: true })
  const post = (m: ToOverlay) => port.postMessage(m)

  // ---- the video ----
  let video: HTMLVideoElement | null = null
  let detach = () => {}
  let buffering = false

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

  const state = (): ToOverlay => ({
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
  follow()
  const follower = setInterval(follow, 1500)
  const ticker = setInterval(() => post(state()), 500)

  port.onmessage = async (e: MessageEvent<ToContent>) => {
    const m = e.data
    if (m.t === 'size') frame.classList.toggle('min', m.minimized)
    if (m.t === 'close') stop()
    if (m.t !== 'cmd') return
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
  port.start()

  // In fullscreen only the fullscreen element is visible, so the panel moves into it.
  const onFullscreen = () => {
    const fs = document.fullscreenElement
    const target = fs && fs.tagName !== 'VIDEO' ? fs : document.documentElement
    if (host.parentElement !== target) target.appendChild(host)
  }
  document.addEventListener('fullscreenchange', onFullscreen)

  stopCurrent = stop
  function stop() {
    stopCurrent = null
    clearInterval(follower)
    clearInterval(ticker)
    detach()
    document.removeEventListener('fullscreenchange', onFullscreen)
    port.close()
    host.remove()
  }
}
