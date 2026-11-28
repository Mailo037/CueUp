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
//
// Host and rules: whoever started the party holds a private key. Only the host can change the
// rules (who may chat, pause, seek ...), take rights from single people, kick or ban. Rules and
// kicks are signed, and every device checks them and ignores what someone isn't allowed to do.
import { cleanFileName, fileType, sameMedia, sanitizeMedia, type Media } from '../lib/media'
import { randomId } from '../lib/code'
import { OPEN, PERMS, cleanPolicy, kickData, policyData, type Perm, type Policy } from './rules'
import { FileShare, type FileSource } from './files'
import { fingerprint, hashAddress, sign, verify } from './sign'
import type { Transport } from './transport'

export type { Perm, Policy } from './rules'
export type { FileSource } from './files'
export { PERMS } from './rules'

export type Action = 'play' | 'pause' | 'seek' | 'media' | 'rate'

export interface PlayState {
  media: Media | null
  playing: boolean
  position: number
  rate: number
  rev: number
  by: string
  queueId?: string | null
}

export interface PlaylistItem {
  id: string
  media: Media
  start: number
  title?: string
  addedBy: string
  addedName: string
}

export interface Member {
  id: string
  name: string
  color: string
  self: boolean
  rtt: number | null
  /** Started the party and sets the rules. */
  host: boolean
  /** Device id, stays the same when someone comes back. */
  dev?: string
  /** Rights the host took away from this person. */
  deny: Perm[]
}

export type RuleEvent = `${Perm}-${'on' | 'off'}`
export type PlaylistEvent = 'pl-add' | 'pl-del'
export type FeedEvent = 'joined' | 'left' | 'removed' | Action | RuleEvent | PlaylistEvent

export type FeedItem =
  | { id: string; type: 'chat'; from: string; name: string; color: string; text: string; ts: number; mentions?: string[] }
  | { id: string; type: 'event'; from: string; name: string; color: string; event: FeedEvent; at: number; ts: number }

export type Status = 'connecting' | 'alone' | 'live'

export interface Snapshot {
  selfId: string
  status: Status
  state: PlayState
  playlist: PlaylistItem[]
  members: Member[]
  feed: FeedItem[]
  /** `me`: you are the host. `fp`: short id of the host's key, for party links. */
  host: { me: boolean; fp: string | null }
  /** Current rules, once the host has set them. */
  policy: Policy | null
  /** What you may do right now. */
  can: Record<Perm, boolean>
  /** The host removed you from the party. */
  removed: 'kicked' | 'banned' | null
  /** You tried something the rules don't allow. */
  denied: { perm: Perm; at: number } | null
  /** For a file from someone's computer: whether it can load right now. */
  source: FileSource | null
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
  /** `mentions`: peer ids of the people named with @ in the text. */
  chat(text: string, mentions?: string[]): void
  react(emoji: string): void
  setName(name: string): void
  onReaction(cb: (r: Reaction) => void): () => void
  addToPlaylist(media: Media, start?: number, title?: string): PlaylistItem | null
  removeFromPlaylist(id: string): boolean
  movePlaylistItem(id: string, toIndex: number): boolean
  playFromPlaylist(id: string): boolean
  playNext(): boolean
  /** Host only: what everyone may do. */
  setAllow(perm: Perm, on: boolean): void
  /** Host only: take a right from one person (`denied` true) or give it back. */
  setDeny(memberId: string, perm: Perm, denied: boolean): void
  /** Host only: remove someone. With `ban` they can't come back. */
  kick(memberId: string, ban: boolean): void
  /** Host only: lift all bans. */
  unbanAll(): void
}

/** The host's key, kept in the host's browser. */
export interface HostIdentity {
  pub: string
  priv: CryptoKey
  /** Rules from last time, so they survive a reload. */
  policy?: Policy | null
  save?: (p: Policy) => void
}

/** Which host to trust: the key id from the party link, and a place to remember it. */
export interface Trust {
  fp?: string | null
  remember?: (fp: string) => void
}

