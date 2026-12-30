// Whose state counts when people meet, come back, or were alone for a while.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Stage, chats, clip, flush, yt, yt2 } from './net'

let s: Stage
beforeEach(() => {
  s = new Stage()
})
afterEach(() => s.end())

describe('Meeting', () => {
  it('gives the first video to people who join with only the code, start time included', async () => {
    const host = s.add('m', { media: yt, start: 90, started: true })
    await flush()
    // Lower and higher ids: the winner must not depend on luck.
    const a = s.add('a')
    const z = s.add('z')
    await flush()
    for (const guest of [a, z]) {
      expect(guest.state.media).toEqual(yt)
      expect(guest.expected()).toBe(90)
      expect(guest.state.playing).toBe(false)
    }
    expect(host.state.rev).toBe(1)
  })

  it('shares a video that only came with the link', async () => {
    s.add('m', { media: yt })
    await flush()
    const a = s.add('a')
    await flush()
    expect(a.state.media).toEqual(yt)
  })

  it("does not let a guest's early clicks pull the room to them", async () => {
    s.net.cut('host', 'zoe')
    const host = s.add('host', { media: yt, started: true })
    host.play(0)
    s.clock += 300_000
    const zoe = s.add('zoe', { media: yt })
    await flush()
    zoe.play(0)
    s.clock += 2000
    zoe.pause(2)
    zoe.play(3)
    expect(zoe.state.rev).toBeGreaterThan(host.state.rev)
    s.net.join('host', 'zoe')
    await flush()
    expect(host.expected()).toBeCloseTo(302, 0)
    expect(zoe.expected()).toBeCloseTo(302, 0)
    // From here on they are one party.
    zoe.pause(302)
    await flush()
    expect(host.state.playing).toBe(false)
    host.play(302)
    await flush()
    expect(zoe.state.playing).toBe(true)
  })

  it('ignores what someone clicked while their connection was gone', async () => {
    const a = s.add('a', { media: yt, started: true })
    const b = s.add('b')
    const z = s.add('z')
    await flush()
    a.play(10)
    await flush()
    s.net.cut('a', 'z')
    s.net.cut('b', 'z')
    for (let i = 0; i < 5; i++) (i % 2 ? z.play(20) : z.pause(20))
    s.clock += 60_000
    s.net.join('b', 'z')
    s.net.join('a', 'z')
    await flush()
    for (const p of [a, b, z]) {
      expect(p.state.playing).toBe(true)
      expect(p.expected()).toBeCloseTo(70, 0)
    }
    expect(new Set([a, b, z].map((p) => p.state.rev)).size).toBe(1)
  })

  it('takes a host who reloads back to where the party is', async () => {
    const host = s.add('host', { media: yt, started: true })
    const g = s.add('g')
    await flush()
    host.play(0)
    await flush()
    s.clock += 100_000
    host.leave()
    await flush()
    const back = s.add('zhost', { media: yt, started: true })
    await flush()
    expect(back.expected()).toBeCloseTo(100, 0)
    expect(g.expected()).toBeCloseTo(100, 0)
    expect(back.state.playing).toBe(true)
  })

  it('brings a third person along when two histories meet through one of them', async () => {
    s.net.cut('old', 'c')
    s.net.cut('old', 'b')
    const old = s.add('old', { media: yt, started: true })
    old.play(0)
    s.clock += 50_000
    const b = s.add('b')
    const c = s.add('c')
    await flush()
    b.setMedia(clip)
    await flush()
    expect(c.state.media).toEqual(clip)
    s.net.join('old', 'b')
    await flush()
    expect(b.state.media).toEqual(yt)
    expect(c.state.media).toEqual(yt)
    expect(c.expected()).toBeCloseTo(50, 0)
  })

  it('notices a lost message with the next tick', async () => {
    const a = s.add('a', { media: yt, started: true })
    const b = s.add('b')
    await flush()
    a.play(0)
    await flush()
    // b acts, but a never hears it.
    const send = s.net.peers.get('a')!.ev.emit
    s.net.peers.get('a')!.ev.emit = () => {}
    b.pause(5)
    await flush()
    s.net.peers.get('a')!.ev.emit = send
    expect(a.state.playing).toBe(true)
    s.tick(a)
    await flush()
    expect(a.state.playing).toBe(false)
  })

  it('does not throw everyone back after a laptop slept', async () => {
    // a has the lowest id, so it gives the time.
    let asleep = 0
    const wall = () => s.clock
    const a = s.add('a', { media: yt, started: true, now: () => s.clock - asleep, wall })
    const b = s.add('b', { wall })
    await flush()
    a.play(0)
    await flush()
    s.clock += 600_000
    s.tick(b)
    s.net.cut('a', 'b')
    s.clock += 900_000
    asleep = 900_000
    s.net.join('a', 'b')
    await flush()
    s.tick(a)
    await flush()
    expect(b.expected()).toBeCloseTo(1500, 0)
    expect(a.expected()).toBeCloseTo(1500, 0)
    s.clock += 4000
    s.tick(a)
    await flush()
    expect(b.expected()).toBeCloseTo(1504, 0)
  })

  it('keeps both entries when two people add to the playlist at the same moment', async () => {
    const a = s.add('a', { media: yt, started: true })
    const b = s.add('b')
    const c = s.add('c')
    await flush()
    const one = a.addToPlaylist(yt2)!
    const two = b.addToPlaylist(clip)!
    const three = c.addToPlaylist(yt)!
    a.removeFromPlaylist(one.id)
    await flush()
    const lists = [a, b, c].map((p) => p.getSnapshot().playlist.map((x) => x.id))
    expect(new Set(lists[0])).toEqual(new Set([two.id, three.id]))
    expect(lists[1]).toEqual(lists[0])
    expect(lists[2]).toEqual(lists[0])
  })

  it('keeps an entry someone added before the connection was up', async () => {
    s.net.cut('a', 'b')
    const a = s.add('a', { media: yt, started: true })
    a.addToPlaylist(clip)
    s.clock += 10_000
    const b = s.add('b')
    b.addToPlaylist(yt2)
    s.net.join('a', 'b')
    await flush()
    expect(a.getSnapshot().playlist).toHaveLength(2)
    expect(b.getSnapshot().playlist.map((x) => x.id)).toEqual(a.getSnapshot().playlist.map((x) => x.id))
    expect(b.state.media).toEqual(yt)
  })

  it('still understands CueUp 1.4', async () => {
    const a = s.add('a', { media: yt, started: true })
    a.play(5)
    const old = s.net.connect('old')
    const got: Record<string, unknown>[] = []
    old.on('message', (m) => got.push(m as Record<string, unknown>))
    await flush()
    old.send({ t: 'hi', name: 'Olli', color: '#3E9BF0', dev: 'OLLIOLLI' })
    await flush()
    const st = got.find((m) => m.t === 'st')!
    expect(st).toMatchObject({ media: yt, playing: true, rev: 2, by: 'a' })
    old.send({ t: 'st', act: 'pause', media: yt, playing: false, position: 7, rate: 1, rev: 3, by: 'old' })
    await flush()
    expect(a.state).toMatchObject({ playing: false, position: 7 })
    const item = { id: 'old1', media: clip, start: 0, addedBy: 'old', addedName: 'Olli' }
    old.send({ t: 'pl', act: 'pl-add', items: [item], rev: 1, by: 'old' })
    await flush()
    a.addToPlaylist(yt2)
    await flush()
    const mine = got.filter((m) => m.t === 'pl').pop() as { items: { id: string }[]; rev: number }
    expect(mine.rev).toBe(2)
    expect(mine.items).toHaveLength(2)
    old.send({ t: 'pl', act: 'pl-del', items: [mine.items[1]].map(({ id }) => ({ ...item, id })), rev: 3, by: 'old' })
    await flush()
    expect(a.getSnapshot().playlist.map((x) => x.id)).toEqual([mine.items[1].id])
  })
})

