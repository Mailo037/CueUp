// The mini window on the page: an iframe with mini.html in it, held in a corner.
import type { MiniMode } from './bridge'

export type Float = { show: (on: boolean, mode: MiniMode) => void }

const CARD: [number, number] = [340, 480]
const BUBBLE: [number, number] = [60, 60]
const NOTE_WIDTH = 300

export function float(): Float {
  let host: HTMLDivElement | null = null
  let frame: HTMLIFrameElement | null = null
  /** Where you dragged it. On a smaller window it moves in, but the place is not forgotten. */
  let pos = { right: 20, bottom: 20 }
  let mode: MiniMode = 'bubble'
  /** The small round button has something to say and needs this much height. */
  let note = 0
  chrome.storage.local
    .get('miniPos')
    .then((r) => {
      const p = r.miniPos as Partial<typeof pos> | undefined
      if (typeof p?.right === 'number' && typeof p.bottom === 'number') pos = { right: p.right, bottom: p.bottom }
      place()
    })
    .catch(() => {})

  const size = (): [number, number] => (mode === 'open' ? CARD : note ? [NOTE_WIDTH, note] : BUBBLE)
  const inside = () => {
    const [w, h] = size()
    return {
      right: Math.min(Math.max(pos.right, 8), Math.max(8, innerWidth - w - 8)),
      bottom: Math.min(Math.max(pos.bottom, 8), Math.max(8, innerHeight - Math.min(h, innerHeight - 32) - 8)),
    }
  }

  const place = () => {
    if (!host || !frame) return
    const [w, h] = size()
    const at = inside()
    host.style.right = at.right + 'px'
    host.style.bottom = at.bottom + 'px'
    frame.style.width = w + 'px'
    frame.style.height = `min(${h}px, calc(100vh - 32px))`
    host.dataset.round = String(mode === 'bubble' && !note)
  }

  const onMessage = (e: MessageEvent) => {
    if (!frame || e.source !== frame.contentWindow) return
    const d = e.data as { type?: string; dx?: number; dy?: number; h?: number }
    if (d?.type === 'cueup:drag' && typeof d.dx === 'number' && typeof d.dy === 'number') {
      const at = inside()
      pos = { right: at.right - d.dx, bottom: at.bottom - d.dy }
      place()
    } else if (d?.type === 'cueup:drag-end') chrome.storage.local.set({ miniPos: pos }).catch(() => {})
    else if (d?.type === 'cueup:note' && typeof d.h === 'number') {
      note = Math.max(0, Math.min(360, Math.ceil(d.h)))
      place()
    }
  }

  // In fullscreen only the fullscreen element is visible, so the mini window moves into it.
  // Not possible for a bare video or another page in a frame: nothing inside those is shown.
  const onFullscreen = () => {
    if (!host) return
    const fs = document.fullscreenElement
    const target = fs && !/^(VIDEO|IFRAME)$/.test(fs.tagName) ? fs : document.documentElement
    if (host.parentElement !== target) target.appendChild(host)
  }

  const hide = () => {
    host?.remove()
    host = null
    frame = null
    note = 0
    removeEventListener('message', onMessage)
    removeEventListener('resize', place)
    document.removeEventListener('fullscreenchange', onFullscreen)
  }

  const show = (on: boolean, next: MiniMode) => {
    mode = next
    if (!on) return hide()
    if (!host) {
      host = document.createElement('div')
      host.id = 'cueup-mini'
      const shadow = host.attachShadow({ mode: 'closed' })
      const style = document.createElement('style')
      style.textContent = `
        :host { all: initial; position: fixed; z-index: 2147483647; }
        iframe { display: block; border: 0; border-radius: 18px; background: transparent; color-scheme: normal;
          box-shadow: 0 1px 2px rgba(0,0,0,.12), 0 20px 60px -12px rgba(0,0,0,.45);
          transition: width .45s cubic-bezier(.16,1,.3,1), height .45s cubic-bezier(.16,1,.3,1), border-radius .45s cubic-bezier(.16,1,.3,1); }
        :host([data-round="true"]) iframe { border-radius: 50%; }
        @media (prefers-reduced-motion: reduce) { iframe { transition: none; } }`
      frame = document.createElement('iframe')
      frame.title = 'CueUp'
      frame.allow = 'clipboard-write'
      frame.src = chrome.runtime.getURL('mini.html')
      shadow.append(style, frame)
      document.documentElement.appendChild(host)
      addEventListener('message', onMessage)
      addEventListener('resize', place)
      document.addEventListener('fullscreenchange', onFullscreen)
      onFullscreen()
    }
    place()
  }

  return { show }
}
