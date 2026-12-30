// Plays a file from someone else's computer as if it were a normal video address.
//
// The player asks for byte ranges (that is how seeking works). The service worker answers
// those requests and asks this page for the bytes, and this page gets them from the owner.
import type { LocalMedia } from './media'
import { randomId } from './code'

type Reader = (start: number, end: number) => Promise<ArrayBuffer>

/** Tells the service worker which tab a request belongs to. */
const TAB = randomId(10)
const readers = new Map<string, Reader>()
let listening = false

function listen(sw: ServiceWorkerContainer) {
  if (listening) return
  listening = true
  sw.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as { t?: string; tab?: string; key?: string; start?: number; end?: number } | null
    const port = e.ports[0]
    if (!d || d.t !== 'cueup-read' || d.tab !== TAB || !port) return
    const read = readers.get(d.key ?? '')
    if (!read || typeof d.start !== 'number' || typeof d.end !== 'number') return port.postMessage({ buf: null })
    read(d.start, d.end).then(
      (buf) => port.postMessage({ buf }, [buf]),
      () => port.postMessage({ buf: null }),
    )
  })
  sw.startMessages()
  // A service worker that hears nothing for a while gets stopped. Keep it awake while we stream.
  setInterval(() => {
    if (readers.size) sw.controller?.postMessage({ t: 'keepalive' })
  }, 10_000)
}

async function controlled(sw: ServiceWorkerContainer): Promise<boolean> {
  if (sw.controller) return true
  let reg: ServiceWorkerRegistration
  try {
    await sw.register('/sw.js')
    reg = await sw.ready
  } catch {
    return false
  }
  if (sw.controller) return true
  return new Promise((done) => {
    const finish = () => {
      clearTimeout(timer)
      done(!!sw.controller)
    }
    const timer = setTimeout(finish, 3000)
    sw.addEventListener('controllerchange', finish, { once: true })
    // After a hard reload (Shift + reload) the page runs without its service worker, until it takes over.
    reg.active?.postMessage({ t: 'claim' })
  })
}

/** An address the player can load, or null when this browser can't stream (then load it whole). */
export async function streamUrl(m: LocalMedia, read: Reader): Promise<{ url: string; stop: () => void } | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !isSecureContext) return null
  const sw = navigator.serviceWorker
  if (!(await controlled(sw))) return null
  listen(sw)
  const key = randomId(10)
  readers.set(key, read)
  const q = new URLSearchParams({ size: String(m.size), type: m.mime })
  return {
    url: `/__cueup/file/${TAB}/${key}/${encodeURIComponent(m.name)}?${q}`,
    stop: () => readers.delete(key),
  }
}