export const REACTIONS = ['😂', '😮', '😍', '👏', '🔥', '😭'] as const
export const COLORS = ['#F2A93B', '#E5484D', '#3E9BF0', '#30A46C', '#8E4EC6', '#E54DB5', '#12A594', '#F76B15']

const TICK_MS = 4000
const PING_MS = 8000
const SETTLE_MS = 2500
const MAX_FEED = 200
const MAX_CHAT = 500
const MAX_NAME = 24
export const MAX_PLAYLIST = 100
const MAX_TITLE = 120

type PlaylistAction = 'pl-add' | 'pl-del' | 'pl-move'

type Wire =
  | { t: 'hi'; name: string; color: string; dev: string }
  | { t: 'pol'; key: string; pj: string; sig: string }
  | { t: 'kick'; peer: string; ban: boolean; ts: number; sig: string }
  | ({ t: 'st'; act?: Action } & PlayState)
  | { t: 'tk'; rev: number; by: string; position: number }
  | { t: 'ask' }
  | { t: 'chat'; id: string; text: string; ts: number; men?: string[] }
  | { t: 'hist'; items: { id: string; from: string; name: string; color: string; text: string; ts: number; mentions?: string[] }[] }
  | { t: 're'; e: string }
  | { t: 'pl'; items: PlaylistItem[]; rev: number; by: string; act?: PlaylistAction }

export interface PartyOptions {
  name: string
  color: string
  media?: Media | null
  start?: number
  /** Monotonic clock in ms. Injectable for tests. */
  now?: () => number
  /** Stays the same across visits, so rights and bans stick to a device. */
  device?: string
  /** The party code. Signatures are bound to it. */
  room?: string
  /** Set when you started this party. */
  host?: HostIdentity | null
  trust?: Trust
}

const ALL: Record<Perm, boolean> = { chat: true, control: true, seek: true, media: true, react: true }
const KICK_MAX_AGE = 5 * 60_000

const num = (v: unknown, min = -Infinity, max = Infinity): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null

export const cleanName = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '')

const cleanTitle = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined
  const s = v.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE)
  return s || undefined
}

const idList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 64).slice(0, 20) : []

const cleanColor = (v: unknown): string => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : COLORS[0])

function sanitizePlaylist(raw: unknown): PlaylistItem[] | null {
  if (!Array.isArray(raw)) return null
  const out: PlaylistItem[] = []
  const seen = new Set<string>()
  for (const it of raw.slice(0, MAX_PLAYLIST)) {
    if (!it || typeof it !== 'object') continue
    const o = it as Record<string, unknown>
    const id = typeof o.id === 'string' ? o.id.trim().slice(0, 24) : ''
    if (!id || seen.has(id)) continue
    const media = sanitizeMedia(o.media)
    if (!media) continue
    seen.add(id)
    const item: PlaylistItem = {
      id,
      media,
      start: num(o.start, 0, 1e7) ?? 0,
      addedBy: typeof o.addedBy === 'string' ? o.addedBy.slice(0, 64) : '',
      addedName: cleanName(o.addedName) || '?',
    }
    const title = cleanTitle(o.title)
    if (title) item.title = title
    out.push(item)
  }
  return out
}

export class Party {
  readonly selfId: string
  private t: Transport
  private now: () => number
  private st: PlayState
  private anchor: number
  private playlist: PlaylistItem[] = []
  private plRev = 0
  private plBy = ''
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

  private dev: string
  private room: string
  private ident: HostIdentity | null
  private trust: Trust
  private hostKey: string | null = null
  private hostFp: string | null = null
  private policy: Policy | null = null
  private polEnv: { key: string; pj: string; sig: string } | null = null
  private publishing: Promise<void> = Promise.resolve()
  /** Peers that were kicked or banned. Their messages are ignored. */
  private blocked = new Set<string>()
  private removed: Snapshot['removed'] = null
  private denied: Snapshot['denied'] = null
  /** Files shared from this device, and pieces of files from others. */
  readonly files: FileShare

