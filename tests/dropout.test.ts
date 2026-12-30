// Short dropouts, sleeping phones and people who fall silent. Nobody should pull the others back.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { newKeyPair } from '../src/sync/sign'
import type { Party } from '../src/sync/party'
import { Stage, flush, settle, yt, yt2 } from './net'

let s: Stage
beforeEach(() => {
  s = new Stage()
})
afterEach(() => s.end())

const page = { kind: 'page' as const, url: 'https://sender.example/film', host: 'sender.example' }
const owner = async () => {
  const k = await newKeyPair()
  return { pub: k.pub, priv: k.priv }
}
/** Time passes, with everyone's timers. */
const pass = async (seconds: number, ...only: Party[]) => {
  for (let i = 0; i < seconds; i += 4) {
    s.clock += 4000
    s.tick(...only)
    await flush(0)
  }
}

describe.each([
  ['host', 'tom'],
  ['tom2', 'anna'],
])('Two people, %s and %s, one short dropout', (h, g) => {
  const start = async () => {
    const host = s.add(h, { media: yt, started: true, host: await owner() })
    await settle()
    const guest = s.add(g)
    await settle()
    host.play(0)
    await flush()
    await pass(600)
    s.net.cut(h, g)
    await pass(8)
    return { host, guest }
  }
  const back = async () => {
    await pass(20)
    s.net.join(h, g)
    await settle()
    await pass(16)
  }

  it('keeps the next video that the host started meanwhile', async () => {
    const { host, guest } = await start()
    host.setMedia(yt2, 0, true)
    await back()
    for (const p of [host, guest]) {
      expect(p.state.media).toEqual(yt2)
      expect(p.expected()).toBeCloseTo(36, 0)
    }
  })

  it('keeps the pause of whoever wanted to wait', async () => {
    const { host, guest } = await start()
    host.pause(host.expected())
    await back()
    for (const p of [host, guest]) {
      expect(p.state.playing).toBe(false)
      expect(p.expected()).toBeCloseTo(608, 0)
    }
  })
})

it('a sleeping phone does not drag the host back to where it fell asleep', async () => {
  let asleep = 0
  const wall = () => s.clock
  const host = s.add('host', { media: yt, started: true, host: await owner(), wall })
  await settle()
  // Play before anyone was there.
  host.play(0)
  s.clock += 20_000
  const phone = s.add('anna', { now: () => s.clock - asleep, wall })
  await settle()
  await pass(600)
  s.net.cut('host', 'anna')
  asleep = 600_000
  await pass(600, host)
  s.net.join('host', 'anna')
  await settle()
  await pass(20)
  expect(host.expected()).toBeCloseTo(1240, 0)
  expect(phone.expected()).toBeCloseTo(1240, 0)
})

it('takes the time from the guests after sleep, even if they may not jump', async () => {
  let asleep = 0
  const wall = () => s.clock
  const host = s.add('host', { media: yt, started: true, host: await owner(), now: () => s.clock - asleep, wall })
  await settle()
  const [anna, ben] = [s.add('anna', { wall }), s.add('ben', { wall })]
  await settle()
  host.setAllow('seek', false)
  host.play(0)
  await settle()
  await pass(600)
  for (const id of ['anna', 'ben']) s.net.cut('host', id)
  asleep = 600_000
  await pass(600, anna, ben)
  for (const id of ['anna', 'ben']) s.net.join('host', id)
  await settle()
  await pass(24)
  for (const p of [host, anna, ben]) expect(p.expected()).toBeCloseTo(1224, 0)
})

describe('Falling silent during the own ad', () => {
  it.each(['a', 'z'])('%s comes back to the others, not the other way round', async (id) => {
    const [b, c] = [s.add('b', { media: page, started: true }), s.add('c')]
    const x = s.add(id)
    await flush()
    b.play(0)
    await pass(600)
    x.setAd(true)
    await flush()
    // The phone shows another app. Its page sleeps, its clock does not.
    await pass(180, b, c)
    expect(b.held).toBe(false)
    x.setAd(true)
    s.tick(x)
    await flush()
    x.setAd(false)
    await flush()
    await pass(16)
    for (const p of [b, c, x]) expect(p.expected()).toBeGreaterThan(750)
    expect(Math.abs(x.expected() - b.expected())).toBeLessThan(1)
  })

  it('the same when only the connection was gone', async () => {
    const b = s.add('b', { media: page, started: true })
    const a = s.add('a')
    await flush()
    b.play(0)
    await pass(600)
    a.setAd(true)
    await flush()
    s.net.cut('a', 'b')
    for (let i = 0; i < 15; i++) {
      a.setAd(true)
      await pass(4)
    }
    s.net.join('a', 'b')
    await flush()
    a.setAd(false)
    await flush()
    await pass(16)
    for (const p of [a, b]) expect(p.expected()).toBeGreaterThan(655)
  })
})

