// Files shared straight from someone's computer.
//
// The owner keeps the file. Everyone else asks the owner for pieces of it (512 KiB each)
// when their player needs them, plus a few pieces ahead so playback never waits.
// The pieces are the original bytes, so picture and sound are exactly the original.
// Nothing is uploaded anywhere: pieces go from one browser to the other over the
// encrypted P2P link.
//
// Size doesn't matter: no step ever reads the whole file. The owner reads only the piece
// asked for, guests keep at most CACHE_BYTES. A 20 GB film works like a 20 MB clip.
import type { LocalMedia } from '../lib/media'
import type { Transport } from './transport'

export const PIECE = 512 * 1024
/** Pieces to fetch ahead of what the player asked for (8 MB: about a second of a 4K film). */
const AHEAD = 16
/** Requests in flight at once. */
const PARALLEL = 8
const CACHE_BYTES = 256 * 1024 * 1024
const RETRY_MS = 1500
/** Give up on a piece after this long without the owner. */
const GIVE_UP_MS = 60_000
/** Biggest file a browser without streaming may load whole (it has to fit in memory). */
export const WHOLE_MAX = 1024 * 1024 * 1024

/** What the party tells the file share. */
export interface FileGate {
  /** Your own device id. */
  dev(): string
  /** May this peer get pieces from us? */
  mayFetch(peer: string): boolean
  /** Everyone here with this device id. The same browser can be open in two tabs. */
  peersOf(dev: string): string[]
  /** Can we reach this peer directly? Files don't travel through other people. */
  near(peer: string): boolean
  /** Tell everyone in the party, or one of them. */
  send(data: unknown, to?: string): void
  changed(): void
}

/** Where a shared file comes from, as seen from this device. */
export type FileSource =
  /** You share it. Keep the tab open. */
  | { state: 'mine' }
  /** You shared it, then reloaded. Pick it again. */
  | { state: 'pick' }
  /** The owner is here and has the file. */
  | { state: 'ready' }
  /** The owner is here but has to pick the file again. */
  | { state: 'waiting' }
  /** The owner isn't here right now. */
  | { state: 'away' }
  /** The owner is here, but there is no direct connection to them. */
  | { state: 'far' }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** A piece that is on its way, or waiting for its turn. */
interface Job {
  key: string
  m: LocalMedia
  b: number
  /** The player waits for it. Otherwise it is read-ahead. */
  urgent: boolean
  running: AbortController | null
  promise: Promise<ArrayBuffer>
  resolve: (buf: ArrayBuffer) => void
  reject: (e: Error) => void
}

export class FileShare {
  private mine = new Map<string, Blob>()
  /** File id -> peers that said they have it. */
  private have = new Map<string, Set<string>>()
  private cache = new Map<string, ArrayBuffer>()
  private cacheBytes = 0
  private jobs = new Map<string, Job>()
  /** Where the player reads. Some files keep picture and sound apart, so the last two places count. */
  private spots: number[] = []
  private current: string | null = null
  private got: string | null = null

  constructor(
    private t: Transport,
    private gate: FileGate,
  ) {
    t.serveBytes?.((req, from) => this.answer(req, from))
  }

  /** Someone joined the party: tell them what we share. */
  greet(peer: string) {
    for (const id of this.mine.keys()) this.gate.send({ t: 'have', id }, peer)
  }

  /** Someone left the party. */
  forget(peer: string) {
    for (const s of this.have.values()) s.delete(peer)
  }

  /** Start sharing a file from this device. */
  share(id: string, file: Blob) {
    this.mine.set(id, file)
    this.gate.send({ t: 'have', id })
    this.gate.changed()
  }

  /** The file itself, when it is on this device. */
  blob(id: string): Blob | null {
    return this.mine.get(id) ?? null
  }

  /** Did any piece of this file reach us yet? If not, a player error says nothing about the format. */
  arrived(id: string): boolean {
    return this.got === id
  }

  /** Only the file that is playing stays shared. Everything else is dropped. */
  keep(media: { kind: string; id?: string } | null) {
    const id = media?.kind === 'local' ? (media.id ?? null) : null
    if (id === this.current) return
    this.current = id
    this.spots = []
    for (const job of [...this.jobs.values()]) this.cancel(job)
    for (const fid of [...this.mine.keys()]) {
      if (fid === id) continue
      this.mine.delete(fid)
      this.gate.send({ t: 'gone', id: fid })
    }
    for (const key of [...this.cache.keys()]) if (!key.startsWith(id + ':')) this.uncache(key)
  }

