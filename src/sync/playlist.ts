// The shared playlist. Everyone may change it at the same moment, so nothing is ever
// replaced as a whole: entries are merged one by one.
//
// - Every entry has a place (`p`, a number between its neighbours) and counts its moves (`u`).
//   The later move wins.
// - Deleted entries leave their id behind, so a slower device can't bring them back.
//
// The merge gives the same list on every device, whatever order the messages arrive in.
import { cleanName, cleanTitle, num } from './clean'
import { sanitizeMedia, type Media } from '../lib/media'

export interface PlaylistItem {
  id: string
  media: Media
  start: number
  title?: string
  addedBy: string
  addedName: string
  /** Place in the list. */
  p?: number
  /** Grows each time this entry moves. */
  u?: number
}

export const MAX_PLAYLIST = 100
const MAX_GONE = 300
/** Neighbours closer than this get fresh places. */
const MIN_GAP = 1e-6

type Placed = PlaylistItem & { p: number; u: number }

const order = (a: Placed, b: Placed) => a.p - b.p || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const newer = (a: Placed, b: Placed) => a.u > b.u || (a.u === b.u && a.p > b.p)

export class Playlist {
  private byId = new Map<string, Placed>()
  private gone = new Set<string>()
  private list: Placed[] = []

  get items(): readonly PlaylistItem[] {
    return this.list
  }
  get deleted(): string[] {
    return [...this.gone]
  }
  get size() {
    return this.list.length
  }
  has(id: string) {
    return this.byId.has(id)
  }

  add(item: PlaylistItem): PlaylistItem {
    const placed = { ...item, p: (this.list[this.list.length - 1]?.p ?? 0) + 1, u: 1 }
    this.byId.set(item.id, placed)
    this.sort()
    return placed
  }

  remove(id: string) {
    this.byId.delete(id)
    this.bury([id])
    this.sort()
  }

  move(id: string, to: number) {
    const rest = this.list.filter((x) => x.id !== id)
    const before = rest[to - 1]?.p ?? (rest[0]?.p ?? 1) - 2
    const after = rest[to]?.p ?? before + 2
    const u = Math.max(...this.list.map((x) => x.u)) + 1
    if (after - before > MIN_GAP) this.byId.set(id, { ...this.byId.get(id)!, p: (before + after) / 2, u })
    else {
      const next = [...rest]
      next.splice(to, 0, this.byId.get(id)!)
      next.forEach((x, i) => this.byId.set(x.id, { ...x, p: i + 1, u }))
    }
    this.sort()
  }

  /** What would change if we took this list in? */
  diff(theirs: Incoming): boolean {
    return (
      theirs.gone.some((id) => this.byId.has(id)) ||
      theirs.items.some((x) => {
        const mine = this.byId.get(x.id)
        return mine ? newer(x, mine) : !this.gone.has(x.id)
      })
    )
  }

  merge(theirs: Incoming) {
    this.bury(theirs.gone)
    for (const id of theirs.gone) this.byId.delete(id)
    for (const x of theirs.items) {
      if (this.gone.has(x.id)) continue
      const mine = this.byId.get(x.id)
      if (!mine || newer(x, mine)) this.byId.set(x.id, x)
    }
    this.sort()
  }

  /**
   * CueUp 1.4 and older send the whole list without places. Read it as: this order is new,
   * and with `removed` everything missing was deleted.
   */
  fromOld(items: PlaylistItem[], removed: boolean): Incoming {
    const same = items.length === this.list.length && items.every((x, i) => x.id === this.list[i].id)
    const u = Math.max(0, ...this.list.map((x) => x.u)) + (same ? 0 : 1)
    return {
      items: items.map((x, i) => ({ ...x, p: same ? this.list[i].p : i + 1, u })),
      gone: removed ? this.list.filter((x) => !items.some((y) => y.id === x.id)).map((x) => x.id) : [],
    }
  }

  /** Forget what others told us. Our own entries stay. */
  restart(self: string) {
    for (const [id, x] of this.byId) if (x.addedBy !== self) this.byId.delete(id)
    this.gone.clear()
    this.sort()
  }

  private bury(ids: string[]) {
    for (const id of ids) this.gone.add(id)
    for (const id of this.gone) {
      if (this.gone.size <= MAX_GONE) break
      this.gone.delete(id)
    }
  }

  private sort() {
    this.list = [...this.byId.values()].sort(order)
    for (const x of this.list.splice(MAX_PLAYLIST)) this.byId.delete(x.id)
  }
}

export interface Incoming {
  items: Placed[]
  gone: string[]
}

/** Check a playlist from the network. `old`: it came without places (CueUp 1.4 and older). */
export function cleanPlaylist(rawItems: unknown, rawGone: unknown): (Incoming & { old: boolean }) | null {
  if (!Array.isArray(rawItems)) return null
  const items: Placed[] = []
  const seen = new Set<string>()
  let old = !Array.isArray(rawGone)
  for (const it of rawItems.slice(0, MAX_PLAYLIST)) {
    if (!it || typeof it !== 'object') continue
    const o = it as Record<string, unknown>
    const id = typeof o.id === 'string' ? o.id.trim().slice(0, 24) : ''
    if (!id || seen.has(id)) continue
    const media = sanitizeMedia(o.media)
    if (!media) continue
    seen.add(id)
    const p = num(o.p, -1e9, 1e9)
    const u = num(o.u, 0, 1e9)
    if (p === null || u === null) old = true
    const item: Placed = {
      id,
      media,
      start: num(o.start, 0, 1e7) ?? 0,
      addedBy: typeof o.addedBy === 'string' ? o.addedBy.slice(0, 64) : '',
      addedName: cleanName(o.addedName) || '?',
      p: p ?? 0,
      u: u ?? 0,
    }
    const title = cleanTitle(o.title)
    if (title) item.title = title
    items.push(item)
  }
  const gone = Array.isArray(rawGone) ? rawGone.filter((x): x is string => typeof x === 'string' && x.length <= 24).slice(-MAX_GONE) : []
  return { items, gone, old }
}
