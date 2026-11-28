import { afterEach, describe, expect, it } from 'vitest'
import { sanitizeMedia, type LocalMedia } from '../src/lib/media'
import { PIECE, WHOLE_MAX } from '../src/sync/files'
import { Party } from '../src/sync/party'
import { Listeners, type Transport } from '../src/sync/transport'

// In-memory network with byte requests, like the real P2P link.
class Hub {
  peers = new Map<string, { ev: Listeners; serve?: (req: unknown, from: string) => Promise<ArrayBuffer> }>()
  requests = 0
  connect(id: string): Transport {
    const me: { ev: Listeners; serve?: (req: unknown, from: string) => Promise<ArrayBuffer> } = { ev: new Listeners() }
    const others = [...this.peers.keys()]
    this.peers.set(id, me)
    queueMicrotask(() => {
      for (const o of others) {
        this.peers.get(o)?.ev.emit('join', id)
        me.ev.emit('join', o)
      }
    })
    return {
      selfId: id,
      send: (data, to) => {
        const copy = JSON.parse(JSON.stringify(data))
        const targets = [...this.peers].filter(([pid]) => pid !== id && (!to || to === pid))
        queueMicrotask(() => {
          for (const [, p] of targets) p.ev.emit('message', copy, id)
        })
      },
      on: (e, cb) => me.ev.on(e, cb),
      ping: async () => 0,
      fetchBytes: async (peer, req) => {
        this.requests++
        const p = this.peers.get(peer)
        if (!p?.serve) throw new Error('no peer')
        return p.serve(JSON.parse(JSON.stringify(req)), id)
      },
      serveBytes: (h) => {
        me.serve = h
      },
      leave: () => {
        this.peers.delete(id)
        for (const p of this.peers.values()) p.ev.emit('leave', id)
      },
    }
  }
}

const flush = () => new Promise((r) => setTimeout(r, 5))
const parties: Party[] = []
function make(hub: Hub, id: string, name: string, device: string) {
  const p = new Party(hub.connect(id), { name, color: '#F2A93B', device, room: 'TESTER' })
  parties.push(p)
  return p
}

function bytes(n: number) {
  const b = new Uint8Array(n)
  for (let i = 0; i < n; i++) b[i] = (i * 7 + (i >> 9)) & 255
  return b
}

afterEach(() => {
  for (const p of parties.splice(0)) p.leave()
})