  source(m: LocalMedia): FileSource {
    if (this.mine.has(m.id)) return { state: 'mine' }
    if (m.dev === this.gate.dev()) return { state: 'pick' }
    const peers = this.gate.peersOf(m.dev)
    if (!peers.length) return { state: 'away' }
    if (this.owner(m)) return { state: 'ready' }
    return { state: peers.some((p) => this.have.get(m.id)?.has(p)) ? 'far' : 'waiting' }
  }

  /** Bytes `start` to `end` (not included) of a shared file. */
  async read(m: LocalMedia, start: number, end: number): Promise<ArrayBuffer> {
    end = Math.min(end, m.size)
    if (start >= end) return new ArrayBuffer(0)
    const own = this.mine.get(m.id)
    if (own) {
      this.got = m.id
      return own.slice(start, end).arrayBuffer()
    }
    const first = Math.floor(start / PIECE)
    const last = Math.floor((end - 1) / PIECE)
    const count = Math.ceil(m.size / PIECE)
    this.lookAt(last)
    const needed: Promise<ArrayBuffer>[] = []
    for (let b = first; b <= last; b++) needed.push(this.piece(m, b, true))
    for (let b = last + 1; b < Math.min(count, last + 1 + AHEAD); b++) this.piece(m, b, false).catch(() => {})
    const parts = await Promise.all(needed)
    const out = new Uint8Array(end - start)
    let o = 0
    parts.forEach((buf, i) => {
      const at = (first + i) * PIECE
      const s = Math.max(start, at) - at
      const e = Math.min(end, at + buf.byteLength) - at
      out.set(new Uint8Array(buf, s, e - s), o)
      o += e - s
    })
    return out.buffer
  }

  /** The whole file, for browsers that can't stream it. Only up to WHOLE_MAX. */
  async readAll(m: LocalMedia, progress: (done: number) => void): Promise<Blob> {
    const own = this.mine.get(m.id)
    if (own) return own
    if (m.size > WHOLE_MAX) throw new Error('too big')
    const count = Math.ceil(m.size / PIECE)
    const parts: ArrayBuffer[] = new Array(count)
    const stop = new AbortController()
    let next = 0
    let done = 0
    const worker = async () => {
      while (next < count) {
        const b = next++
        parts[b] = await this.fetchPiece(m, b, stop.signal)
        done += parts[b].byteLength
        progress(done / m.size)
      }
    }
    try {
      await Promise.all(Array.from({ length: PARALLEL }, worker))
    } catch (e) {
      stop.abort()
      throw e
    }
    return new Blob(parts, { type: m.mime })
  }

  onWire(msg: Record<string, unknown>, from: string) {
    if ((msg.t !== 'have' && msg.t !== 'gone') || typeof msg.id !== 'string' || msg.id.length > 24) return
    let set = this.have.get(msg.id)
    if (msg.t === 'have') {
      if (!set) {
        // Nobody shares hundreds of files at once. Forget the oldest.
        for (const id of this.have.keys()) if (this.have.size >= 100) this.have.delete(id)
        this.have.set(msg.id, (set = new Set()))
      }
      set.add(from)
    } else set?.delete(from)
    this.gate.changed()
  }

  // ---------- internals ----------

  /** A person with the file whom we reach directly. */
  private owner(m: LocalMedia): string | null {
    const has = this.have.get(m.id)
    return this.gate.peersOf(m.dev).find((p) => has?.has(p) && this.gate.near(p)) ?? null
  }

  /** The player reads here now. Read-ahead for places it has left only blocks the line. */
  private lookAt(b: number) {
    const covers = (spot: number, x: number) => x >= spot - 1 && x <= spot + AHEAD
    this.spots = [b, ...this.spots.filter((s) => !covers(s, b) && !covers(b, s))].slice(0, 2)
    for (const job of [...this.jobs.values()]) {
      if (!job.urgent && !this.spots.some((s) => covers(s, job.b))) this.cancel(job)
    }
  }