describe('Playlist without its first in line', () => {
  it('goes on with the next person when the host has nothing to play', async () => {
    const a = s.add('a', { media: yt, started: true })
    const b = s.add('b')
    await flush()
    const next = a.addToPlaylist(yt2)!
    a.play(0)
    await flush()
    // Only b reaches the end. a's player is stuck.
    b.ended(100)
    await flush(20)
    expect(a.state.media).toEqual(yt)
    await flush(3100)
    expect(a.state.media).toEqual(yt2)
    expect(b.state.queueId).toBe(next.id)
    expect(b.state.playing).toBe(true)
  })
})

describe('Odd input', () => {
  it('survives times and counters that make no sense', async () => {
    const a = s.add('a', { media: yt, started: true })
    const z = s.net.connect('z')
    await flush()
    z.send({ t: 'hi', name: 'Zed', color: '#3E9BF0', dev: 'ZZZZZZZZ' })
    await flush()
    z.send({ t: 'chat', id: 'x1', text: 'hallo', ts: 1e300 })
    z.send({ t: 'hist', items: [{ id: 'x2', from: 'q', name: 'Q', color: '#3E9BF0', text: 'alt', ts: 1e17 }] })
    z.send({ t: 'st', media: yt, playing: true, position: 1, rate: 1, rev: 1.7e308, by: 'z' })
    z.send({ t: 'st', act: 'play', media: yt, playing: true, position: 1, rate: 1, rev: 0.5, by: 'z' })
    z.send({ t: 'pl', items: [], rev: 2 ** 60, by: 'z' })
    await flush()
    expect(chats(a)).toEqual(expect.arrayContaining(['Zed: hallo', 'Q: alt']))
    for (const f of a.getSnapshot().feed) expect(() => new Date(f.ts).toISOString()).not.toThrow()
    expect(a.state.playing).toBe(false)
    expect(a.play(3)).toBe(true)
    expect(Number.isSafeInteger(a.state.rev)).toBe(true)
  })

  it('counts chat messages beyond what the feed keeps', async () => {
    const a = s.add('a')
    const b = s.add('b')
    await flush()
    for (let i = 0; i < 230; i++) b.chat('nr ' + i)
    await flush()
    expect(a.getSnapshot().feed).toHaveLength(200)
    expect(a.getSnapshot().heard).toBe(230)
    expect(b.getSnapshot().heard).toBe(0)
  })
})
