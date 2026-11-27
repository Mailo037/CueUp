// The heart of CueUp: everyone in a room keeps the same playback state.
//
// How it stays in sync:
// - Every change (play, pause, seek, new video) becomes a new state with a higher `rev`.
//   The highest rev wins. Ties go to the higher peer id, so everyone picks the same winner.
// - A state carries the position "right now" when it is sent. The receiver adds half the
//   round trip time and from then on counts forward with its own clock.
// - While playing, one peer (the lowest id) sends a short tick every few seconds so small
//   clock differences never add up.
// - People who join late get the current state from everyone already in the room.
import { sanitizeMedia, type Media } from '../lib/media'
import { randomId } from '../lib/code'
import type { Transport } from './transport'

export type Action = 'play' | 'pause' | 'seek' | 'media' | 'rate'

export interface PlayState {
  media: Media | null
  playing: boolean
  position: number
  rate: number
  rev: number
  by: string
}

export interface Member {
  id: string
  name: string
  color: string
  self: boolean
  rtt: number | null
}

export type FeedEvent = 'joined' | 'left' | Action

export type FeedItem =
  | { id: string; type: 'chat'; from: string; name: string; color: string; text: string; ts: number }
  | { id: string; type: 'event'; from: string; name: string; color: string; event: FeedEvent; at: number; ts: number }

export type Status = 'connecting' | 'alone' | 'live'

export interface Snapshot {
  selfId: string
  status: Status
  state: PlayState
  members: Member[]
  feed: FeedItem[]
}

export interface Reaction {
  id: string
  emoji: string
  from: string
  name: string
  color: string
}

/** What the UI needs from a party. The extension also implements this for a party running elsewhere. */
export interface PartyLike {
  subscribe(cb: () => void): () => void
  getSnapshot(): Snapshot
  expected(): number
  chat(text: string): void
  react(emoji: string): void
  setName(name: string): void
  onReaction(cb: (r: Reaction) => void): () => void
}

export const REACTIONS = ['😂', '😮', '😍', '👏', '🔥', '😭'] as const
export const COLORS = ['#F2A93B', '#E5484D', '#3E9BF0', '#30A46C', '#8E4EC6', '#E54DB5', '#12A594', '#F76B15']

const TICK_MS = 4000
const PING_MS = 8000
const SETTLE_MS = 2500
const MAX_FEED = 200
const MAX_CHAT = 500
const MAX_NAME = 24

type Wire =
  | { t: 'hi'; name: string; color: string }
  | ({ t: 'st'; act?: Action } & PlayState)
  | { t: 'tk'; rev: number; by: string; position: number }
  | { t: 'ask' }
  | { t: 'chat'; id: string; text: string; ts: number }
  | { t: 'hist'; items: { id: string; from: string; name: string; color: string; text: string; ts: number }[] }
  | { t: 're'; e: string }

export interface PartyOptions {
  name: string
  color: string
  media?: Media | null
  start?: number
  /** Monotonic clock in ms. Injectable for tests. */
  now?: () => number
}

const num = (v: unknown, min = -Infinity, max = Infinity): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null

export const cleanName = (v: unknown): string =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : ''

const cleanColor = (v: unknown): string => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : COLORS[0])

export class Party {
  readonly selfId: string
  private t: Transport
  private now: () => number
  private st: PlayState
  private anchor: number
  private me: { name: string; color: string }
  private members = new Map<string, Member>()
  private feed: FeedItem[] = []
  private feedIds = new Set<string>()
  private status: Status = 'connecting'
  private settled = false
  private snap!: Snapshot
  private subs = new Set<() => void>()
  private reactionSubs = new Set<(r: Reaction) => void>()
  private timers: ReturnType<typeof setInterval>[] = []
  private closed = false

  constructor(transport: Transport, opts: PartyOptions) {
    this.t = transport
    this.selfId = transport.selfId
    this.now = opts.now ?? (() => performance.now())
    this.me = { name: cleanName(opts.name) || 'Gast', color: cleanColor(opts.color) }
    this.st = { media: opts.media ?? null, playing: false, position: opts.start ?? 0, rate: 1, rev: 0, by: '' }
    this.anchor = this.now()

    transport.on('join', (id) => this.onJoin(id))
    transport.on('leave', (id) => this.onLeave(id))
    transport.on('message', (data, from) => this.onWire(data, from))

    this.timers.push(setInterval(() => this.tick(), TICK_MS))
    this.timers.push(setInterval(() => this.pingAll(), PING_MS))
    this.timers.push(
      setTimeout(() => {
        this.settled = true
        this.setStatus()
      }, SETTLE_MS) as unknown as ReturnType<typeof setInterval>,
    )
    this.rebuild()
  }

  // ---------- reading ----------

  subscribe = (cb: () => void) => {
    this.subs.add(cb)
    return () => {
      this.subs.delete(cb)
    }
  }
  getSnapshot = () => this.snap

  onReaction(cb: (r: Reaction) => void) {
    this.reactionSubs.add(cb)
    return () => {
      this.reactionSubs.delete(cb)
    }
  }

