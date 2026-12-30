// When one person sees an ad, everyone waits.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SyncController } from '../src/player/controller'
import { FakePlayer, Stage, clip, events, flush, yt } from './net'

let s: Stage
const ctls: SyncController[] = []
beforeEach(() => {
  s = new Stage()
})
afterEach(() => {
  for (const c of ctls.splice(0)) c.destroy()
  s.end()
})

const page = { kind: 'page' as const, url: 'https://sender.example/film', host: 'sender.example' }

describe('Ads', () => {
  it('stops everyone and goes on at the same place', async () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => s.add(id, id === 'a' ? { media: page, started: true } : {}))
    await flush()
    a.play(0)
    await flush()
    s.clock += 60_000
    b.setAd(true)
    await flush()
    for (const p of [a, b, c]) {
      expect(p.held).toBe(true)
      expect(p.getSnapshot().ads.map((x) => x.name)).toEqual(['B'])
      expect(p.getSnapshot().ads[0].self).toBe(p === b)
    }
    expect(events(a)).toContain('ad')
    for (let i = 0; i < 8; i++) {
      s.clock += 4000
      s.tick()
      await flush()
    }
    for (const p of [a, b, c]) expect(p.expected()).toBeCloseTo(60, 0)
    b.setAd(false)
    await flush()
    s.clock += 5000
    for (const p of [a, b, c]) {
      expect(p.held).toBe(false)
      expect(p.expected()).toBeCloseTo(65, 0)
      expect(p.state.playing).toBe(true)
    }
  })

  it('waits for the last ad when several people see one', async () => {
    const a = s.add('a', { media: page, started: true })
    const b = s.add('b')
    await flush()
    a.setAd(true)
    b.setAd(true)
    a.play(0)
    await flush()
    // Pressing play with ads already running doesn't start without them.
    expect([a.held, b.held]).toEqual([true, true])
    s.clock += 10_000
    a.setAd(false)
    await flush()
    expect([a.held, b.held]).toEqual([true, true])
    s.clock += 10_000
    b.setAd(false)
    await flush()
    expect([a.held, b.held]).toEqual([false, false])
    expect(a.expected()).toBeCloseTo(0, 0)
  })

  it('tells people who join in the middle of it', async () => {
    const a = s.add('a', { media: page, started: true })
    a.play(0)
    s.clock += 30_000
    a.setAd(true)
    const b = s.add('b')
    await flush()
    s.clock += 5000
    expect(b.held).toBe(true)
    expect(b.expected()).toBeCloseTo(30, 0)
  })

  it('goes on when someone presses play, and leaves the one with the ad alone for a while', async () => {
    const a = s.add('a', { media: page, started: true })
    const b = s.add('b')
    await flush()
    a.play(0)
    await flush()
    b.setAd(true)
    await flush()
    expect(a.dontWait()).toBe(true)
    await flush()
    s.clock += 10_000
    s.tick()
    await flush()
    expect([a.held, b.held]).toEqual([false, false])
    expect(b.expected()).toBeCloseTo(10, 0)
    b.setAd(false)
    b.setAd(true)
    await flush()
    expect(a.held).toBe(false)
    b.setAd(false)
    await flush()
    s.clock += 61_000
    b.setAd(true)
    await flush()
    expect(a.held).toBe(true)
  })

  it('goes on when the person leaves, falls silent, or the video changes', async () => {
    const a = s.add('a', { media: page, started: true })
    const b = s.add('b')
    const c = s.add('c')
    await flush()
    a.play(0)
    await flush()
    b.setAd(true)
    await flush()
    b.leave()
    await flush()
    expect(a.held).toBe(false)
    c.setAd(true)
    await flush()
    s.clock += 16_000
    s.tick(a)
    expect(a.held).toBe(false)
    c.setAd(true)
    s.tick(c)
    await flush()
    a.setMedia(clip)
    a.play(0)
    await flush()
    expect(a.held).toBe(false)
  })

  it('never believes its own ad detection for longer than any ad break', async () => {
    const a = s.add('a', { media: page, started: true })
    const b = s.add('b')
    await flush()
    a.play(0)
    a.setAd(true)
    await flush()
    s.clock += 11 * 60_000
    a.setAd(true)
    await flush()
    expect([a.held, b.held]).toEqual([false, false])
  })

  it('pauses the other players, and keeps its hands off the one with the ad', async () => {
    const a = s.add('a', { media: page, started: true })
    const b = s.add('b')
    const pa = new FakePlayer(() => s.clock, 5400)
    const pb = new FakePlayer(() => s.clock, 5400)
    const ca = new SyncController(a, pa, { now: () => s.clock })
    const cb = new SyncController(b, pb, { now: () => s.clock })
    ctls.push(ca, cb)
    await flush()
    pa.userPlay()
    await flush()
    s.clock += 100_000
    expect(pb.paused).toBe(false)

    // The site puts a 20 second ad into b's player.
    pb.ev.emit({ type: 'ad', on: true })
    pb.duration = 20
    pb.calls = []
    await flush()
    expect(pa.paused).toBe(true)
    pb.userPause()
    pb.userPlay()
    pb.ev.emit({ type: 'seek', time: 0 })
    pb.ev.emit({ type: 'ended' })
    s.clock += 20_000
    ca.reconcile()
    cb.reconcile()
    await flush()
    expect(pb.calls).toEqual([])
    expect(a.expected()).toBeCloseTo(100, 0)

    pb.duration = 5400
    pb.ev.emit({ type: 'ad', on: false })
    await flush()
    expect(pa.paused).toBe(false)
    expect(pb.paused).toBe(false)
    expect(pb.getTime()).toBeCloseTo(100, 0)
    expect(pa.getTime()).toBeCloseTo(100, 0)
    expect(b.state.rev).toBe(a.state.rev)
  })

  it('stops at the place where the ad cut in, even if it took a moment to notice', async () => {
    const a = s.add('a', { media: yt, started: true })
    const b = s.add('b')
    await flush()
    a.play(0)
    await flush()
    s.clock += 62_500
    b.setAd(true, 60)
    await flush()
    expect([a.expected(), b.expected()]).toEqual([60, 60])
    // Nonsense doesn't move anyone.
    b.setAd(false)
    await flush()
    s.clock += 70_000
    b.setAd(true, 3)
    await flush()
    expect(a.expected()).toBeCloseTo(130, 0)
  })

  it('brings CueUp 1.4 back to the right place, which knows nothing about ads', async () => {
    const a = s.add('a', { media: yt, started: true })
    const old = s.net.connect('old')
    const got: Record<string, unknown>[] = []
    old.on('message', (m) => got.push(m as Record<string, unknown>))
    await flush()
    old.send({ t: 'hi', name: 'Olli', color: '#3E9BF0', dev: 'OLLIOLLI' })
    await flush()
    a.play(10)
    a.setAd(true)
    s.clock += 30_000
    a.setAd(false)
    await flush()
    const last = got.filter((m) => m.t === 'st').pop()!
    expect(last).toMatchObject({ act: 'play', playing: true, position: 10 })
  })
})
