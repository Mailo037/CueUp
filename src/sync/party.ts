// The heart of CueUp: everyone in a room keeps the same playback state.
//
// How it stays in sync:
// - Every change (play, pause, seek, new video) becomes a new state with a higher `rev`.
//   The highest rev wins. Ties go to the higher peer id, so everyone picks the same winner.
// - A state carries the position "right now" when it is sent. The receiver adds half the
//   round trip time and from then on counts forward with its own clock.
// - One peer sends a short tick every few seconds so small clock differences never add up,
//   and so that a lost message is noticed.
// - People who join late get the current state from everyone already in the room.
//
// Whose state counts when two sides meet: every party has a history (`lin`) with an age. The
// older one wins, so someone who clicks around before the connection is up can't pull the room
// to their place. People who lost the connection for a while have the same history as the rest,
// and what they clicked while they were alone doesn't count either.
//
// Ads: when someone's page or player shows an ad, everyone waits (`held`) until it is over.
//
// Host and rules: whoever started the party holds a private key. Only the host can change the
// rules (who may chat, pause, seek ...), take rights from single people, kick or ban. Rules and
// kicks are signed, and every device checks them and ignores what someone isn't allowed to do.
import { cleanFileName, fileType, sameMedia, sanitizeMedia, type Media } from '../lib/media'
import { randomId } from '../lib/code'
import { cleanName, cleanTitle, cleanTs, count, idList, num } from './clean'
import { OPEN, PERMS, cleanPolicy, ids, kickData, policyData, type Perm, type Policy } from './rules'
import { FileShare, type FileSource } from './files'
import { MAX_PLAYLIST, Playlist, cleanPlaylist, type PlaylistItem } from './playlist'
import { Relay } from './relay'
import { fingerprint, hashAddress, sign, verify } from './sign'
import type { RelayInfo, Transport } from './transport'

export type { Perm, Policy } from './rules'
export type { FileSource } from './files'
export type { PlaylistItem } from './playlist'
export { PERMS } from './rules'
export { MAX_PLAYLIST } from './playlist'
export { cleanName } from './clean'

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
export type FeedEvent = 'joined' | 'left' | 'removed' | 'ad' | Action | RuleEvent | PlaylistEvent

export type FeedItem =
  | { id: string; type: 'chat'; from: string; name: string; color: string; text: string; ts: number; mentions?: string[] }
  | { id: string; type: 'event'; from: string; name: string; color: string; event: FeedEvent; at: number; ts: number }

/**
 * offline: nobody can be found, the internet or the meeting points are out of reach.
 * blocked: someone is there, but the networks in between allow no direct connection.
 */
export type Status = 'connecting' | 'alone' | 'live' | 'offline' | 'blocked'

export interface Snapshot {
  selfId: string
  status: Status
  state: PlayState
  playlist: PlaylistItem[]
  members: Member[]
  feed: FeedItem[]
  /** Chat messages from others so far. Keeps counting when old ones drop out of the feed. */
  heard: number
  /** People who see an ad right now. Everyone waits for them. */
  ads: { id: string; name: string; self: boolean }[]
  /** Playback stands still because of an ad. */
  held: boolean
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
  /** Go on although someone still sees an ad. */
  dontWait(): boolean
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
  /** Banned internet addresses, hashed. They never leave this browser. */
  bannedIp?: string[]
  save?: (p: Policy, bannedIp: string[]) => void
  /** The stored addresses. Another tab of the host may have changed them. */
  stored?: () => string[]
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
const HEALTH_MS = 2000
/** Finding the meeting points can take a moment. Don't call it "no connection" before that. */
const PATIENCE_MS = 7000
const MAX_FEED = 200
const MAX_CHAT = 500
/** Right after connecting we take what the room tells us. Later, only what the rules allow. */
const FRESH_MS = 15_000
/** A host who has been here longer than this doesn't take a restricted change from a newcomer. */
const HOST_FRESH_MS = 60_000
/** When whoever is in charge doesn't start the next video, the next in line does. */
const ADVANCE_MS = 3000
/** So long after the end (in seconds) the video is over, even without a player here. */
const OVERDUE = 3
/** Someone in an ad reports back with every tick. No word for this long: go on. */
const AD_TIMEOUT_MS = 15_000
/** No ad break is this long. Then our own detection must be wrong. */
const AD_MAX_MS = 10 * 60_000
/** After "don't wait", the same person's next ad doesn't stop everyone right away. */
const AD_QUIET_MS = 60_000
/** Bigger jumps in the counter are nonsense. */
const MAX_STEP = 1e6
/** What we speak. CueUp 1.4 and older don't say. */
const VERSION = 2

type PlaylistAction = 'pl-add' | 'pl-del' | 'pl-move'

type Wire =
  | { t: 'hi'; name: string; color: string; dev: string; v: number; re?: boolean }
  | { t: 'pol'; key: string; pj: string; sig: string }
  | { t: 'kick'; peer: string; ban: boolean; ts: number; sig: string }
  | ({ t: 'st'; act?: Action; go?: boolean; ref?: boolean; dur: number } & Card & PlayState)
  | { t: 'tk'; rev: number; by: string; position: number; lin: string; pr: number; dur: number }
  | { t: 'ask' }
  | { t: 'ad'; on: boolean; rev: number; by: string; position: number }
  | { t: 'chat'; id: string; text: string; ts: number; men?: string[] }
  | { t: 'hist'; items: { id: string; from: string; name: string; color: string; text: string; ts: number; mentions?: string[] }[] }
  | { t: 're'; e: string }
  | { t: 'pl'; items: readonly PlaylistItem[]; gone: string[]; rev: number; by: string; act?: PlaylistAction }

/** What two sides compare when they meet. */
type Card = {
  /** Id of the party's history. */
  lin: string
  /** How long that history is, in ms. */
  age: number
  /** The latest changes were made without anyone else there. */
  solo: boolean
  /** Nobody was with us but the one we are talking to. */
  alone: boolean
}

export interface PartyOptions {
  name: string
  color: string
  media?: Media | null
  start?: number
  /** You just started this party, so its first video counts right away. A host always has that. */
  started?: boolean
  /** Monotonic clock in ms. Injectable for tests. */
  now?: () => number
  /** Time of day in ms, to notice that the device was asleep. Injectable for tests. */
  wall?: () => number
  /** Stays the same across visits, so rights and bans stick to a device. */
  device?: string
  /** The party code. Signatures are bound to it. */
  room?: string
  /** Set when you started this party. */
  host?: HostIdentity | null
  trust?: Trust
  /** How long to wait for a direct connection before going through someone else. */
  farAfter?: number
}

const ALL: Record<Perm, boolean> = { chat: true, control: true, seek: true, media: true, react: true }
const KICK_MAX_AGE = 5 * 60_000
const ACTIONS: readonly unknown[] = ['play', 'pause', 'seek', 'media', 'rate']

const cleanColor = (v: unknown): string => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : COLORS[0])