describe('files from a computer', () => {
  it('streams the exact original bytes, piece by piece', async () => {
    const hub = new Hub()
    const owner = make(hub, 'a', 'Lena', 'DEVLENA1')
    const guest = make(hub, 'b', 'Tom', 'DEVTOM22')
    await flush()
    const data = bytes(PIECE * 2 + 1234)
    expect(owner.shareFile(new File([data], 'Film.mkv', { type: '' }))).toBe(true)
    await flush()

    const m = guest.state.media as LocalMedia
    expect(m.kind).toBe('local')
    expect(m.name).toBe('Film.mkv')
    expect(m.size).toBe(data.length)
    expect(m.mime).toBe('video/x-matroska')
    expect(guest.getSnapshot().source).toEqual({ state: 'ready' })
    expect(owner.getSnapshot().source).toEqual({ state: 'mine' })

    // Ranges inside one piece, across a piece edge, and the very end.
    for (const [s, e] of [
      [0, 100],
      [PIECE - 10, PIECE + 10],
      [data.length - 50, data.length],
      [0, data.length],
    ]) {
      const got = new Uint8Array(await guest.files.read(m, s, e))
      expect(got).toEqual(data.slice(s, e))
    }
    // Everything after the first read came from the cache or read-ahead: 3 pieces, each fetched once.
    expect(hub.requests).toBe(3)
  })

  it('knows when the owner is gone, and carries on after they pick the file again', async () => {
    const hub = new Hub()
    const owner = make(hub, 'a', 'Lena', 'DEVLENA1')
    const guest = make(hub, 'b', 'Tom', 'DEVTOM22')
    await flush()
    const file = new File([bytes(1000)], 'clip.mp4', { type: 'video/mp4' })
    owner.shareFile(file)
    await flush()
    const id = (guest.state.media as LocalMedia).id
    owner.leave()
    await flush()
    expect(guest.getSnapshot().source).toEqual({ state: 'away' })

    // Lena reloads: same device, new connection. She is told to pick the file again.
    const back = make(hub, 'c', 'Lena', 'DEVLENA1')
    await flush()
    expect(back.getSnapshot().source).toEqual({ state: 'pick' })
    expect(guest.getSnapshot().source).toEqual({ state: 'waiting' })
    expect(back.shareFile(file)).toBe(true)
    await flush()
    expect((back.state.media as LocalMedia).id).toBe(id)
    expect(guest.getSnapshot().source).toEqual({ state: 'ready' })
    expect(new Uint8Array(await guest.files.read(guest.state.media as LocalMedia, 0, 10))).toEqual(bytes(10))
  })

  it('stops sharing when the video changes, and only shares with people in the party', async () => {
    const hub = new Hub()
    const owner = make(hub, 'a', 'Lena', 'DEVLENA1')
    await flush()
    owner.shareFile(new File([bytes(100)], 'a.mp4'))
    const id = (owner.state.media as LocalMedia).id
    const outsider = hub.connect('x')
    await expect(outsider.fetchBytes!('a', { id, b: 0 })).rejects.toThrow('not allowed')

    const guest = make(hub, 'b', 'Tom', 'DEVTOM22')
    await flush()
    const t = hub.connect('y')
    // Even a member can't get a file that isn't playing any more.
    owner.setMedia({ kind: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
    await flush()
    expect(owner.files.blob(id)).toBeNull()
    await expect(hub.peers.get('a')!.serve!({ id, b: 0 }, 'b')).rejects.toThrow('gone')
    expect(guest.getSnapshot().source).toBeNull()
    t.leave()
  })

  it('handles files far over 15 GB without ever reading them whole', async () => {
    const hub = new Hub()
    const owner = make(hub, 'a', 'Lena', 'DEVLENA1')
    const guest = make(hub, 'b', 'Tom', 'DEVTOM22')
    await flush()
    // A 20 GB "file" that makes its bytes up on the spot: byte i is (i * 31 + floor(i / 2^32)) mod 256.
    const SIZE = 20 * 1024 ** 3 + 777
    const byte = (i: number) => (((i % 256) * 31 + Math.floor(i / 2 ** 32)) & 255)
    let biggestRead = 0
    const fake = {
      name: 'Film 4K Remux.mkv',
      size: SIZE,
      type: '',
      slice(start: number, end: number) {
        end = Math.min(end, SIZE)
        biggestRead = Math.max(biggestRead, end - start)
        return {
          size: end - start,
          arrayBuffer: async () => {
            const out = new Uint8Array(end - start)
            for (let i = 0; i < out.length; i++) out[i] = byte(start + i)
            return out.buffer
          },
        }
      },
    } as unknown as File
    expect(owner.shareFile(fake)).toBe(true)
    await flush()
    const m = guest.state.media as LocalMedia
    expect(m.size).toBe(SIZE)

    // Past 4 GB, past 15 GB, across a piece edge, and the last bytes.
    for (const at of [2 ** 32 - 5, 15.5 * 1024 ** 3, 19 * 1024 ** 3 + PIECE - 3, SIZE - 100]) {
      const got = new Uint8Array(await guest.files.read(m, at, Math.min(at + 200, SIZE)))
      expect(got.length).toBe(Math.min(200, SIZE - at))
      expect([...got]).toEqual(Array.from(got, (_, i) => byte(at + i)))
    }
    // The owner only ever read one piece at a time.
    expect(biggestRead).toBe(PIECE)
    // Browsers without streaming would need it all in memory: refused.
    expect(SIZE).toBeGreaterThan(WHOLE_MAX)
    await expect(guest.files.readAll(m, () => {})).rejects.toThrow('too big')
  })

  it('checks files that come from others', () => {
    const ok = { kind: 'local', id: 'abcDEF123456', name: 'C:\\Filme\\Urlaub.mov', size: 42, mime: 'video/quicktime', dev: 'DEVLENA1' }
    expect(sanitizeMedia(ok)).toEqual({ ...ok, name: 'Urlaub.mov' })
    expect(sanitizeMedia({ ...ok, id: '../x' })).toBeNull()
    expect(sanitizeMedia({ ...ok, size: -1 })).toBeNull()
    expect(sanitizeMedia({ ...ok, size: 1.5 })).toBeNull()
    expect(sanitizeMedia({ ...ok, name: '' })).toBeNull()
    expect(sanitizeMedia({ ...ok, mime: 'text/html<script>' })).toEqual({ ...ok, name: 'Urlaub.mov', mime: 'video/quicktime' })
  })
})