  get state(): PlayState {
    return this.st
  }

  /** Where playback should be right now, in seconds. */
  expected(at = this.now()): number {
    if (!this.st.playing) return this.st.position
    return this.st.position + ((at - this.anchor) / 1000) * this.st.rate
  }

  nameOf(id: string): string {
    return id === this.selfId ? this.me.name : (this.members.get(id)?.name ?? '?')
  }

  // ---------- local actions ----------

  play(at: number) {
    this.commit({ playing: true, position: at }, 'play')
  }
  pause(at: number) {
    this.commit({ playing: false, position: at }, 'pause')
  }
  seek(at: number) {
    this.commit({ position: at }, 'seek')
  }
  setRate(rate: number) {
    if (rate > 0 && rate <= 4) this.commit({ rate }, 'rate')
  }
  setMedia(media: Media, start = 0) {
    this.commit({ media, position: start, playing: false }, 'media')
  }

  /** The video ended here. Keep it quiet: everyone reaches the end on their own. */
  ended(at: number) {
    if (!this.st.playing) return
    this.st = { ...this.st, playing: false, position: at }
    this.anchor = this.now()
    this.rebuild()
  }

  setName(name: string) {
    const n = cleanName(name)
    if (!n) return
    this.me = { ...this.me, name: n }
    this.t.send({ t: 'hi', ...this.me } satisfies Wire)
    this.rebuild()
  }

  chat(text: string) {
    const clean = text.trim().slice(0, MAX_CHAT)
    if (!clean) return
    const msg = { t: 'chat', id: randomId(12), text: clean, ts: Date.now() } satisfies Wire
    this.t.send(msg)
    this.pushFeed({ id: msg.id, type: 'chat', from: this.selfId, ...this.me, text: clean, ts: msg.ts })
    this.rebuild()
  }

  react(emoji: string) {
    if (!(REACTIONS as readonly string[]).includes(emoji)) return
    this.t.send({ t: 're', e: emoji } satisfies Wire)
    this.emitReaction(emoji, this.selfId)
  }

  leave() {
    if (this.closed) return
    this.closed = true
    for (const t of this.timers) clearInterval(t)
    this.t.leave()
  }

  // ---------- internals ----------

  private commit(patch: Partial<PlayState>, act: Action) {
    const position = Math.max(0, patch.position ?? this.expected())
    this.st = { ...this.st, ...patch, position, rev: this.st.rev + 1, by: this.selfId }
    this.anchor = this.now()
    this.t.send({ t: 'st', ...this.st, act } satisfies Wire)
    this.logEvent(this.selfId, act, position)
    this.rebuild()
  }

  private wins(rev: number, by: string): boolean {
    return rev > this.st.rev || (rev === this.st.rev && by > this.st.by)
  }

  private latency(peer: string): number {
    const rtt = this.members.get(peer)?.rtt
    return (rtt ?? 80) / 2
  }

  /** The member with the lowest id sends ticks and chat history. */
  private isLeader(exclude?: string): boolean {
    for (const id of this.members.keys()) if (id !== exclude && id < this.selfId) return false
    return true
  }

  private sendState(to: string) {
    if (!this.st.media && this.st.rev === 0) return
    this.t.send({ t: 'st', ...this.st, position: this.expected() } satisfies Wire, to)
  }

  private onJoin(id: string) {
    this.t.send({ t: 'hi', ...this.me } satisfies Wire, id)
    this.sendState(id)
    if (this.isLeader(id)) {
      const items = this.feed
        .filter((f): f is Extract<FeedItem, { type: 'chat' }> => f.type === 'chat')
        .slice(-40)
        .map(({ id, from, name, color, text, ts }) => ({ id, from, name, color, text, ts }))
      if (items.length) this.t.send({ t: 'hist', items } satisfies Wire, id)
    }
    this.measure(id)
  }

  private onLeave(id: string) {
    const m = this.members.get(id)
    if (!m) return
    this.members.delete(id)
    this.logEvent(id, 'left', this.expected(), m)
    this.setStatus()
  }

