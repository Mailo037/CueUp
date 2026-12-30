// Two people can't always connect directly, for example on two mobile networks without a TURN
// server. When someone else in the party reaches both, their messages travel through that person.
//
// - Everybody tells their neighbours whom they reach (`see`).
// - Someone I don't reach myself, but a neighbour does, becomes a "far" peer after a few seconds.
//   To the party they look like anyone else: join, leave and message arrive as usual.
// - Letters to a far peer (`fw`) go to one neighbour, who hands them on. One stop, never more.
//
// The neighbour could change a letter on the way. The host therefore signs theirs, and the party
// takes far letters from anyone else only as far as the neighbour could have sent them, too.
// Files never go this way, they are too big. CueUp 1.4 and older ignore both messages.
import { Listeners, type BytesRequest, type RelayInfo, type Transport, type TransportEvents } from './transport'

const FAR_AFTER_MS = 5000
const CHECK_MS = 1500
const TELL_MS = 300
const MAX_LETTER = 200_000

export interface RelayGuard {
  /** In the party and not removed. Only these get letters, or have theirs passed on. */
  member(peer: string): boolean
  host(peer: string): boolean
  /** Set for the host: signs a letter. */
  sign?: (data: string) => Promise<string>
}

/** The text the host signs for a letter that travels through someone else. */
export const letterData = (room: string, from: string, to: string, n: number, body: string) => `${room}|fw|${from}|${to}|${n}|${body}`

export class Relay implements Transport {
  readonly selfId: string
  private ev = new Listeners()
  private near = new Set<string>()
  /** Neighbour -> the people they reach. */
  private sees = new Map<string, Set<string>>()
  /** People others reach and we don't, and since when. */
  private missing = new Map<string, number>()
  /** Far peer -> the neighbour in between. */
  private far = new Map<string, string>()
  private dropped = new Set<string>()
  private timer: ReturnType<typeof setInterval>
  private telling: ReturnType<typeof setTimeout> | null = null
  private n = Date.now()
  private lastN = new Map<string, number>()
  /** Signing takes a moment. Letters still leave in the order they were written. */
  private outbox: Promise<unknown> = Promise.resolve()

  constructor(
    private t: Transport,
    private room: string,
    private guard: RelayGuard,
    private farAfter = FAR_AFTER_MS,
  ) {
    this.selfId = t.selfId
    t.on('join', (id) => {
      this.near.add(id)
      this.far.delete(id)
      this.missing.delete(id)
      this.ev.emit('join', id)
      this.tell()
    })
    t.on('leave', (id) => {
      this.near.delete(id)
      this.sees.delete(id)
      this.ev.emit('leave', id)
      this.check()
      this.tell()
    })
    t.on('message', (raw, from) => this.onMessage(raw, from))
    this.timer = setInterval(() => this.check(), Math.min(CHECK_MS, farAfter))
  }

  on<K extends keyof TransportEvents>(event: K, cb: TransportEvents[K]) {
    this.ev.on(event, cb)
  }

  send(data: unknown, to?: string) {
    if (to === undefined) {
      for (const id of [...this.near, ...this.far.keys()]) this.send(data, id)
      return
    }
    const via = this.far.get(to)
    if (!via || this.near.has(to)) return this.t.send(data, to)
    const body = JSON.stringify(data)
    if (body.length > MAX_LETTER) return
    const n = ++this.n
    const sign = this.guard.sign
    if (!sign) return this.t.send({ t: 'fw', to, n, body }, via)
    this.outbox = this.outbox
      .then(() => sign(letterData(this.room, this.selfId, to, n, body)))
      .then((sig) => this.t.send({ t: 'fw', to, n, body, sig }, via))
      .catch(() => {})
  }

  /** The neighbour between us and this peer, or null when we reach them directly. */
  via(id: string): string | null {
    return this.near.has(id) ? null : (this.far.get(id) ?? null)
  }