/** 2: someone changed something. 1: only a video from the link. 0: nothing yet. */
const rank = (s: { rev: number; media: Media | null }) => (s.rev > 0 ? 2 : s.media ? 1 : 0)

type Known = Member & { v: number }

export class Party {
  readonly selfId: string
  private t: Relay
  private now: () => number
  private st: PlayState
  private anchor: number
  private pl = new Playlist()
  private plRev = 0
  private plBy = ''
  private me: { name: string; color: string }
  private members = new Map<string, Known>()
  private feed: FeedItem[] = []
  private feedIds = new Set<string>()
  private heard = 0
  private status: Status = 'connecting'
  private settled = false
  private snap!: Snapshot
  private subs = new Set<() => void>()
  private reactionSubs = new Set<(r: Reaction) => void>()
  private timers: ReturnType<typeof setInterval>[] = []
  private closed = false
  private beat = 0
  private lastAt = new Map<string, number>()

  /** The history this state belongs to, and when it began. */
  private lin = randomId(12)
  private born: number
  private solo = false
  /** What we told each peer when we met. Both sides judge by the same numbers. */
  private sent = new Map<string, Card>()
  private startAt: number
  /** When we last went from being alone to having someone. */
  private linkAt = -Infinity

  /** How long the current video is, as far as anyone knows. */
  private dur = 0
  /** How often it got longer. Something live does that all the time, and has no end. */
  private grown = 0
  private ads = new Map<string, { at: number; since: number; skip: boolean }>()
  private quiet = new Map<string, number>()
  private advance: ReturnType<typeof setTimeout> | null = null

  /** To notice that the device was asleep: our own clock stood still, the time of day didn't. */
  private wall: (() => number) | null
  private lastWall = 0
  private lastNow = 0
  private unsure: number | null = null

  private dev: string
  private room: string
  private ident: HostIdentity | null
  private trust: Trust
  private hostKey: string | null = null
  private hostFp: string | null = null
  private policy: Policy | null = null
  private polEnv: { key: string; pj: string; sig: string } | null = null
  private publishing: Promise<void> = Promise.resolve()
  /** Highest version of the rules we ever published. */
  private lastV = 0
  private bannedIp: string[] = []
  /** Letters from a host we don't reach directly are checked one after another. */
  private letters: Promise<unknown> = Promise.resolve()
  /** Peers that were kicked or banned. Their messages are ignored. */
  private blocked = new Set<string>()
  private removed: Snapshot['removed'] = null
  private denied: Snapshot['denied'] = null
  /** Files shared from this device, and pieces of files from others. */
  readonly files: FileShare