it('says hello again to someone who had lost sight of us', async () => {
  const a = s.add('a', { media: yt, started: true })
  const raw = s.net.connect('b')
  const got: Record<string, unknown>[] = []
  raw.on('message', (m) => got.push(m as Record<string, unknown>))
  await flush()
  raw.send({ t: 'hi', name: 'Ben', color: '#3E9BF0', dev: 'BENBENBE', v: 2 })
  await flush()
  got.length = 0
  raw.send({ t: 'hi', name: 'Ben', color: '#3E9BF0', dev: 'BENBENBE', v: 2 })
  await flush()
  expect(got).toContainEqual(expect.objectContaining({ t: 'hi', re: true }))
  // An answer needs no answer, or the two would go on forever.
  got.length = 0
  raw.send({ t: 'hi', name: 'Ben', color: '#3E9BF0', dev: 'BENBENBE', v: 2, re: true })
  await flush()
  expect(got.filter((m) => m.t === 'hi')).toEqual([])
  expect(a.getSnapshot().members).toHaveLength(2)
})

it('pause and play bring no jump along from someone who may not jump', async () => {
  const host = s.add('host', { media: yt, started: true, host: await owner() })
  await settle()
  const tom = s.add('tom')
  await settle()
  host.setAllow('seek', false)
  host.play(0)
  await settle()
  await pass(600)
  // His own player is somewhere else.
  expect(tom.pause(3000)).toBe(true)
  await flush()
  for (const p of [host, tom]) {
    expect(p.state.playing).toBe(false)
    expect(p.expected()).toBeCloseTo(600, 0)
  }
  // And a changed client that just claims so.
  const raw = s.net.connect('max')
  await flush()
  raw.send({ t: 'hi', name: 'Max', color: '#3E9BF0', dev: 'MAXMAXMA', v: 2 })
  await settle()
  raw.send({ t: 'st', act: 'play', media: yt, playing: true, position: 3000, rate: 2, rev: 99, by: 'max' })
  await flush()
  expect(host.state.playing).toBe(true)
  expect(host.state.rate).toBe(1)
  expect(host.expected()).toBeCloseTo(600, 0)
})

describe('With CueUp 1.4', () => {
  const old = async (id: string) => {
    const t = s.net.connect(id)
    const got: Record<string, unknown>[] = []
    t.on('message', (m) => got.push(m as Record<string, unknown>))
    await flush()
    return { t, got, hi: () => t.send({ t: 'hi', name: 'Olli', color: '#3E9BF0', dev: 'OLLIOLLI' }) }
  }

  it('hears about a shared file, although it says so before it says hello', async () => {
    const film = { kind: 'local' as const, id: 'f1f1f1f1', name: 'film.webm', size: 1000, mime: 'video/webm', dev: 'OLLIOLLI' }
    const a = s.add('a', { media: film })
    const o = await old('old')
    o.t.send({ t: 'have', id: film.id })
    o.hi()
    await flush()
    expect(a.files.source(film).state).toBe('ready')
  })

  it('gets no standing clock during an ad, and one of us brings it back after any end', async () => {
    const [a, b] = [s.add('a', { media: page, started: true }), s.add('b')]
    const o = await old('old')
    o.hi()
    await flush()
    a.play(0)
    await pass(100)
    b.setAd(true)
    await flush()
    o.got.length = 0
    await pass(12, a, b)
    expect(o.got.filter((m) => m.t === 'tk')).toEqual([])
    b.leave()
    await flush()
    const back = o.got.filter((m) => m.t === 'st' && m.act === 'play')
    expect(back).toHaveLength(1)
    expect(back[0].position).toBeCloseTo(100, 0)
    expect(a.held).toBe(false)
  })
})
