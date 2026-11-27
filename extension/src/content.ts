// Content script. Injected when you start or join a party from the CueUp side panel.
// It finds the page's main <video> and passes play/pause/seek between the video and
// the side panel. It adds nothing to the page itself.
import { PORT_NAME, type ToContent, type ToPanel } from './bridge'

type W = Window & { __cueupLoaded?: boolean }
const w = window as W
let stopCurrent: (() => void) | null = null

if (!w.__cueupLoaded) {
  w.__cueupLoaded = true
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name === PORT_NAME) serve(port)
  })
}

function serve(port: chrome.runtime.Port) {
  // One side panel at a time: a new connection replaces the old one.
  stopCurrent?.()
  let video: HTMLVideoElement | null = null
  let detach = () => {}
  let buffering = false
  let open = true

  const post = (m: ToPanel) => {
    if (!open) return
    try {
      port.postMessage(m)
    } catch {
      stop()
    }
  }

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
  follow()
  const follower = setInterval(follow, 1500)
  const ticker = setInterval(() => post(state()), 500)

  port.onMessage.addListener(async (m: ToContent) => {
    if (m?.t !== 'cmd') return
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
  })
  port.onDisconnect.addListener(() => stop())

  function stop() {
    if (!open) return
    open = false
    clearInterval(follower)
    clearInterval(ticker)
    detach()
    try {
      port.disconnect()
    } catch {
      /* already closed */
    }
    if (stopCurrent === stop) stopCurrent = null
  }
  stopCurrent = stop
}