  constructor(transport: Transport, opts: PartyOptions) {
    this.t = transport
    this.selfId = transport.selfId
    this.now = opts.now ?? (() => performance.now())
    this.me = { name: cleanName(opts.name) || 'Gast', color: cleanColor(opts.color) }
    this.st = { media: opts.media ?? null, playing: false, position: opts.start ?? 0, rate: 1, rev: 0, by: '', queueId: null }
    this.anchor = this.now()
    this.dev = (opts.device ?? '').slice(0, 32) || randomId(16)
    this.room = opts.room ?? ''
    this.ident = opts.host ?? null
    this.trust = opts.trust ?? {}
    if (this.ident) {
      const ident = this.ident
      this.hostKey = ident.pub
      void fingerprint(ident.pub).then((fp) => {
        this.hostFp = fp
        this.rebuild()
      })
      const last = ident.policy ? cleanPolicy(ident.policy) : null
      this.publish(() => (last ? { allow: last.allow, deny: last.deny, banned: last.banned, bannedIp: last.bannedIp } : {}))
    }

    this.files = new FileShare(transport, {
      dev: () => this.dev,
      mayFetch: (peer) => this.members.has(peer) && !this.blocked.has(peer),
      peerOf: (dev) => {
        for (const m of this.members.values()) if (m.dev === dev) return m.id
        return null
      },
      changed: () => this.rebuild(),
    })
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

  // Each returns false when the rules don't allow it. The player then goes back to the party state.
  play(at: number): boolean {
    if (!this.allowed('control')) return false
    this.commit({ playing: true, position: at }, 'play')
    return true
  }
  pause(at: number): boolean {
    if (!this.allowed('control')) return false
    this.commit({ playing: false, position: at }, 'pause')
    return true
  }
  seek(at: number): boolean {
    if (!this.allowed('seek')) return false
    this.commit({ position: at }, 'seek')
    return true
  }
  setRate(rate: number): boolean {
    if (!(rate > 0 && rate <= 4)) return true
    if (!this.allowed('seek')) return false
    this.commit({ rate }, 'rate')
    return true
  }
  setMedia(media: Media, start = 0): boolean {
    if (!this.allowed('media')) return false
    this.commit({ media, position: start, playing: false, queueId: null }, 'media')
    return true
  }

  /**
   * Play a file from this computer. It stays here; the others fetch it piece by piece from us.
   * Picking the same file again (after a reload) just carries on where the party is.
   */
  shareFile(file: File): boolean {
    const cur = this.st.media
    const name = cleanFileName(file.name) || 'Video'
    if (cur?.kind === 'local' && cur.dev === this.dev && cur.name === name && cur.size === file.size) {
      this.files.share(cur.id, file)
      return true
    }
    if (!file.size) return false
    const media: Media = { kind: 'local', id: randomId(12), name, size: file.size, mime: fileType(name, file.type), dev: this.dev }
    if (!this.setMedia(media)) return false
    this.files.share(media.id, file)
    return true
  }


  addToPlaylist(media: Media, start = 0, title?: string): PlaylistItem | null {
    if (!this.allowed('media') || this.playlist.length >= MAX_PLAYLIST) return null
    const clean = sanitizeMedia(media)
    if (!clean) return null
    const item: PlaylistItem = {
      id: randomId(10),
      media: clean,
      start: Math.max(0, Number.isFinite(start) ? start : 0),
      addedBy: this.selfId,
      addedName: this.me.name,
    }
    const t = cleanTitle(title)
    if (t) item.title = t
    this.commitPlaylist([...this.playlist, item], 'pl-add')
    if (!this.st.media) this.commit({ media: item.media, position: item.start, playing: false, queueId: item.id }, 'media')
    return item
  }

  removeFromPlaylist(id: string): boolean {
    if (!this.allowed('media')) return false
    if (!this.playlist.some((x) => x.id === id)) return false
    this.commitPlaylist(
      this.playlist.filter((x) => x.id !== id),
      'pl-del',
    )
    return true
  }

  movePlaylistItem(id: string, toIndex: number): boolean {
    if (!this.allowed('media')) return false
    const from = this.playlist.findIndex((x) => x.id === id)
    if (from === -1) return false
    const to = Math.max(0, Math.min(this.playlist.length - 1, Math.round(toIndex)))
    if (from === to) return true
    const next = [...this.playlist]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    this.commitPlaylist(next, 'pl-move')
    return true
  }

  playFromPlaylist(id: string): boolean {
    if (!this.allowed('media')) return false
    const item = this.playlist.find((x) => x.id === id)
    if (!item) return false
    this.commit({ media: item.media, position: item.start, playing: true, queueId: item.id }, 'media')
    return true
  }

  nextPlaylistItem(): PlaylistItem | null {
    if (!this.playlist.length) return null
    if (this.st.queueId) {
      const idx = this.playlist.findIndex((x) => x.id === this.st.queueId)
      if (idx >= 0) return this.playlist[idx + 1] ?? null
    } else if (this.st.media) {
      const idx = this.playlist.findIndex((x) => sameMedia(x.media, this.st.media))
      if (idx >= 0) return this.playlist[idx + 1] ?? null
    }
    return this.playlist[0] ?? null
  }

  playNext(): boolean {
    const next = this.nextPlaylistItem()
    return next ? this.playFromPlaylist(next.id) : false
  }

  /** The video ended here. Advance the playlist if one is queued; otherwise stop quietly. */
  ended(at: number) {
    if (!this.st.playing) return
    const next = this.nextPlaylistItem()
    if (next && this.canAdvance()) {
      this.commit({ media: next.media, position: next.start, playing: true, queueId: next.id }, 'media')
      return
    }
    this.st = { ...this.st, playing: false, position: at }
    this.anchor = this.now()
    this.rebuild()
  }

  setName(name: string) {
    const n = cleanName(name)
    if (!n) return
    this.me = { ...this.me, name: n }
    this.t.send(this.hello())
    this.rebuild()
  }

  chat(text: string, mentions: string[] = []) {
    const clean = text.trim().slice(0, MAX_CHAT)
    if (!clean || !this.allowed('chat')) return
    const men = [...new Set(mentions)].filter((id) => this.members.has(id)).slice(0, 20)
    const msg = { t: 'chat', id: randomId(12), text: clean, ts: Date.now(), men } satisfies Wire
    this.t.send(msg)
    this.pushFeed({ id: msg.id, type: 'chat', from: this.selfId, ...this.me, text: clean, ts: msg.ts, mentions: men })
    this.rebuild()
  }

  react(emoji: string) {
    if (!(REACTIONS as readonly string[]).includes(emoji) || !this.allowed('react')) return
    this.t.send({ t: 're', e: emoji } satisfies Wire)
    this.emitReaction(emoji, this.selfId)
  }

  // ---------- host actions ----------

  setAllow(perm: Perm, on: boolean) {
    this.publish((p) => ({ allow: { ...p.allow, [perm]: on } }))
  }

  setDeny(memberId: string, perm: Perm, denied: boolean) {
    const dev = this.members.get(memberId)?.dev
    if (!dev) return
    this.publish((p) => {
      const now = new Set(p.deny[dev] ?? [])
      if (denied) now.add(perm)
      else now.delete(perm)
      const deny = { ...p.deny }
      if (now.size) deny[dev] = PERMS.filter((x) => now.has(x))
      else delete deny[dev]
      return { deny }
    })
  }

  kick(memberId: string, ban: boolean) {
    const m = this.members.get(memberId)
    if (!this.ident || !m || this.closed) return
    this.sendKick(memberId, ban)
    if (ban) {
      const addr = this.t.address?.(memberId) ?? Promise.resolve(null)
      void addr
        .then((a) => (a ? hashAddress(this.room, a) : null))
        .catch(() => null)
        .then((ip) =>
          this.publish((p) => ({
            banned: m.dev && !p.banned.includes(m.dev) ? [...p.banned, m.dev] : p.banned,
            bannedIp: ip && !p.bannedIp.includes(ip) ? [...p.bannedIp, ip] : p.bannedIp,
          })),
        )
    }
    this.logEvent(memberId, 'removed', this.expected(), m)
    this.dropPeer(memberId)
  }

  unbanAll() {
    this.publish(() => ({ banned: [], bannedIp: [] }))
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

  private hello(): Wire {
    return { t: 'hi', ...this.me, dev: this.dev }
  }

  /** May this peer do this, under the current rules? */
  private can(peer: string, perm: Perm): boolean {
    const p = this.policy
    if (!p) return true
    if (peer === this.selfId ? !!this.ident : peer === p.host) return true
    const dev = peer === this.selfId ? this.dev : this.members.get(peer)?.dev
    if (dev && p.banned.includes(dev)) return false
    if (!p.allow[perm]) return false
    return !(dev && p.deny[dev]?.includes(perm))
  }

  /** Check a local action. When it isn't allowed, remember that so the UI can say why. */
  private allowed(perm: Perm): boolean {
    if (this.removed) return false
    if (this.can(this.selfId, perm)) return true
    this.denied = { perm, at: Date.now() }
    this.rebuild()
    return false
  }

  /** Which right a new state from someone else needs. */
  private needs(media: Media | null, playing: boolean, position: number, rate: number): Perm | null {
    const cur = this.st
    if (JSON.stringify(media) !== JSON.stringify(cur.media)) return 'media'
    if (playing !== cur.playing) return 'control'
    if (Math.abs(rate - cur.rate) > 0.01 || Math.abs(position - this.expected()) > 2) return 'seek'
    return null
  }

  /** Host: change the rules, sign them and send them to everyone. Changes run one after another. */
  private publish(change: (p: Policy) => Partial<Omit<Policy, 'v' | 'host'>>) {
    const ident = this.ident
    if (!ident) return
    this.publishing = this.publishing.then(async () => {
      if (this.closed) return
      const base: Policy = this.policy ?? { v: 0, host: this.selfId, ...OPEN }
      const next: Policy = { ...base, ...change(base), v: Math.max(Date.now(), base.v + 1), host: this.selfId }
      const pj = JSON.stringify(next)
      const sig = await sign(ident.priv, policyData(this.room, pj))
      if (this.closed) return
      const env = { key: ident.pub, pj, sig }
      this.acceptPolicy(next, env)
      ident.save?.(next)
      this.t.send({ t: 'pol', ...env } satisfies Wire)
    })
  }

  private acceptPolicy(p: Policy, env: { key: string; pj: string; sig: string }) {
    const prev = this.policy
    if (prev && p.v <= prev.v) return
    this.policy = p
    this.polEnv = env
    this.hostKey = env.key
    if (prev) {
      for (const perm of PERMS) {
        if (prev.allow[perm] !== p.allow[perm]) this.logEvent(p.host, `${perm}-${p.allow[perm] ? 'on' : 'off'}`, this.expected())
      }
    }
    if (!this.ident && p.banned.includes(this.dev)) return this.remove('banned')
    for (const [id, m] of this.members) if (m.dev && p.banned.includes(m.dev)) this.dropPeer(id)
    this.rebuild()
  }

  /** Host: tell everyone (and the person) that they are out. Signed, so nobody else can do it. */
  private sendKick(peer: string, ban: boolean) {
    const ident = this.ident
    if (!ident) return
    const ts = Date.now()
    void sign(ident.priv, kickData(this.room, peer, ban, ts)).then((sig) => {
      if (!this.closed) this.t.send({ t: 'kick', peer, ban, ts, sig } satisfies Wire)
    })
  }

  /** Stop listening to someone and drop the connection a moment later (after a kick has gone out). */
  private dropPeer(id: string) {
    this.blocked.add(id)
    this.members.delete(id)
    setTimeout(() => this.t.drop?.(id), 1500)
    this.setStatus()
  }

  private remove(kind: 'kicked' | 'banned') {
    this.removed = kind
    this.rebuild()
    this.leave()
  }

  /** Host: someone came in from a banned address. */
  private checkAddress(id: string) {
    const p = this.policy
    if (!this.ident || !p?.bannedIp.length || !this.t.address) return
    void this.t
      .address(id)
      .then((a) => (a ? hashAddress(this.room, a) : null))
      .then((ip) => {
        if (!ip || !this.policy?.bannedIp.includes(ip) || !this.members.has(id)) return
        const dev = this.members.get(id)?.dev
        this.sendKick(id, true)
        this.dropPeer(id)
        // Same address, new device: ban that device too.
        if (dev) this.publish((p) => (p.banned.includes(dev) ? {} : { banned: [...p.banned, dev] }))
      })
      .catch(() => {})
  }

  private wins(rev: number, by: string): boolean {
    return rev > this.st.rev || (rev === this.st.rev && by > this.st.by)
  }

  private plWins(rev: number, by: string): boolean {
    return rev > this.plRev || (rev === this.plRev && by > this.plBy)
  }

  private commitPlaylist(items: PlaylistItem[], act: PlaylistAction) {
    this.playlist = items
    this.plRev += 1
    this.plBy = this.selfId
    this.t.send({ t: 'pl', items: this.playlist, rev: this.plRev, by: this.plBy, act } satisfies Wire)
    if (act === 'pl-add' || act === 'pl-del') this.logEvent(this.selfId, act, this.expected())
    this.rebuild()
  }

  /** Only one peer advances when a video ends, so nobody skips twice. */
  private canAdvance(): boolean {
    if (this.removed || !this.can(this.selfId, 'media')) return false
    if (this.ident) return true
    if (this.policy && this.members.has(this.policy.host)) return false
    for (const id of this.members.keys()) if (id < this.selfId && this.can(id, 'media')) return false
    return true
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

  private sendPlaylist(to: string) {
    if (!this.playlist.length && this.plRev === 0) return
    this.t.send({ t: 'pl', items: this.playlist, rev: this.plRev, by: this.plBy } satisfies Wire, to)
  }

  private onJoin(id: string) {
    if (this.blocked.has(id) || this.closed) return
    this.t.send(this.hello(), id)
    // Pass the rules on, so newcomers get them even when the host is away.
    if (this.polEnv) this.t.send({ t: 'pol', ...this.polEnv } satisfies Wire, id)
    this.sendState(id)
    this.sendPlaylist(id)
    if (this.isLeader(id)) {
      const items = this.feed
        .filter((f): f is Extract<FeedItem, { type: 'chat' }> => f.type === 'chat')
        .slice(-40)
        .map(({ id, from, name, color, text, ts, mentions }) => ({ id, from, name, color, text, ts, mentions }))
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
    if (!raw || typeof raw !== 'object' || this.closed || this.blocked.has(from)) return
    const msg = raw as Record<string, unknown>
    switch (msg.t) {
      case 'hi': {
        const name = cleanName(msg.name) || 'Gast'
        const color = cleanColor(msg.color)
        const dev = typeof msg.dev === 'string' && msg.dev ? msg.dev.slice(0, 32) : undefined
        const known = this.members.get(from)
        if (dev && this.policy?.banned.includes(dev)) {
          // Banned device is back. The host tells it so; everyone else just stops listening.
          // Quietly: they were already removed once.
          this.sendKick(from, true)
          this.dropPeer(from)
          return
        }
        this.members.set(from, { id: from, name, color, self: false, rtt: known?.rtt ?? null, host: false, dev, deny: [] })
        // Don't list everyone who was already here when we arrived.
        if (!known && this.settled) this.logEvent(from, 'joined', this.expected())
        if (!known) this.checkAddress(from)
        this.setStatus()
        return
      }
      case 'pol': {
        const key = typeof msg.key === 'string' ? msg.key : ''
        const pj = typeof msg.pj === 'string' ? msg.pj : ''
        const sig = typeof msg.sig === 'string' ? msg.sig : ''
        // The host trusts only its own rules.
        if (!key || !pj || !sig || pj.length > 50_000 || this.ident) return
        if (this.hostKey && key !== this.hostKey) return
        void (async () => {
          const fp = await fingerprint(key)
          if (!this.hostKey && this.trust.fp && fp !== this.trust.fp) return
          if (!(await verify(key, policyData(this.room, pj), sig))) return
          let parsed: unknown
          try {
            parsed = JSON.parse(pj)
          } catch {
            return
          }
          const p = cleanPolicy(parsed)
          if (!p || this.closed || (this.hostKey && key !== this.hostKey)) return
          if (!this.hostFp) {
            this.hostFp = fp
            this.trust.remember?.(fp)
          }
          this.acceptPolicy(p, { key, pj, sig })
        })()
        return
      }
      case 'kick': {
        const peer = typeof msg.peer === 'string' ? msg.peer : ''
        const ts = num(msg.ts)
        const key = this.hostKey
        if (!peer || ts === null || typeof msg.sig !== 'string' || !key || this.ident) return
        if (Math.abs(Date.now() - ts) > KICK_MAX_AGE) return
        const ban = msg.ban === true
        const sig = msg.sig
        void verify(key, kickData(this.room, peer, ban, ts), sig).then((ok) => {
          if (!ok || this.closed) return
          if (peer === this.selfId) return this.remove(ban ? 'banned' : 'kicked')
          const m = this.members.get(peer)
          if (m) this.logEvent(peer, 'removed', this.expected(), m)
          this.dropPeer(peer)
        })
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
        // Live actions (and states from their author) must be allowed for whoever sent them.
        // Catch-up states for newcomers are taken as they are.
        if (typeof msg.act === 'string' || (msg.by === from && this.st.rev > 0)) {
          const need = this.needs(media, msg.playing, position, rate)
          if (need && !this.can(from, need)) return
        }
        const queueId = typeof msg.queueId === 'string' && msg.queueId ? msg.queueId.slice(0, 24) : null
        this.st = { media, playing: msg.playing, position, rate, rev, by: msg.by, queueId }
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
        this.sendPlaylist(from)
        return
      case 'chat': {
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, MAX_CHAT) : ''
        const id = typeof msg.id === 'string' ? msg.id.slice(0, 24) : ''
        const m = this.members.get(from)
        if (!text || !id || !this.can(from, 'chat')) return
        this.pushFeed({
          id,
          type: 'chat',
          from,
          name: m?.name ?? '?',
          color: m?.color ?? COLORS[0],
          text,
          ts: num(msg.ts) ?? Date.now(),
          mentions: idList(msg.men),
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
            mentions: idList(it.mentions),
          })
        }
        this.feed.sort((a, b) => a.ts - b.ts)
        this.rebuild()
        return
      }
      case 're':
        if (typeof msg.e === 'string' && (REACTIONS as readonly string[]).includes(msg.e) && this.can(from, 'react')) {
          this.emitReaction(msg.e, from)
        }
        return
      case 'pl': {
        const rev = num(msg.rev, 0)
        if (rev === null || typeof msg.by !== 'string') return
        if (!this.plWins(rev, msg.by)) return
        if (typeof msg.act === 'string' || (msg.by === from && this.plRev > 0)) {
          if (!this.can(from, 'media')) return
        }
        const items = sanitizePlaylist(msg.items)
        if (!items) return
        this.playlist = items
        this.plRev = rev
        this.plBy = msg.by
        if (msg.act === 'pl-add' || msg.act === 'pl-del') {
          this.logEvent(msg.by, msg.act, this.expected())
        }
        this.rebuild()
        return
      }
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
    const media = this.st.media
    this.files.keep(media)
    const p = this.policy
    const self: Member = {
      id: this.selfId,
      ...this.me,
      self: true,
      rtt: null,
      host: !!this.ident,
      dev: this.dev,
      deny: (!this.ident && p?.deny[this.dev]) || [],
    }
    const others = [...this.members.values()]
      .map((m) => ({ ...m, host: !!p && m.id === p.host, deny: (m.dev && p?.deny[m.dev]) || [] }))
      .sort((a, b) => Number(b.host) - Number(a.host) || a.name.localeCompare(b.name))
    const can = { ...ALL }
    for (const perm of PERMS) can[perm] = !this.removed && this.can(this.selfId, perm)
    this.snap = {
      selfId: this.selfId,
      status: this.status,
      state: { ...this.st },
      playlist: [...this.playlist],
      members: [self, ...others],
      feed: [...this.feed],
      host: { me: !!this.ident, fp: this.hostFp },
      policy: p ? { ...p, allow: { ...p.allow } } : null,
      can,
      removed: this.removed,
      denied: this.denied,
      source: media?.kind === 'local' ? this.files.source(media) : null,
    }
    for (const cb of this.subs) cb()
  }
}
