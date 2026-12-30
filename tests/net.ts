// An in-memory network for tests. Messages arrive on the next microtask, like a real (fast)
// channel. Single connections can be cut, to play through networks that don't let two people meet.
import { Emitter, type PlayerAdapter } from '../src/player/types'
import { Party, type PartyOptions } from '../src/sync/party'
import { Listeners, type BytesRequest, type Health, type Transport } from '../src/sync/transport'

type Serve = (req: unknown, from: string) => Promise<ArrayBuffer>
type Peer = { ev: Listeners; serve?: Serve; health: Health }

export class Net {
  peers = new Map<string, Peer>()
  private cuts = new Set<string>()
  /** Everything that was sent, for tests that look at the wire. */
  log: { from: string; to: string; data: Record<string, unknown> }[] = []
  requests: BytesRequest[] = []
  /** Set to slow down byte requests. */
  serveBytes: ((req: BytesRequest, answer: () => Promise<ArrayBuffer>, signal?: AbortSignal) => Promise<ArrayBuffer>) | null = null

  private key = (a: string, b: string) => [a, b].sort().join('|')
  linked = (a: string, b: string) => !this.cuts.has(this.key(a, b))

  /** These two can't reach each other. */
  cut(a: string, b: string) {
    if (!this.linked(a, b)) return
    this.cuts.add(this.key(a, b))
    if (this.peers.has(a) && this.peers.has(b)) {
      this.peers.get(a)!.ev.emit('leave', b)
      this.peers.get(b)!.ev.emit('leave', a)
    }
  }
  join(a: string, b: string) {
    if (!this.cuts.delete(this.key(a, b))) return
    if (this.peers.has(a) && this.peers.has(b)) {
      this.peers.get(a)!.ev.emit('join', b)
      this.peers.get(b)!.ev.emit('join', a)
    }
  }

  connect(id: string): Transport {
    const me: Peer = { ev: new Listeners(), health: 'ok' }
    const others = [...this.peers.keys()]
    this.peers.set(id, me)
    queueMicrotask(() => {
      for (const o of others) {
        if (!this.linked(o, id) || !this.peers.has(o)) continue
        this.peers.get(o)!.ev.emit('join', id)
        me.ev.emit('join', o)
      }
    })
    return {
      selfId: id,
      send: (data, to) => {
        const copy = JSON.parse(JSON.stringify(data))
        const targets = [...this.peers.keys()].filter((pid) => pid !== id && (!to || to === pid) && this.linked(pid, id))
        for (const t of targets) this.log.push({ from: id, to: t, data: copy })
        queueMicrotask(() => {
          for (const t of targets) this.peers.get(t)?.ev.emit('message', copy, id)
        })
      },
      on: (e, cb) => me.ev.on(e, cb),
      ping: async () => 0,
      health: () => me.health,
      drop: (peer) => this.cut(id, peer),
      fetchBytes: async (peer, req, _timeout, signal) => {
        const p = this.peers.get(peer)
        if (!p?.serve || !this.linked(id, peer)) throw new Error('no peer')
        this.requests.push(req)
        const answer = () => p.serve!(JSON.parse(JSON.stringify(req)), id)
        return this.serveBytes ? this.serveBytes(req, answer, signal) : answer()
      },
      serveBytes: (h) => {
        me.serve = h
      },
      leave: () => {
        this.peers.delete(id)
        for (const [o, p] of this.peers) if (this.linked(o, id)) p.ev.emit('leave', id)
      },
    }
  }
}

export const flush = (ms = 4) => new Promise((r) => setTimeout(r, ms))
/** Signatures take a moment. */
export const settle = () => flush(40)

/** Clocks and parties of one test. Call `end()` when it is over. */
export class Stage {
  net = new Net()
  clock = 1_000_000
  private parties: Party[] = []

  add(id: string, opts: Partial<PartyOptions> = {}): Party {
    const p = new Party(this.net.connect(id), {
      name: id.toUpperCase(),
      color: '#F2A93B',
      device: ('DEV' + id.toUpperCase() + 'XXXXXXXX').slice(0, 8),
      room: 'TESTER',
      now: () => this.clock,
      ...opts,
    })
    this.parties.push(p)
    return p
  }
  /** Run everyone's timers by hand. */
  tick(...only: Party[]) {
    for (const p of only.length ? only : this.parties) (p as unknown as { tick(): void }).tick()
  }
  end() {
    for (const p of this.parties.splice(0)) p.leave()
  }
}

export const yt = { kind: 'youtube' as const, id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }
export const yt2 = { kind: 'youtube' as const, id: '9bZkp7q19f0', url: 'https://www.youtube.com/watch?v=9bZkp7q19f0' }
export const clip = { kind: 'file' as const, url: 'https://example.com/clip.mp4' }

export const events = (p: Party) => p.getSnapshot().feed.flatMap((f) => (f.type === 'event' ? [f.event] : []))
export const chats = (p: Party) => p.getSnapshot().feed.flatMap((f) => (f.type === 'chat' ? [`${f.name}: ${f.text}`] : []))

/** A player with a real length that runs with the test clock. */
export class FakePlayer implements PlayerAdapter {
  ev = new Emitter()
  ready = true
  paused = true
  allowed = true
  buffering = false
  calls: string[] = []
  private base = 0
  private since = 0

  constructor(
    private now: () => number,
    public duration = 600,
  ) {}

  getTime = () => (this.paused ? this.base : Math.min(this.duration, this.base + (this.now() - this.since) / 1000))
  getDuration = () => this.duration
  isPlaying = () => !this.paused
  isBuffering = () => this.buffering
  private pin(t = this.getTime()) {
    this.base = t
    this.since = this.now()
  }
  async play() {
    this.calls.push('play')
    if (!this.allowed) return false
    if (this.paused) {
      this.pin()
      this.paused = false
      this.ev.emit({ type: 'play' })
    }
    return true
  }
  pause() {
    this.calls.push('pause')
    this.userPause()
  }
  seek(t: number) {
    this.calls.push(`seek ${t.toFixed(1)}`)
    this.pin(t)
    this.ev.emit({ type: 'seek', time: t })
  }
  getRate = () => 1
  setRate() {}
  on(cb: Parameters<PlayerAdapter['on']>[0]) {
    this.ev.on(cb)
  }
  destroy() {}

  // What a viewer does.
  userPlay() {
    this.pin()
    this.paused = false
    this.ev.emit({ type: 'play' })
  }
  userPause() {
    if (this.paused) return
    this.pin()
    this.paused = true
    this.ev.emit({ type: 'pause' })
  }
  /** The video reaches its end. */
  finish() {
    this.pin(this.duration)
    this.paused = true
    this.ev.emit({ type: 'ended' })
  }
}
