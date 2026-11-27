// Same-browser transport over BroadcastChannel. No network, no setup.
// Used for local testing (`?net=local`) and the automated tests.
import { randomId } from '../lib/code'
import { Listeners, type Transport } from './transport'

type Frame = { from: string; to?: string; kind: 'hello' | 'here' | 'beat' | 'bye' | 'msg'; data?: unknown }

const BEAT_MS = 1500
const TIMEOUT_MS = 5000

export function localTransport(room: string): Transport {
  const selfId = randomId(12)
  const bc = new BroadcastChannel('cueup:' + room)
  const seen = new Map<string, number>()
  const events = new Listeners()
  let open = true

  const post = (f: Omit<Frame, 'from'>) => {
    if (open) bc.postMessage({ ...f, from: selfId })
  }

  bc.onmessage = (e: MessageEvent<Frame>) => {
    const f = e.data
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
  }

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
    leave() {
      bye()
      open = false
      clearInterval(beat)
      removeEventListener('pagehide', bye)
      bc.close()
    },
  }
}