  constructor(transport: Transport, opts: PartyOptions) {
    this.selfId = transport.selfId
    this.now = opts.now ?? (() => performance.now())
    this.wall = opts.wall ?? (opts.now ? null : () => Date.now())
    this.startAt = this.born = this.lastNow = this.now()
    this.lastWall = this.wall?.() ?? 0
    this.me = { name: cleanName(opts.name) || 'Gast', color: cleanColor(opts.color) }
    this.dev = (opts.device ?? '').slice(0, 32) || randomId(16)
    this.room = opts.room ?? ''
    this.ident = opts.host ?? null
    this.trust = opts.trust ?? {}
    const media = opts.media ?? null
    // The first video of a new party is as real as any later one. People who join with only the
    // code have to get it.
    const mine = !!media && (!!this.ident || !!opts.started)
    this.st = { media, playing: false, position: opts.start ?? 0, rate: 1, rev: mine ? 1 : 0, by: mine ? this.selfId : '', queueId: null }
    this.anchor = this.now()

    const ident = this.ident
    this.t = new Relay(
      transport,
      this.room,
      {
        member: (id) => this.members.has(id) && !this.blocked.has(id),
        host: (id) => this.isHost(id),
        sign: ident ? (data) => sign(ident.priv, data) : undefined,
      },
      opts.farAfter,
    )
    if (ident) {
      this.hostKey = ident.pub
      this.bannedIp = ids(ident.bannedIp, 200)
      void fingerprint(ident.pub).then((fp) => {
        this.hostFp = fp
        this.rebuild()
      })
      const last = ident.policy ? cleanPolicy(ident.policy) : null
      this.lastV = last?.v ?? 0
      this.publish(() => (last ? { allow: last.allow, deny: last.deny, banned: last.banned, out: last.out } : {}))
    }

    this.files = new FileShare(this.t, {
      dev: () => this.dev,
      mayFetch: (peer) => this.members.has(peer) && !this.blocked.has(peer),
      peersOf: (dev) => [...this.members.values()].filter((m) => m.dev === dev).map((m) => m.id),
      near: (peer) => this.t.via(peer) === null,
      send: (data, to) => (to ? this.t.send(data, to) : this.cast(data)),
      changed: () => this.rebuild(),
    })
    this.t.on('join', (id) => this.onJoin(id))
    this.t.on('leave', (id) => this.onLeave(id))
    this.t.on('message', (data, from, relay) => this.onWire(data, from, relay))

    this.timers.push(setInterval(() => this.tick(), TICK_MS))
    this.timers.push(setInterval(() => this.pingAll(), PING_MS))
    this.timers.push(setInterval(() => this.members.size || this.setStatus(), HEALTH_MS))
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

  /** Someone sees an ad, so everyone waits. */
  get held(): boolean {
    if (this.st.playing) for (const a of this.ads.values()) if (!a.skip) return true
    return false
  }

  /** Length of the current video in seconds, 0 when nobody knows yet. */
  get duration(): number {
    return this.dur
  }

  /** Where playback should be right now, in seconds. */
  expected(at = this.now()): number {
    if (!this.st.playing || this.held) return this.st.position
    return this.st.position + ((at - this.anchor) / 1000) * this.st.rate
  }

  nameOf(id: string): string {
    return id === this.selfId ? this.me.name : (this.members.get(id)?.name ?? '?')
  }

  // ---------- local actions ----------

  // Each returns false when the rules don't allow it. The player then goes back to the party state.
  play(at: number): boolean {
    if (!this.allowed('control')) return false
    // Pressing play while everyone waits for an ad means: go on without them.
    const go = this.held
    if (go) this.skipAds()
    this.commit({ playing: true, position: this.place(at) }, 'play', go)
    return true
  }
  pause(at: number): boolean {
    if (!this.allowed('control')) return false
    this.commit({ playing: false, position: this.place(at) }, 'pause')
    return true
  }
  /** Our player may be somewhere else. Without the right to jump, that stays our problem. */
  private place(at: number): number {
    return this.jumps(at, this.st.rate) && !this.can(this.selfId, 'seek') ? this.expected() : at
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
  /** `length`: how long it is, if you know already. */
  setMedia(media: Media, start = 0, playing = false, length = 0): boolean {
    if (!this.allowed('media')) return false
    this.commit({ media, position: start, playing, queueId: null }, 'media', false, length)
    return true
  }

  /** Go on although someone still sees an ad. */
  dontWait(): boolean {
    return this.held ? this.play(this.expected()) : true
  }

  /**
   * Our own player shows an ad (or no longer does). Call it as often as you like.
   * `at`: where in the video it cut in, if the player knows. It takes a moment to spot an ad.
   * At the end: where the video goes on, if the ad was a part of it. Otherwise that is where it stopped.
   */
  setAd(on: boolean, at?: number) {
    this.checkClock()
    const mine = this.ads.get(this.selfId)
    if (this.closed || (!on && !mine)) return
    if (on && mine) {
      if (this.now() - mine.since > AD_MAX_MS && !mine.skip) {
        this.setHold(this.selfId, null)
        this.ads.set(this.selfId, { ...mine, skip: true })
        this.castAd(false)
      }
      return
    }
    if (on) {
      this.setHold(this.selfId, 'on', this.justBefore(at))
      this.logEvent(this.selfId, 'ad', this.expected())
      this.rebuild()
    } else this.setHold(this.selfId, null, this.after(this.selfId, at))
    this.castAd(on)
    if (!on) this.fetchOld()
  }

  /** CueUp 1.4 and older don't know about ads and went on. One of us brings them back to where we are. */
  private fetchOld() {
    if (this.unsure !== null || this.held || !this.st.playing || ![...this.members.values()].some((m) => m.v < VERSION)) return
    if (!this.can(this.selfId, 'control')) return
    for (const [id, m] of this.members) if (id < this.selfId && m.v >= VERSION && this.can(id, 'control')) return
    this.commit({ playing: true, position: this.expected() }, 'play')
  }

  /** The player knows how long the video is. */
  noteDuration(d: number) {
    if (d <= this.dur || d >= 1e7) return
    if (this.dur) this.grown++
    this.dur = d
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
    if (!this.allowed('media') || this.pl.size >= MAX_PLAYLIST) return null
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
    this.pl.add(item)
    this.commitPlaylist('pl-add')
    if (!this.st.media) this.commit({ media: item.media, position: item.start, playing: false, queueId: item.id }, 'media')
    return item
  }

  removeFromPlaylist(id: string): boolean {
    if (!this.allowed('media')) return false
    if (!this.pl.has(id)) return false
    this.pl.remove(id)
    this.commitPlaylist('pl-del')
    return true
  }

  movePlaylistItem(id: string, toIndex: number): boolean {
    if (!this.allowed('media')) return false
    const from = this.pl.items.findIndex((x) => x.id === id)
    if (from === -1) return false
    const to = Math.max(0, Math.min(this.pl.size - 1, Math.round(toIndex)))
    if (from === to) return true
    this.pl.move(id, to)
    this.commitPlaylist('pl-move')
    return true
  }

  playFromPlaylist(id: string): boolean {
    if (!this.allowed('media')) return false
    const item = this.pl.items.find((x) => x.id === id)
    if (!item) return false
    this.commit({ media: item.media, position: item.start, playing: true, queueId: item.id }, 'media')
    return true
  }

  nextPlaylistItem(): PlaylistItem | null {
    const list = this.pl.items
    if (!list.length) return null
    if (this.st.queueId) {
      const idx = list.findIndex((x) => x.id === this.st.queueId)
      if (idx >= 0) return list[idx + 1] ?? null
    } else if (this.st.media) {
      const idx = list.findIndex((x) => sameMedia(x.media, this.st.media))
      if (idx >= 0) return list[idx + 1] ?? null
    }
    return list[0] ?? null
  }

  playNext(): boolean {
    const next = this.nextPlaylistItem()
    return next ? this.playFromPlaylist(next.id) : false
  }

  /** The video ended here. Advance the playlist if one is queued; otherwise stop quietly. */
  ended(at: number) {
    if (!this.st.playing || this.held) return
    const turn = this.nextPlaylistItem() ? this.turn() : -1
    if (turn === 0) {
      this.playNext()
      return
    }
    this.st = { ...this.st, playing: false, position: at }
    this.anchor = this.now()
    this.rebuild()
    if (turn < 0) {
      // Not ours to change. Whoever may do it needs the length, in case the video doesn't run there.
      this.noteDuration(at)
      if (this.nextPlaylistItem()) this.cast(this.clock())
      return
    }
    // Someone else is first in line. If nothing happens (their player can't play it), it's our turn.
    const { rev, by } = this.st
    if (this.advance) clearTimeout(this.advance)
    this.advance = setTimeout(() => {
      this.advance = null
      if (!this.closed && this.st.rev === rev && this.st.by === by && this.can(this.selfId, 'media')) this.playNext()
    }, turn * ADVANCE_MS)
  }

  setName(name: string) {
    const n = cleanName(name)
    if (!n) return
    this.me = { ...this.me, name: n }
    this.cast(this.hello())
    this.rebuild()
  }

  chat(text: string, mentions: string[] = []) {
    const clean = text.trim().slice(0, MAX_CHAT)
    if (!clean || !this.allowed('chat')) return
    const men = [...new Set(mentions)].filter((id) => this.members.has(id)).slice(0, 20)
    const msg = { t: 'chat', id: randomId(12), text: clean, ts: Date.now(), men } satisfies Wire
    this.cast(msg)
    this.pushFeed({ id: msg.id, type: 'chat', from: this.selfId, ...this.me, text: clean, ts: cleanTs(msg.ts), mentions: men })
    this.rebuild()
  }

  react(emoji: string) {
    if (!(REACTIONS as readonly string[]).includes(emoji) || !this.allowed('react')) return
    this.cast({ t: 're', e: emoji } satisfies Wire)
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
      void this.t
        .address(memberId)
        .then((a) => (a ? hashAddress(this.room, a) : null))
        .catch(() => null)
        .then((ip) => {
          if (ip && !this.bannedIp.includes(ip)) this.bannedIp = [...this.bannedIp, ip].slice(-200)
          this.publish((p) => ({ banned: m.dev && !p.banned.includes(m.dev) ? [...p.banned, m.dev] : p.banned }))
        })
    }
    this.logEvent(memberId, 'removed', this.expected(), m)
    this.dropPeer(memberId)
  }

  unbanAll() {
    this.bannedIp = []
    this.publish(() => ({ banned: [], out: [] }))
  }

  leave() {
    if (this.closed) return
    this.closed = true
    for (const t of this.timers) clearInterval(t)
    if (this.advance) clearTimeout(this.advance)
    this.t.leave()
  }

  // ---------- internals ----------

  /** Send to everyone in the party. People who only listen in, without saying hello, get nothing. */
  private cast(data: unknown) {
    for (const id of this.members.keys()) this.t.send(data, id)
  }

  /** True at most once per `ms` for this key. */
  private once(key: string, ms: number): boolean {
    const now = this.now()
    if (now - (this.lastAt.get(key) ?? -Infinity) < ms) return false
    this.lastAt.set(key, now)
    return true
  }

  private commit(patch: Partial<PlayState>, act: Action, go = false, length = 0) {
    const position = Math.max(0, patch.position ?? this.expected())
    this.become({ ...this.st, ...patch, position, rev: this.st.rev + 1, by: this.selfId })
    this.noteDuration(length)
    this.anchor = this.now()
    this.solo = !this.members.size
    this.unsure = null
    this.cast({ t: 'st', ...this.st, ...this.card(), dur: this.dur, act, go } satisfies Wire)
    this.logEvent(this.selfId, act, position)
    this.rebuild()
  }

  /** Take a new state. What we know about the old video ends with it. */
  private become(st: PlayState) {
    if (!sameMedia(st.media, this.st.media)) {
      this.dur = 0
      this.grown = 0
      this.ads.clear()
    }
    this.st = st
  }

  private hello(): Wire {
    return { t: 'hi', ...this.me, dev: this.dev, v: VERSION }
  }

  private isHost(peer: string): boolean {
    return peer === this.selfId ? !!this.ident : !!this.policy?.hosts.includes(peer)
  }

  /** May this peer do this, under the current rules? */
  private can(peer: string, perm: Perm): boolean {
    const p = this.policy
    if (!p || this.isHost(peer)) return true
    const dev = peer === this.selfId ? this.dev : this.members.get(peer)?.dev
    if (dev && p.banned.includes(dev)) return false
    if (!p.allow[perm]) return false
    return !(dev && p.deny[dev]?.includes(perm))
  }

  /**
   * The same for a message. If it came through someone else, they could have made it up,
   * so it counts only as much as their own. (Letters from the host are signed instead.)
   */
  private may(from: string, perm: Perm): boolean {
    const via = this.t.via(from)
    return this.can(from, perm) && (!via || this.isHost(from) || this.can(via, perm))
  }

  /** May this peer change the state in this way? Without a visible change any of the rights will do. */
  private mayChange(from: string, need: Perm | null): boolean {
    return need ? this.may(from, need) : this.may(from, 'control') || this.may(from, 'seek') || this.may(from, 'media')
  }

  /** Check a local action. When it isn't allowed, remember that so the UI can say why. */
  private allowed(perm: Perm): boolean {
    if (this.removed) return false
    if (this.can(this.selfId, perm)) return true
    this.denied = { perm, at: Date.now() }
    this.rebuild()
    return false
  }

  /** We just got here (or back), so we take the room's word for how things stand. */
  private fresh(): boolean {
    if (this.ident && this.linkAt - this.startAt > HOST_FRESH_MS) return false
    return this.now() - this.linkAt < FRESH_MS
  }

  /** Which right a new state from someone else needs. */
  private needs(media: Media | null, playing: boolean, position: number, rate: number): Perm | null {
    const cur = this.st
    if (JSON.stringify(media) !== JSON.stringify(cur.media)) return 'media'
    if (this.jumps(position, rate) && playing === cur.playing) return 'seek'
    return playing !== cur.playing ? 'control' : null
  }

  private jumps(position: number, rate: number): boolean {
    return Math.abs(rate - this.st.rate) > 0.01 || Math.abs(position - this.expected()) > 2
  }

  /** Host: change the rules, sign them and send them to everyone. Changes run one after another. */
  private publish(change: (p: Policy) => Partial<Omit<Policy, 'v' | 'host' | 'hosts'>>) {
    const ident = this.ident
    if (!ident) return
    this.publishing = this.publishing.then(async () => {
      if (this.closed) return
      const base: Policy = this.policy ?? { v: this.lastV, host: this.selfId, hosts: [], ...OPEN }
      const others = base.hosts.filter((id) => id !== this.selfId && this.members.has(id))
      const next: Policy = {
        ...base,
        ...change(base),
        v: Math.max(Date.now(), base.v + 1),
        host: this.selfId,
        hosts: [this.selfId, ...others],
      }
      const pj = JSON.stringify(next)
      const sig = await sign(ident.priv, policyData(this.room, pj))
      if (this.closed) return
      const env = { key: ident.pub, pj, sig }
      this.acceptPolicy(next, env)
      ident.save?.(next, this.bannedIp)
      this.cast({ t: 'pol', ...env } satisfies Wire)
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
    if (!this.ident && (p.banned.includes(this.dev) || p.out.includes(this.selfId))) return this.remove('banned')
    for (const [id, m] of this.members) if (m.dev && m.dev !== this.dev && p.banned.includes(m.dev)) this.dropPeer(id)
    for (const id of p.out)
      if (id !== this.selfId && !this.blocked.has(id)) {
        if (this.members.has(id)) this.dropPeer(id)
        else this.blocked.add(id)
      }
    // Now we know who the host is. What they told us before that counted like anyone's word.
    if (!this.ident) for (const id of p.hosts) if (this.members.has(id) && !prev?.hosts.includes(id)) this.meetHost(id)
    this.rebuild()
  }

  /** CueUp 1.4 doesn't answer questions. With such a host, the room still has to tell. */
  private hostHere(): boolean {
    return [...this.members].some(([id, m]) => m.v >= VERSION && this.isHost(id))
  }

  /** The host is here, so chat and playlist come from them and not from hearsay. */
  private meetHost(id: string) {
    if ((this.members.get(id)?.v ?? 0) < VERSION) return
    if (this.fresh()) {
      this.pl.restart(this.selfId)
      this.plRev = this.pl.size ? 1 : 0
      this.plBy = ''
      this.feed = this.feed.filter((f) => f.type !== 'chat' || f.from === this.selfId || !this.feedIds.delete(f.id))
    }
    this.t.send({ t: 'ask' } satisfies Wire, id)
  }

  /** Host: tell everyone (and the person) that they are out. Signed, so nobody else can do it. */
  private sendKick(peer: string, ban: boolean) {
    const ident = this.ident
    if (!ident) return
    if (ban) this.publish((p) => (p.out.includes(peer) ? {} : { out: [...p.out, peer].slice(-100) }))
    const ts = Date.now()
    void sign(ident.priv, kickData(this.room, peer, ban, ts)).then((sig) => {
      if (this.closed) return
      const msg = { t: 'kick', peer, ban, ts, sig } satisfies Wire
      this.cast(msg)
      if (!this.members.has(peer)) this.t.send(msg, peer)
    })
  }

  /** Stop listening to someone and drop the connection a moment later (after a kick has gone out). */
  private dropPeer(id: string) {
    this.blocked.add(id)
    this.forget(id)
    setTimeout(() => this.t.drop(id), 1500)
    this.setStatus()
  }

  private forget(id: string) {
    this.members.delete(id)
    this.sent.delete(id)
    this.files.forget(id)
    this.setHold(id, null)
    this.quiet.delete(id)
  }

  private remove(kind: 'kicked' | 'banned') {
    this.removed = kind
    this.rebuild()
    this.leave()
  }

  /** Host: someone came in from a banned address. */
  private checkAddress(id: string) {
    if (!this.ident || !this.bannedIp.length) return
    void this.t
      .address(id)
      .then((a) => (a ? hashAddress(this.room, a) : null))
      .then((ip) => {
        if (!ip || !this.bannedIp.includes(ip) || !this.members.has(id)) return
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

  private commitPlaylist(act: PlaylistAction) {
    this.plRev += 1
    this.plBy = this.selfId
    this.cast({ t: 'pl', items: this.pl.items, gone: this.pl.deleted, rev: this.plRev, by: this.plBy, act } satisfies Wire)
    if (act !== 'pl-move') this.logEvent(this.selfId, act, this.expected())
    this.rebuild()
  }

  /**
   * Only one peer advances when a video ends, so nobody skips twice: the host, then the lowest id.
   * Returns how many come before us, or -1 when we may not change the video.
   */
  private turn(): number {
    if (this.removed || !this.can(this.selfId, 'media')) return -1
    const key = (id: string) => (this.isHost(id) ? '0' : '1') + id
    return [...this.members.keys()].filter((id) => this.can(id, 'media') && key(id) < key(this.selfId)).length
  }

  private latency(peer: string): number {
    const rtt = this.members.get(peer)?.rtt
    return (rtt ?? 80) / 2
  }

  /** Whoever may change the position may also keep the time. If nobody may, everyone is equal. */
  private keepers(): string[] {
    const all = [this.selfId, ...this.members.keys()]
    const may = all.filter((id) => this.can(id, 'seek') && this.can(id, 'control'))
    return may.length ? may : all
  }

  /** The keeper with the lowest id sends ticks. */
  private isKeeper(): boolean {
    const all = this.keepers()
    return all.includes(this.selfId) && !all.some((id) => id < this.selfId)
  }

  /** The member with the lowest id sends the chat history. */
  private isLeader(exclude?: string): boolean {
    for (const id of this.members.keys()) if (id !== exclude && id < this.selfId) return false
    return true
  }

  private card(): Card {
    const now = this.now()
    return {
      lin: this.lin,
      age: Math.max(0, now - this.born),
      solo: this.solo && (!this.members.size || now - this.linkAt < FRESH_MS),
      alone: this.members.size < 2,
    }
  }

  private sendState(to: string, ref = false) {
    const card = this.card()
    this.t.send({ t: 'st', ...this.st, position: this.expected(), ...card, dur: this.dur, ref } satisfies Wire, to)
    return card
  }

  /** Send our state to someone who seems to have missed something. Not again and again. */
  private offer(to: string, ref = false) {
    if (this.once('offer:' + to, 2000)) this.sendState(to, ref)
  }

  private sendPlaylist(to: string) {
    if (!this.pl.size && this.plRev === 0) return
    this.t.send({ t: 'pl', items: this.pl.items, gone: this.pl.deleted, rev: this.plRev, by: this.plBy } satisfies Wire, to)
  }

  private onJoin(id: string) {
    if (this.blocked.has(id) || this.closed) return
    this.checkClock()
    this.t.send(this.hello(), id)
    // Pass the rules on, so newcomers get them even when the host is away.
    if (this.polEnv) this.t.send({ t: 'pol', ...this.polEnv } satisfies Wire, id)
  }

  /** They said hello and are welcome: tell them how things stand. */
  private greet(id: string) {
    this.sent.set(id, this.sendState(id))
    this.sendPlaylist(id)
    this.files.greet(id)
    if (this.ads.get(this.selfId)?.skip === false) this.castAd(true, id)
    if (this.ident || this.isLeader(id)) this.sendHistory(id)
    this.measure(id)
  }

  private sendHistory(to: string) {
    const items = this.feed
      .filter((f): f is Extract<FeedItem, { type: 'chat' }> => f.type === 'chat')
      .slice(-40)
      .map(({ id, from, name, color, text, ts, mentions }) => ({ id, from, name, color, text, ts, mentions }))
    if (items.length) this.t.send({ t: 'hist', items } satisfies Wire, to)
  }

  private onLeave(id: string) {
    const m = this.members.get(id)
    if (!m) return
    const wasHost = this.isHost(id)
    const waited = this.held
    this.forget(id)
    if (waited) this.fetchOld()
    this.logEvent(id, 'left', this.expected(), m)
    // The host's other tab is gone. The rules still name it, so sign them again.
    if (this.ident && wasHost) this.publish(() => ({}))
    this.setStatus()
  }

  private onWire(raw: unknown, from: string, relay?: RelayInfo) {
    if (!raw || typeof raw !== 'object' || this.closed || this.blocked.has(from)) return
    const msg = raw as Record<string, unknown>
    if (!relay || !this.isHost(from)) return this.handle(msg, from)
    // It names the host as its sender, but came through someone else. Only a signature proves it.
    const { sig, signed } = relay
    this.letters = this.letters.then(async () => {
      if (sig && this.hostKey && (await verify(this.hostKey, signed, sig)) && !this.closed) this.handle(msg, from)
    })
  }

  private handle(msg: Record<string, unknown>, from: string) {
    this.checkClock()
    if (msg.t === 'hi') return this.onHi(msg, from)
    if (msg.t === 'pol') return this.onPolicy(msg)
    if (msg.t === 'kick') return this.onKick(msg)
    // Everyone else says hello first.
    if (!this.members.has(from)) {
      // CueUp 1.4 says what it shares before it says hello. Only members count as owners anyway.
      if (msg.t === 'have' || msg.t === 'gone') this.files.onWire(msg, from)
      return
    }
    switch (msg.t) {
      case 'st':
        return this.onState(msg, from)
      case 'tk':
        return this.onTick(msg, from)
      case 'ask':
        // Whoever has been the host here for a while has the last word.
        this.sendState(from, !!this.ident && !this.fresh())
        this.sendPlaylist(from)
        if (this.ident) this.sendHistory(from)
        return
      case 'ad':
        return this.onAd(msg, from)
      case 'chat': {
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, MAX_CHAT) : ''
        const id = typeof msg.id === 'string' ? msg.id.slice(0, 24) : ''
        const m = this.members.get(from)
        if (!text || !id || !this.may(from, 'chat')) return
        this.pushFeed({
          id,
          type: 'chat',
          from,
          name: m?.name ?? '?',
          color: m?.color ?? COLORS[0],
          text,
          ts: cleanTs(msg.ts),
          mentions: idList(msg.men),
        })
        this.rebuild()
        return
      }
      case 'hist':
        return this.onHistory(msg, from)
      case 're':
        if (typeof msg.e === 'string' && (REACTIONS as readonly string[]).includes(msg.e) && this.may(from, 'react')) {
          this.emitReaction(msg.e, from)
        }
        return
      case 'pl':
        return this.onPlaylist(msg, from)
      case 'have':
      case 'gone':
        return this.files.onWire(msg, from)
    }
  }

  private onHi(msg: Record<string, unknown>, from: string) {
    const name = cleanName(msg.name) || 'Gast'
    const color = cleanColor(msg.color)
    const dev = typeof msg.dev === 'string' && msg.dev ? msg.dev.slice(0, 32) : undefined
    const known = this.members.get(from)
    if (dev && dev !== this.dev && this.policy?.banned.includes(dev)) {
      // Banned device is back. The host tells it so; everyone else just stops listening.
      // Quietly: they were already removed once.
      this.sendKick(from, true)
      this.dropPeer(from)
      return
    }
    if (!known && !this.members.size) {
      this.linkAt = this.now()
      if (this.ads.get(this.selfId)?.skip === false) this.unsure = this.linkAt
    }
    this.members.set(from, {
      id: from,
      name,
      color,
      self: false,
      rtt: known?.rtt ?? null,
      host: false,
      dev,
      deny: [],
      v: num(msg.v, 1, 1000) ?? 1,
    })
    // They may have lost sight of us while we still knew them, or the other way round.
    if (msg.re !== true) this.t.send({ ...this.hello(), re: true }, from)
    if (!known) {
      // Don't list everyone who was already here when we arrived.
      if (this.settled) this.logEvent(from, 'joined', this.expected())
      this.checkAddress(from)
      if (!this.ident && this.isHost(from)) this.meetHost(from)
      this.greet(from)
    }
    this.setStatus()
  }

  private onPolicy(msg: Record<string, unknown>) {
    const key = typeof msg.key === 'string' ? msg.key : ''
    const pj = typeof msg.pj === 'string' ? msg.pj : ''
    const sig = typeof msg.sig === 'string' ? msg.sig : ''
    // The host trusts only its own rules, from the same party in another tab.
    if (!key || !pj || !sig || pj.length > 50_000 || (this.hostKey && key !== this.hostKey)) return
    if (this.polEnv?.sig === sig) return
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
      if (this.ident) {
        if (p.v <= Math.max(this.lastV, this.policy?.v ?? 0)) return
        this.acceptPolicy(p, { key, pj, sig })
        this.bannedIp = ids(this.ident.stored?.() ?? this.bannedIp, 200)
        this.ident.save?.(p, this.bannedIp)
        if (!p.hosts.includes(this.selfId)) this.publish(() => ({}))
        return
      }
      if (!this.hostFp) {
        this.hostFp = fp
        this.trust.remember?.(fp)
      }
      this.acceptPolicy(p, { key, pj, sig })
    })()
  }

  private onKick(msg: Record<string, unknown>) {
    const peer = typeof msg.peer === 'string' ? msg.peer : ''
    const ts = num(msg.ts)
    const key = this.hostKey
    if (!peer || ts === null || typeof msg.sig !== 'string' || !key || this.blocked.has(peer)) return
    if (peer === this.selfId && this.ident) return
    if (Math.abs(Date.now() - ts) > KICK_MAX_AGE) return
    const ban = msg.ban === true
    void verify(key, kickData(this.room, peer, ban, ts), msg.sig).then((ok) => {
      if (!ok || this.closed) return
      if (peer === this.selfId) return this.remove(ban ? 'banned' : 'kicked')
      const m = this.members.get(peer)
      if (m) this.logEvent(peer, 'removed', this.expected(), m)
      this.dropPeer(peer)
    })
  }

  private onState(msg: Record<string, unknown>, from: string) {
    const rev = count(msg.rev)
    let position = num(msg.position, 0, 1e7)
    let rate = num(msg.rate, 0.05, 4)
    const by = msg.by
    const playing = msg.playing
    if (rev === null || position === null || rate === null || typeof by !== 'string' || typeof playing !== 'boolean') return
    const media = msg.media === null ? null : sanitizeMedia(msg.media)
    if (msg.media !== null && !media) return
    const act = ACTIONS.includes(msg.act) ? (msg.act as Action) : null
    // An action comes from the person who did it. Passing on someone else's is a catch-up.
    if (act && by !== from) return
    const need = this.needs(media, playing, position, rate)
    if (act && !this.mayChange(from, need)) return
    const fresh = this.fresh()
    if (!fresh && rev - this.st.rev > MAX_STEP) return

    // Both sides judge with the numbers they told each other when they met.
    const met = this.sent.get(from)
    if (!act) this.sent.delete(from)
    const mine = met?.lin === this.lin ? met : this.card()
    const lin = typeof msg.lin === 'string' && msg.lin ? msg.lin.slice(0, 24) : null
    const age = num(msg.age, 0) ?? 0
    const theirs = rank({ rev, media })
    const ours = rank(this.st)
    // They turned ours down, and they are the host, or may change this while we may not.
    const overruled =
      msg.ref === true &&
      theirs > 0 &&
      !this.ident &&
      (this.isHost(from) || (this.mayChange(from, need) && !this.mayChange(this.selfId, need)))

    // Only our clock is wrong. Nobody changed anything.
    const known = this.unsure !== null && !act && rev === this.st.rev && by === this.st.by
    let take: boolean
    if (overruled) take = known || lin !== this.lin || rev !== this.st.rev || by !== this.st.by
    else if (lin && lin !== this.lin) {
      if (theirs !== ours) take = theirs > ours
      else take = age > mine.age || (age === mine.age && lin > mine.lin)
      // Both sides think theirs is older. The higher id settles it.
      if (!take && msg.ref === true && theirs) take = !this.ident && lin > this.lin
      if (!take) {
        // Still in their own history although ours counts: bring them in.
        if (theirs && msg.ref !== true && (act || !met)) this.offer(from, true)
        return
      }
    } else if (!act && met && lin && mine.solo !== (msg.solo === true) && !(mine.alone && msg.alone === true)) {
      take = mine.solo
    } else if (known || (!act && met && lin && mine.alone && msg.alone === false && rev === this.st.rev && by === this.st.by)) {
      // Nobody changed anything, but the others stayed together and may have waited for an ad.
      take = true
    } else take = this.wins(rev, by)
    if (!take) return

    if (!act && !fresh && !known && !this.mayChange(from, need)) {
      this.offer(from, true)
      return
    }

    // Play and pause don't bring a jump along from someone who may not jump.
    // Coming back from being alone, or with a wrong clock, it is us who are somewhere else.
    const back = this.unsure !== null || (!act && this.now() - this.linkAt < FRESH_MS)
    if (need === 'control' && !back && this.jumps(position, rate) && !this.may(from, 'seek')) {
      position = this.expected()
      rate = this.st.rate
    }
    const moved = !!lin && lin !== this.lin
    const queueId = typeof msg.queueId === 'string' && msg.queueId ? msg.queueId.slice(0, 24) : null
    this.become({ media, playing, position, rate, rev, by, queueId })
    this.anchor = this.now() - this.latency(from)
    this.noteDuration(num(msg.dur, 0) ?? 0)
    // An action may be from before we slept. Only an answer tells the time.
    if (!act) {
      this.unsure = null
      this.solo = false
    }
    if (lin && moved) {
      this.lin = lin
      this.born = this.now() - age
      // Whoever was with us before comes along.
      for (const id of this.members.keys()) if (id !== from) this.sendState(id)
    }
    if (act === 'play' && msg.go === true) this.skipAds()
    if (act) this.logEvent(from, act, position)
    this.rebuild()
  }

  private onTick(msg: Record<string, unknown>, from: string) {
    const rev = count(msg.rev)
    const position = num(msg.position, 0, 1e7)
    if (rev === null || position === null || typeof msg.by !== 'string') return
    const keepers = this.keepers()
    if (typeof msg.lin === 'string' && msg.lin !== this.lin) return this.offer(from)
    if (this.wins(rev, msg.by)) {
      // We missed something. Ask someone whose answer counts.
      const who = keepers.includes(from) ? from : keepers.find((id) => id !== this.selfId)
      if (who) this.t.send({ t: 'ask' } satisfies Wire, who)
      return
    }
    if (rev !== this.st.rev || msg.by !== this.st.by) return this.offer(from)
    const pr = count(msg.pr)
    if (pr !== null && pr > this.plRev && this.once('ask:' + from, 10_000)) this.t.send({ t: 'ask' } satisfies Wire, from)
    if (pr !== null && pr < this.plRev && this.once('pl:' + from, 10_000)) this.sendPlaylist(from)
    this.noteDuration(num(msg.dur, 0) ?? 0)
    if (!this.st.playing || this.held || !keepers.includes(from)) return
    const theirs = position + (this.st.rate * this.latency(from)) / 1000
    const off = Math.abs(this.expected() - theirs)
    if (off > 2 && !this.fresh() && !this.may(from, 'seek')) return
    if (off > 0.25) {
      this.st = { ...this.st, position: theirs }
      this.anchor = this.now()
      this.rebuild()
    }
  }

  private onHistory(msg: Record<string, unknown>, from: string) {
    // Only for newcomers. Later on it would be a way to put words into someone's mouth.
    if (!Array.isArray(msg.items) || !(this.isHost(from) || (this.fresh() && !this.hostHere()))) return
    for (const it of msg.items.slice(-50)) {
      if (!it || typeof it !== 'object') continue
      const text = typeof it.text === 'string' ? it.text.trim().slice(0, MAX_CHAT) : ''
      const id = typeof it.id === 'string' ? it.id.slice(0, 24) : ''
      if (!text || !id || it.from === this.selfId) continue
      this.pushFeed({
        id,
        type: 'chat',
        from: typeof it.from === 'string' ? it.from.slice(0, 64) : '',
        name: cleanName(it.name) || '?',
        color: cleanColor(it.color),
        text,
        ts: cleanTs(it.ts, 30 * 24 * 60 * 60_000),
        mentions: idList(it.mentions),
      })
    }
    this.feed.sort((a, b) => a.ts - b.ts)
    this.rebuild()
  }

  private onPlaylist(msg: Record<string, unknown>, from: string) {
    const rev = count(msg.rev)
    const by = msg.by
    const list = cleanPlaylist(msg.items, msg.gone)
    if (rev === null || typeof by !== 'string' || !list) return
    const act = msg.act === 'pl-add' || msg.act === 'pl-del' || msg.act === 'pl-move' ? msg.act : null
    const fresh = this.fresh()
    if ((act && by !== from) || (!fresh && rev - this.plRev > MAX_STEP)) return
    const newer = rev > this.plRev || (rev === this.plRev && by > this.plBy)
    if (list.old && !newer) return
    const theirs = list.old ? this.pl.fromOld(list.items, act === 'pl-del') : list
    const change = this.pl.diff(theirs)
    if ((change || act) && !this.may(from, 'media') && (act || !fresh || this.hostHere())) return
    if (change) this.pl.merge(theirs)
    if (newer) {
      this.plRev = rev
      this.plBy = by
    }
    if (change && (act === 'pl-add' || act === 'pl-del')) this.logEvent(from, act, this.expected())
    this.rebuild()
  }

  // ---------- ads ----------

  private waitingFor(): string[] {
    return [...this.ads].filter(([, a]) => !a.skip).map(([id]) => id)
  }

  /** A place the party passed a moment ago. Anything else is not to be trusted. */
  private justBefore(at: number | null | undefined): number | undefined {
    const now = this.expected()
    return typeof at === 'number' && at <= now && now - at < 5 ? at : undefined
  }

  /** Where an ad may let the video go on: no further than the time that passed meanwhile. */
  private after(id: string, at: number | null | undefined): number | undefined {
    const ad = this.ads.get(id)
    if (!ad || ad.skip || !this.held || typeof at !== 'number') return undefined
    const off = at - this.st.position
    return off > -5 && off < ((this.now() - ad.since) / 1000) * Math.max(1, this.st.rate) + 5 ? at : undefined
  }

  /** Someone's ad starts or ends. The party's clock stops and starts with it, at `where` if given. */
  private setHold(id: string, on: 'on' | null, where?: number) {
    const was = this.held
    const at = this.expected()
    const known = this.ads.get(id)
    if (on) this.ads.set(id, { at: this.now(), since: this.now(), skip: (this.quiet.get(id) ?? -Infinity) > this.now() })
    else if (!known) return
    else {
      this.ads.delete(id)
      if (known.skip) this.quiet.set(id, this.now() + AD_QUIET_MS)
    }
    if (was !== this.held || (!on && where !== undefined)) {
      this.st = { ...this.st, position: where ?? at }
      this.anchor = this.now()
    }
    this.rebuild()
  }

  private skipAds() {
    const at = this.expected()
    for (const a of this.ads.values()) a.skip = true
    this.st = { ...this.st, position: at }
    this.anchor = this.now()
  }

  private castAd(on: boolean, to?: string) {
    const msg = { t: 'ad', on, rev: this.st.rev, by: this.st.by, position: this.expected() } satisfies Wire
    if (to) this.t.send(msg, to)
    else this.cast(msg)
  }

  private onAd(msg: Record<string, unknown>, from: string) {
    const known = this.ads.get(from)
    const at = num(msg.position, 0, 1e7)
    const same = msg.rev === this.st.rev && msg.by === this.st.by && at !== null
    if (msg.on === true) {
      if (known) {
        known.at = this.now()
        return
      }
      this.setHold(from, 'on', same ? this.justBefore(at) : undefined)
      if (!this.ads.get(from)?.skip) this.logEvent(from, 'ad', this.expected())
      this.rebuild()
      return
    }
    if (!known) return
    // Everyone starts again at the same place: where the one with the ad is.
    this.setHold(from, null, same ? this.after(from, at + (this.st.rate * this.latency(from)) / 1000) : undefined)
    if (!known.skip) this.fetchOld()
  }

  // ---------- timers ----------

  /** After sleep our clock is behind. Don't tell anyone the time until someone told us. */
  private checkClock() {
    const now = this.now()
    const wall = this.wall?.() ?? 0
    const gone = now - this.lastNow
    const lost = this.wall ? wall - this.lastWall - gone : 0
    this.lastWall = wall
    this.lastNow = now
    // Silent for so long during our own ad: the others went on without us.
    if (lost > 2000 || (gone > AD_TIMEOUT_MS && this.ads.get(this.selfId)?.skip === false)) {
      this.unsure = now
      this.cast({ t: 'ask' } satisfies Wire)
    }
  }

  private clock() {
    return {
      t: 'tk',
      rev: this.st.rev,
      by: this.st.by,
      position: this.expected(),
      lin: this.lin,
      pr: this.plRev,
      dur: this.dur,
    } satisfies Wire
  }

  private tick() {
    this.checkClock()
    // Our own player can't tell us that the video is over: it doesn't run here, or the phone is asleep.
    const over = this.dur > 0 && this.grown < 3 && this.expected() > this.dur + OVERDUE
    if (over && this.unsure === null && this.nextPlaylistItem() && this.turn() === 0) this.ended(this.dur)
    const now = this.now()
    // Nobody answered, so nobody knows better.
    if (this.unsure !== null && this.members.size && now - Math.max(this.unsure, this.linkAt) > 10_000) this.unsure = null
    for (const [id, a] of [...this.ads])
      if (id !== this.selfId && now - a.at > AD_TIMEOUT_MS) {
        this.setHold(id, null)
        if (!a.skip) this.fetchOld()
      }
    if (this.ads.get(this.selfId)?.skip === false) this.castAd(true)
    this.beat++
    if (!this.st.media || !this.members.size || this.unsure !== null || !this.isKeeper()) return
    // While paused, now and then is enough: it only shows whether everyone got the last change.
    if ((!this.st.playing || this.held) && this.beat % 4) return
    const tk = this.clock()
    // Older versions play on during an ad. A clock that stands still would throw them back every time.
    for (const [id, m] of this.members) if (!this.held || m.v >= VERSION) this.t.send(tk, id)
  }

  private pingAll() {
    for (const id of this.members.keys()) this.measure(id)
  }

  private measure(id: string) {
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
    if (item.type === 'chat' && item.from !== this.selfId) this.heard++
    if (this.feed.length > MAX_FEED) this.feed.splice(0, this.feed.length - MAX_FEED)
  }

  private setStatus() {
    let next: Status = 'live'
    if (!this.members.size) {
      const health = this.t.health()
      if (!this.settled) next = 'connecting'
      else if (health === 'ok') next = 'alone'
      else if (health === 'blocked') next = 'blocked'
      else next = this.now() - this.startAt < PATIENCE_MS ? 'connecting' : 'offline'
    } else if (this.status === 'live') return this.rebuild()
    if (next === this.status && !this.members.size) return
    this.status = next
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
      .map(({ v: _v, ...m }): Member => ({ ...m, host: this.isHost(m.id), deny: (m.dev && p?.deny[m.dev]) || [] }))
      .sort((a, b) => Number(b.host) - Number(a.host) || a.name.localeCompare(b.name))
    const can = { ...ALL }
    for (const perm of PERMS) can[perm] = !this.removed && this.can(this.selfId, perm)
    this.snap = {
      selfId: this.selfId,
      status: this.status,
      state: { ...this.st },
      playlist: [...this.pl.items],
      members: [self, ...others],
      feed: [...this.feed],
      heard: this.heard,
      ads: this.waitingFor().map((id) => ({ id, name: this.nameOf(id), self: id === this.selfId })),
      held: this.held,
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