  private piece(m: LocalMedia, b: number, urgent: boolean): Promise<ArrayBuffer> {
    const key = m.id + ':' + b
    const hit = this.cache.get(key)
    if (hit) {
      // Most recently used goes to the end.
      this.cache.delete(key)
      this.cache.set(key, hit)
      return Promise.resolve(hit)
    }
    let job = this.jobs.get(key)
    if (job) job.urgent ||= urgent
    else {
      let resolve!: Job['resolve']
      let reject!: Job['reject']
      const promise = new Promise<ArrayBuffer>((ok, fail) => {
        resolve = ok
        reject = fail
      })
      // Read-ahead that gets cancelled is nobody's problem.
      promise.catch(() => {})
      job = { key, m, b, urgent, running: null, promise, resolve, reject }
      this.jobs.set(key, job)
    }
    this.pump()
    return job.promise
  }

  /** Start the most important waiting pieces, at most PARALLEL at once. */
  private pump() {
    const jobs = [...this.jobs.values()]
    const near = (j: Job) => {
      const i = this.spots.findIndex((s) => j.b > s && j.b <= s + AHEAD)
      return i < 0 ? 1e9 : i * 1e6 + j.b - this.spots[i]
    }
    const waiting = jobs
      .filter((j) => !j.running)
      .sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.urgent ? a.b - b.b : near(a) - near(b)))
    let busy = jobs.length - waiting.length
    for (const job of waiting) {
      if (busy >= PARALLEL) {
        if (!job.urgent) return
        // The player waits for this one: make room by giving up the least useful read-ahead.
        const loser = jobs.filter((j) => j.running && !j.urgent).sort((a, b) => near(b) - near(a))[0]
        if (!loser) return
        this.cancel(loser)
      } else busy++
      this.run(job)
    }
  }

  private run(job: Job) {
    const ctl = (job.running = new AbortController())
    this.fetchPiece(job.m, job.b, ctl.signal)
      .then(
        (buf) => {
          if (this.current === job.m.id) this.store(job.key, buf)
          job.resolve(buf)
        },
        (e: Error) => job.reject(e),
      )
      .finally(() => {
        if (this.jobs.get(job.key) === job) this.jobs.delete(job.key)
        this.pump()
      })
  }

  private cancel(job: Job) {
    if (this.jobs.get(job.key) === job) this.jobs.delete(job.key)
    job.running?.abort()
    job.reject(new Error('not needed any more'))
  }

  private async fetchPiece(m: LocalMedia, b: number, signal: AbortSignal): Promise<ArrayBuffer> {
    const want = Math.min(PIECE, m.size - b * PIECE)
    const until = Date.now() + GIVE_UP_MS
    for (;;) {
      if (signal.aborted) throw new Error('not needed any more')
      if (this.current !== m.id) throw new Error('not playing')
      const peer = this.owner(m)
      if (peer && this.t.fetchBytes) {
        try {
          const buf = await this.t.fetchBytes(peer, { id: m.id, b }, 30_000, signal)
          if (buf.byteLength === want) {
            this.got = m.id
            return buf
          }
        } catch {
          /* try again */
        }
      }
      if (signal.aborted) throw new Error('not needed any more')
      if (Date.now() > until) throw new Error('file not available')
      await sleep(RETRY_MS)
    }
  }

  private store(key: string, buf: ArrayBuffer) {
    if (this.cache.has(key)) return
    this.cache.set(key, buf)
    this.cacheBytes += buf.byteLength
    for (const k of this.cache.keys()) {
      if (this.cacheBytes <= CACHE_BYTES) break
      this.uncache(k)
    }
  }

  private uncache(key: string) {
    const buf = this.cache.get(key)
    if (!buf) return
    this.cache.delete(key)
    this.cacheBytes -= buf.byteLength
  }

  private async answer(raw: unknown, from: string): Promise<ArrayBuffer> {
    const r = raw as { id?: unknown; b?: unknown } | null
    const b = r?.b
    if (!r || typeof r.id !== 'string' || typeof b !== 'number' || !Number.isSafeInteger(b) || b < 0) throw new Error('bad request')
    if (!this.gate.mayFetch(from)) throw new Error('not allowed')
    const file = this.mine.get(r.id)
    if (!file || r.id !== this.current) throw new Error('gone')
    const start = b * PIECE
    if (start >= file.size) throw new Error('out of range')
    return file.slice(start, Math.min(file.size, start + PIECE)).arrayBuffer()
  }
}
