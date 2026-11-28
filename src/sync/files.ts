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
  /** Peer id of the person with this device id, if they are here. */
  peerOf(dev: string): string | null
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class FileShare {
  private mine = new Map<string, Blob>()
  /** File id -> peers that said they have it. */
  private have = new Map<string, Set<string>>()
  private cache = new Map<string, ArrayBuffer>()
  private cacheBytes = 0
  private loading = new Map<string, Promise<ArrayBuffer>>()
  private active = 0
  private queue: (() => void)[] = []
  private current: string | null = null

  constructor(
    private t: Transport,
    private gate: FileGate,
  ) {
    t.serveBytes?.((req, from) => this.answer(req, from))
    t.on('message', (raw, from) => this.onWire(raw, from))
    t.on('join', (peer) => {
      for (const id of this.mine.keys()) t.send({ t: 'have', id }, peer)
    })
    t.on('leave', (peer) => {
      let hit = false
      for (const s of this.have.values()) hit = s.delete(peer) || hit
      if (hit) gate.changed()
    })
  }

  /** Start sharing a file from this device. */
  share(id: string, file: Blob) {
    this.mine.set(id, file)
    this.t.send({ t: 'have', id })
    this.gate.changed()
  }

  /** The file itself, when it is on this device. */
  blob(id: string): Blob | null {
    return this.mine.get(id) ?? null
  }

  /** Only the file that is playing stays shared. Everything else is dropped. */
  keep(media: { kind: string; id?: string } | null) {
    const id = media?.kind === 'local' ? (media.id ?? null) : null
    if (id === this.current) return
    this.current = id
    for (const fid of [...this.mine.keys()]) {
      if (fid === id) continue
      this.mine.delete(fid)
      this.t.send({ t: 'gone', id: fid })
    }
    for (const key of [...this.cache.keys()]) if (!key.startsWith(id + ':')) this.uncache(key)
  }

  source(m: LocalMedia): FileSource {
    if (this.mine.has(m.id)) return { state: 'mine' }
    if (m.dev === this.gate.dev()) return { state: 'pick' }
    const peer = this.gate.peerOf(m.dev)
    if (!peer) return { state: 'away' }
    return this.have.get(m.id)?.has(peer) ? { state: 'ready' } : { state: 'waiting' }
  }

  /** Bytes `start` to `end` (not included) of a shared file. */
  async read(m: LocalMedia, start: number, end: number): Promise<ArrayBuffer> {
    end = Math.min(end, m.size)
    if (start >= end) return new ArrayBuffer(0)
    const own = this.mine.get(m.id)
    if (own) return own.slice(start, end).arrayBuffer()
    const first = Math.floor(start / PIECE)
    const last = Math.floor((end - 1) / PIECE)
    const count = Math.ceil(m.size / PIECE)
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
    let next = 0
    let done = 0
    const worker = async () => {
      while (next < count) {
        const b = next++
        parts[b] = await this.fetchPiece(m, b)
        done += parts[b].byteLength
        progress(done / m.size)
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, worker))
    return new Blob(parts, { type: m.mime })
  }

  // ---------- internals ----------

  private piece(m: LocalMedia, b: number, urgent: boolean): Promise<ArrayBuffer> {
    const key = m.id + ':' + b
    const hit = this.cache.get(key)
    if (hit) {
      // Most recently used goes to the end.
      this.cache.delete(key)
      this.cache.set(key, hit)
      return Promise.resolve(hit)
    }
    const pending = this.loading.get(key)
    if (pending) return pending
    const p = this.slot(urgent, () => this.fetchPiece(m, b))
      .then((buf) => {
        if (this.current === m.id) this.store(key, buf)
        return buf
      })
      .finally(() => this.loading.delete(key))
    this.loading.set(key, p)
    return p
  }

  private async fetchPiece(m: LocalMedia, b: number): Promise<ArrayBuffer> {
    const want = Math.min(PIECE, m.size - b * PIECE)
    const until = Date.now() + GIVE_UP_MS
    for (;;) {
      if (this.current !== m.id) throw new Error('not playing')
      const peer = this.gate.peerOf(m.dev)
      if (peer && this.t.fetchBytes && this.have.get(m.id)?.has(peer)) {
        try {
          const buf = await this.t.fetchBytes(peer, { id: m.id, b }, 20_000)
          if (buf.byteLength === want) return buf
        } catch {
          /* try again */
        }
      }
      if (Date.now() > until) throw new Error('file not available')
      await sleep(RETRY_MS)
    }
  }

  /** Run at most PARALLEL fetches at once. Pieces the player waits for go first. */
  private slot<T>(urgent: boolean, run: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const go = () => {
        this.active++
        run()
          .then(resolve, reject)
          .finally(() => {
            this.active--
            this.queue.shift()?.()
          })
      }
      if (this.active < PARALLEL) go()
      else if (urgent) this.queue.unshift(go)
      else this.queue.push(go)
    })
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

  private onWire(raw: unknown, from: string) {
    if (!raw || typeof raw !== 'object') return
    const msg = raw as { t?: unknown; id?: unknown }
    if ((msg.t !== 'have' && msg.t !== 'gone') || typeof msg.id !== 'string' || msg.id.length > 24) return
    let set = this.have.get(msg.id)
    if (msg.t === 'have') {
      if (!set) this.have.set(msg.id, (set = new Set()))
      set.add(from)
    } else set?.delete(from)
    this.gate.changed()
  }
}
