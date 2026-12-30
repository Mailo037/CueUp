// Which pieces of a shared film are fetched, and in what order.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LocalMedia } from '../src/lib/media'
import { PIECE } from '../src/sync/files'
import { Stage, flush } from './net'

let s: Stage
beforeEach(() => {
  s = new Stage()
})
afterEach(() => s.end())

/** A 2 GB film that costs no memory. */
const film = () => {
  const size = 4000 * PIECE
  return {
    name: 'Film.mkv',
    size,
    type: 'video/x-matroska',
    slice: (a: number, b: number) => new Blob([new Uint8Array(b - a).fill(a / PIECE)]),
  } as unknown as File
}

async function watching(owners = 1) {
  const a = s.add('a', { started: true, device: 'LENALENA' })
  const b = s.add('b')
  const extra = Array.from({ length: owners - 1 }, (_, i) => s.add('a' + (i + 2), { device: 'LENALENA' }))
  await flush()
  return { a, b, extra }
}

describe('Reading a shared film', () => {
  it('serves the place the player jumped to first, and forgets the old read-ahead', async () => {
    const { a, b } = await watching()
    a.shareFile(film())
    await flush()
    const m = b.state.media as LocalMedia
    // A slow line: answers only come when we say so.
    const open: { b: number; go: () => void; stopped: boolean }[] = []
    s.net.serveBytes = (req, answer, signal) =>
      new Promise((ok, fail) => {
        const o = { b: (req as unknown as { b: number }).b, go: () => void answer().then(ok), stopped: false }
        signal?.addEventListener('abort', () => {
          o.stopped = true
          fail(new Error('aborted'))
        })
        open.push(o)
      })
    void b.files.read(m, 0, PIECE).catch(() => {})
    await flush()
    expect(open.map((o) => o.b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    // Three jumps, one after the other. The last one is what counts.
    void b.files.read(m, 1000 * PIECE, 1001 * PIECE).catch(() => {})
    void b.files.read(m, 2000 * PIECE, 2001 * PIECE).catch(() => {})
    const got = b.files.read(m, 3000 * PIECE, 3001 * PIECE)
    await flush()
    expect(open.map((o) => o.b)).toContain(3000)
    const alive = open.filter((o) => !o.stopped).map((o) => o.b)
    expect(alive.length).toBeLessThanOrEqual(8)
    expect(alive.filter((x) => x > 0 && x < 20)).toEqual([])
    open.find((o) => o.b === 3000)!.go()
    expect(new Uint8Array(await got)[0]).toBe(3000 % 256)
    // From here on it reads ahead at the new place.
    await flush()
    expect(open.filter((o) => !o.stopped).map((o) => o.b)).toContain(3001)
  })

  it('gets the film from the tab that has it, when its owner has two open', async () => {
    const { a, b, extra } = await watching(2)
    a.shareFile(film())
    await flush()
    const m = b.state.media as LocalMedia
    expect(b.getSnapshot().source).toEqual({ state: 'ready' })
    expect(new Uint8Array(await b.files.read(m, 7 * PIECE, 8 * PIECE))[5]).toBe(7)
    extra[0].leave()
    await flush()
    expect(b.getSnapshot().source).toEqual({ state: 'ready' })
    a.leave()
    await flush()
    expect(b.getSnapshot().source).toEqual({ state: 'away' })
  })

  it('knows whether anything of the film got here', async () => {
    const { a, b } = await watching()
    a.shareFile(film())
    await flush()
    const m = b.state.media as LocalMedia
    expect(b.files.arrived(m.id)).toBe(false)
    await b.files.read(m, 0, 10)
    expect(b.files.arrived(m.id)).toBe(true)
  })
})
