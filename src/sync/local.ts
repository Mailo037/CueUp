// Same-browser transport over BroadcastChannel. No network, no setup.
// Used for local testing (`?net=local`) and the automated tests.
// The browser tests also need the website and the extension in one party. Those can't share a
// BroadcastChannel, so with VITE_LOCAL_BUS set the messages go through the test server instead.
import { randomId } from '../lib/code'
import { Listeners, type Transport } from './transport'

type Frame = {
  from: string
  to?: string
  kind: 'hello' | 'here' | 'beat' | 'bye' | 'msg' | 'req' | 'res'
  data?: unknown
  /** Request id, for byte requests and their answers. */
  rid?: string
  err?: string
}

const BEAT_MS = 1500
const TIMEOUT_MS = 5000

type Bus = { post: (f: Frame) => void; close: () => void }

function bus(room: string, on: (f: Frame) => void): Bus {
  const server = import.meta.env.VITE_LOCAL_BUS as string | undefined
  if (!server) {
    const bc = new BroadcastChannel('cueup:' + room)
    bc.onmessage = (e: MessageEvent<Frame>) => on(e.data)
    return { post: (f) => bc.postMessage(f), close: () => bc.close() }
  }
  const url = `${server}/${room}`
  const events = new EventSource(url)
  // Pieces of files are the only data that isn't JSON anyway.
  events.onmessage = (e: MessageEvent<string>) => {
    const f = JSON.parse(e.data) as Frame & { b64?: string }
    if (f.b64 !== undefined) f.data = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)).buffer
    on(f)
  }
  let queue: Promise<unknown> = new Promise((ok) => (events.onopen = ok))
  return {
    post(f) {
      const { data } = f
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : null
      const b64 = bytes && btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
      const body = JSON.stringify(b64 === null ? f : { ...f, data: undefined, b64 })
      queue = queue.then(() => fetch(url, { method: 'POST', body, keepalive: f.kind === 'bye' })).catch(() => {})
    },
    close: () => void queue.then(() => events.close()),
  }
}

export function localTransport(room: string): Transport {
  const selfId = randomId(12)
  const seen = new Map<string, number>()
  const events = new Listeners()
  let open = true
  let serve: ((req: unknown, from: string) => Promise<ArrayBuffer>) | null = null
  const waiting = new Map<string, { ok: (b: ArrayBuffer) => void; fail: (e: Error) => void }>()

  const post = (f: Omit<Frame, 'from'>) => {
    if (open) line.post({ ...f, from: selfId })
  }

  const line = bus(room, (f) => {
    if (!f || f.from === selfId || (f.to && f.to !== selfId)) return
    if (f.kind === 'bye') {
      if (seen.delete(f.from)) events.emit('leave', f.from)
      return
    }
    if (!seen.has(f.from)) {
      seen.set(f.from, Date.now())
      events.emit('join', f.from)
      if (f.kind === 'hello') post({ to: f.from, kind: 'here' })
    }
    seen.set(f.from, Date.now())
    if (f.kind === 'msg') events.emit('message', f.data, f.from)
    if (f.kind === 'req' && f.rid) {
      const rid = f.rid
      if (!serve) return post({ to: f.from, kind: 'res', rid, err: 'no handler' })
      serve(f.data, f.from).then(
        (buf) => post({ to: f.from, kind: 'res', rid, data: buf }),
        (e: unknown) => post({ to: f.from, kind: 'res', rid, err: String(e) }),
      )
    }
    if (f.kind === 'res' && f.rid) {
      const w = waiting.get(f.rid)
      waiting.delete(f.rid)
      if (!w) return
      if (f.data instanceof ArrayBuffer) w.ok(f.data)
      else w.fail(new Error(f.err ?? 'failed'))
    }
  })

  const beat = setInterval(() => {
    post({ kind: 'beat' })
    const now = Date.now()
    for (const [id, t] of seen) {
      if (now - t > TIMEOUT_MS) {
        seen.delete(id)
        events.emit('leave', id)
      }
    }
  }, BEAT_MS)

  const bye = () => post({ kind: 'bye' })
  addEventListener('pagehide', bye)
  // Say hello after the caller had a chance to attach listeners.
  setTimeout(() => post({ kind: 'hello' }), 0)

  return {
    selfId,
    send: (data, to) => post({ kind: 'msg', data, to }),
    on: (event, cb) => events.on(event, cb),
    ping: async () => 1,
    health: () => (typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'ok'),
    fetchBytes: (peerId, req, timeoutMs = 30_000, signal) =>
      new Promise((ok, fail) => {
        const rid = randomId(12)
        const timer = setTimeout(() => {
          waiting.delete(rid)
          fail(new Error('timeout'))
        }, timeoutMs)
        waiting.set(rid, {
          ok: (b) => (clearTimeout(timer), ok(b)),
          fail: (e) => (clearTimeout(timer), fail(e)),
        })
        signal?.addEventListener('abort', () => {
          clearTimeout(timer)
          if (waiting.delete(rid)) fail(new Error('aborted'))
        })
        post({ to: peerId, kind: 'req', rid, data: req })
      }),
    serveBytes(handler) {
      serve = handler
    },
    leave() {
      bye()
      open = false
      clearInterval(beat)
      removeEventListener('pagehide', bye)
      line.close()
    },
  }
}