  async ping(id: string): Promise<number> {
    const via = this.far.get(id)
    if (!this.t.ping) throw new Error('no ping')
    return via ? 2 * (await this.t.ping(via)) : this.t.ping(id)
  }
  address(id: string) {
    return this.near.has(id) && this.t.address ? this.t.address(id) : Promise.resolve(null)
  }
  drop(id: string) {
    this.dropped.add(id)
    this.far.delete(id)
    this.missing.delete(id)
    this.t.drop?.(id)
  }
  health() {
    return this.t.health?.() ?? 'ok'
  }
  get canFetch() {
    return !!this.t.fetchBytes
  }
  fetchBytes(id: string, req: BytesRequest, timeoutMs?: number, signal?: AbortSignal): Promise<ArrayBuffer> {
    if (!this.near.has(id) || !this.t.fetchBytes) return Promise.reject(new Error('no direct link'))
    return this.t.fetchBytes(id, req, timeoutMs, signal)
  }
  serveBytes(handler: (req: unknown, from: string) => Promise<ArrayBuffer>) {
    this.t.serveBytes?.(handler)
  }
  leave() {
    clearInterval(this.timer)
    if (this.telling) clearTimeout(this.telling)
    this.t.leave()
  }

  // ---------- internals ----------

  private tell() {
    this.telling ??= setTimeout(() => {
      this.telling = null
      const ids = [...this.near].filter((id) => !this.dropped.has(id))
      for (const id of ids) this.t.send({ t: 'see', ids }, id)
    }, TELL_MS)
  }

  private onMessage(raw: unknown, from: string) {
    const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    if (m.t === 'see') {
      if (!Array.isArray(m.ids)) return
      this.sees.set(from, new Set(m.ids.filter((x): x is string => typeof x === 'string' && x.length <= 64).slice(0, 100)))
      this.check()
      return
    }
    if (m.t !== 'fw') return this.ev.emit('message', raw, from)
    if (typeof m.body !== 'string' || m.body.length > MAX_LETTER || typeof m.n !== 'number' || !this.guard.member(from)) return
    const sig = typeof m.sig === 'string' ? m.sig : undefined
    if (typeof m.to === 'string') {
      // Hand it on, with the name of whoever really gave it to us.
      if (this.near.has(m.to) && this.guard.member(m.to)) this.t.send({ t: 'fw', from, n: m.n, body: m.body, sig }, m.to)
    } else if (typeof m.from === 'string') this.deliver(m.from, from, m.n, m.body, sig)
  }

  private deliver(from: string, via: string, n: number, body: string, sig?: string) {
    if (from === this.selfId || this.near.has(from) || this.dropped.has(from) || !this.sees.get(via)?.has(from)) return
    if (n <= (this.lastN.get(from) ?? 0)) return
    this.lastN.set(from, n)
    let data: unknown
    try {
      data = JSON.parse(body)
    } catch {
      return
    }
    if (!this.far.has(from)) {
      this.missing.delete(from)
      this.far.set(from, via)
      this.ev.emit('join', from)
    }
    const info: RelayInfo = { via, sig, signed: letterData(this.room, from, this.selfId, n, body) }
    this.ev.emit('message', data, from, info)
  }

  /** The best neighbour to reach someone: the host, or else the lowest id. */
  private route(id: string): string | null {
    let best: string | null = null
    for (const [peer, seen] of this.sees) {
      if (!seen.has(id) || !this.near.has(peer) || !this.guard.member(peer)) continue
      if (this.guard.host(peer)) return peer
      if (!best || peer < best) best = peer
    }
    return best
  }

  private check() {
    const now = Date.now()
    const candidates = new Set<string>()
    for (const seen of this.sees.values()) for (const id of seen) candidates.add(id)
    for (const [id, via] of [...this.far]) {
      const next = this.route(id)
      if (next === null) {
        this.far.delete(id)
        this.ev.emit('leave', id)
      } else if (next !== via) this.far.set(id, next)
    }
    for (const id of this.missing.keys()) if (!candidates.has(id)) this.missing.delete(id)
    for (const id of candidates) {
      if (id === this.selfId || this.near.has(id) || this.far.has(id) || this.dropped.has(id)) continue
      const via = this.route(id)
      if (!via) continue
      const since = this.missing.get(id) ?? now
      this.missing.set(id, since)
      if (now - since < this.farAfter) continue
      this.missing.delete(id)
      this.far.set(id, via)
      this.ev.emit('join', id)
    }
  }
}