  private onWire(raw: unknown, from: string) {
    if (!raw || typeof raw !== 'object' || this.closed) return
    const msg = raw as Record<string, unknown>
    switch (msg.t) {
      case 'hi': {
        const name = cleanName(msg.name) || 'Gast'
        const color = cleanColor(msg.color)
        const known = this.members.get(from)
        this.members.set(from, { id: from, name, color, self: false, rtt: known?.rtt ?? null })
        // Don't list everyone who was already here when we arrived.
        if (!known && this.settled) this.logEvent(from, 'joined', this.expected())
        this.setStatus()
        return
      }
      case 'st': {
        const rev = num(msg.rev, 0)
        const position = num(msg.position, 0, 1e7)
        const rate = num(msg.rate, 0.05, 4)
        if (rev === null || position === null || rate === null || typeof msg.by !== 'string') return
        if (typeof msg.playing !== 'boolean') return
        if (!this.wins(rev, msg.by)) return
        const media = msg.media === null ? null : sanitizeMedia(msg.media)
        if (msg.media !== null && !media) return
        this.st = { media, playing: msg.playing, position, rate, rev, by: msg.by }
        this.anchor = this.now() - this.latency(from)
        const act = msg.act
        if (act === 'play' || act === 'pause' || act === 'seek' || act === 'media' || act === 'rate') {
          this.logEvent(msg.by, act, position)
        }
        this.rebuild()
        return
      }
      case 'tk': {
        const rev = num(msg.rev, 0)
        const position = num(msg.position, 0, 1e7)
        if (rev === null || position === null || typeof msg.by !== 'string') return
        if (this.wins(rev, msg.by)) {
          this.t.send({ t: 'ask' } satisfies Wire, from)
          return
        }
        if (rev !== this.st.rev || msg.by !== this.st.by || !this.st.playing) return
        const theirs = position + (this.st.rate * this.latency(from)) / 1000
        if (Math.abs(this.expected() - theirs) > 0.25) {
          this.st = { ...this.st, position: theirs }
          this.anchor = this.now()
          this.rebuild()
        }
        return
      }
      case 'ask':
        this.sendState(from)
        return
      case 'chat': {
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, MAX_CHAT) : ''
        const id = typeof msg.id === 'string' ? msg.id.slice(0, 24) : ''
        const m = this.members.get(from)
        if (!text || !id) return
        this.pushFeed({
          id,
          type: 'chat',
          from,
          name: m?.name ?? '?',
          color: m?.color ?? COLORS[0],
          text,
          ts: num(msg.ts) ?? Date.now(),
        })
        this.rebuild()
        return
      }
      case 'hist': {
        if (!Array.isArray(msg.items)) return
        for (const it of msg.items.slice(-50)) {
          if (!it || typeof it !== 'object') continue
          const text = typeof it.text === 'string' ? it.text.trim().slice(0, MAX_CHAT) : ''
          const id = typeof it.id === 'string' ? it.id.slice(0, 24) : ''
          if (!text || !id) continue
          this.pushFeed({
            id,
            type: 'chat',
            from: typeof it.from === 'string' ? it.from : '',
            name: cleanName(it.name) || '?',
            color: cleanColor(it.color),
            text,
            ts: num(it.ts) ?? 0,
          })
        }
        this.feed.sort((a, b) => a.ts - b.ts)
        this.rebuild()
        return
      }
      case 're':
        if (typeof msg.e === 'string' && (REACTIONS as readonly string[]).includes(msg.e)) this.emitReaction(msg.e, from)
        return
    }
  }

  private tick() {
    if (!this.st.playing || !this.st.media || !this.members.size || !this.isLeader()) return
    this.t.send({ t: 'tk', rev: this.st.rev, by: this.st.by, position: this.expected() } satisfies Wire)
  }

  private pingAll() {
    for (const id of this.members.keys()) this.measure(id)
  }

  private measure(id: string) {
    if (!this.t.ping) return
    this.t
      .ping(id)
      .then((ms) => {
        const m = this.members.get(id)
        if (m && Number.isFinite(ms)) {
          m.rtt = Math.min(ms, 2000)
          this.rebuild()
        }
      })
      .catch(() => {})
  }

  private emitReaction(emoji: string, from: string) {
    const m = from === this.selfId ? this.me : this.members.get(from)
    const r: Reaction = { id: randomId(8), emoji, from, name: m?.name ?? '?', color: m?.color ?? COLORS[0] }
    for (const cb of this.reactionSubs) cb(r)
  }

  private logEvent(from: string, event: FeedEvent, at: number, who?: { name: string; color: string }) {
    const p = who ?? (from === this.selfId ? this.me : this.members.get(from))
    const item: FeedItem = {
      id: randomId(10),
      type: 'event',
      from,
      name: p?.name ?? '?',
      color: p?.color ?? COLORS[0],
      event,
      at,
      ts: Date.now(),
    }
    // Scrubbing fires many seeks. Keep only the last one from the same person.
    const last = this.feed[this.feed.length - 1]
    if (
      last &&
      last.type === 'event' &&
      last.from === from &&
      (event === 'seek' || event === 'rate') &&
      last.event === event &&
      item.ts - last.ts < 4000
    ) {
      this.feed[this.feed.length - 1] = { ...item, id: last.id }
      return
    }
    this.pushFeed(item)
  }

  private pushFeed(item: FeedItem) {
    if (this.feedIds.has(item.id)) return
    this.feedIds.add(item.id)
    this.feed.push(item)
    if (this.feed.length > MAX_FEED) this.feed.splice(0, this.feed.length - MAX_FEED)
  }

  private setStatus() {
    this.status = this.members.size ? 'live' : this.settled ? 'alone' : 'connecting'
    this.rebuild()
  }

  private rebuild() {
    const self: Member = { id: this.selfId, ...this.me, self: true, rtt: null }
    const others = [...this.members.values()].sort((a, b) => a.name.localeCompare(b.name))
    this.snap = {
      selfId: this.selfId,
      status: this.status,
      state: { ...this.st },
      members: [self, ...others],
      feed: [...this.feed],
    }
    for (const cb of this.subs) cb()
  }
}
