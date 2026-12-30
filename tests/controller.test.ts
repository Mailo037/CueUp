// What the player does at the end of a video, in the background, and after it is gone.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SyncController, type ControllerOptions } from '../src/player/controller'
import type { Party } from '../src/sync/party'
import { newKeyPair } from '../src/sync/sign'
import { FakePlayer, Stage, flush, settle, yt, yt2 } from './net'

let s: Stage
const ctls: SyncController[] = []
beforeEach(() => {
  s = new Stage()
})
afterEach(() => {
  for (const c of ctls.splice(0)) c.destroy()
  s.end()
})
const control = (party: Party, player: FakePlayer, opts: ControllerOptions = {}) => {
  const c = new SyncController(party, player, { now: () => s.clock, ...opts })
  ctls.push(c)
  return c
}

describe('The end of a video', () => {
  it('lets the player finish instead of jumping back', async () => {
    const a = s.add('a', { media: yt, started: true })
    const p = new FakePlayer(() => s.clock, 60)
    const c = control(a, p)
    p.userPlay()
    s.clock += 30_000
    p.seek(50)
    await flush()
    p.calls = []
    // Look at every moment of the last second.
    for (let i = 0; i < 20; i++) {
      s.clock += 490
      c.reconcile()
      await flush(0)
      expect(p.calls).toEqual([])
      expect(p.paused).toBe(false)
    }
    s.clock += 300
    p.finish()
    expect(a.state.playing).toBe(false)
    expect(p.getTime()).toBe(60)
    c.reconcile()
    expect(p.getTime()).toBe(60)
  })

  it('starts the next entry even if the own player is stuck', async () => {
    const a = s.add('a', { media: yt, started: true })
    const p = new FakePlayer(() => s.clock, 60)
    p.allowed = false
    const blocked: boolean[] = []
    const c = control(a, p, { onBlocked: (b) => blocked.push(b) })
    a.addToPlaylist(yt2)
    a.play(0)
    await flush()
    expect(blocked).toEqual([true])
    s.clock += 59_900
    c.reconcile()
    expect(a.state.media).toEqual(yt)
    s.clock += 3000
    c.reconcile()
    expect(a.state.media).toEqual(yt2)
    expect(a.state.playing).toBe(true)
  })

  it('can play again after the end', async () => {
    const a = s.add('a', { media: yt, started: true })
    const p = new FakePlayer(() => s.clock, 60)
    control(a, p)
    p.userPlay()
    s.clock += 60_000
    p.finish()
    s.clock += 2000
    p.seek(0)
    p.userPlay()
    await flush()
    s.clock += 1000
    expect(a.state.playing).toBe(true)
    expect(a.expected()).toBeCloseTo(1, 0)
    expect(p.paused).toBe(false)
  })
})

describe('Only the host may change the video, and it does not run there', () => {
  it.each(['host', 'aaa'])('the playlist goes on anyway (%s)', async (id) => {
    const k = await newKeyPair()
    const host = s.add(id, { media: yt, started: true, host: { pub: k.pub, priv: k.priv } })
    await settle()
    const guest = s.add('guest')
    await settle()
    host.addToPlaylist(yt2)
    host.setAllow('media', false)
    host.play(0)
    await settle()
    const [hp, gp] = [new FakePlayer(() => s.clock, 0), new FakePlayer(() => s.clock, 60)]
    hp.ready = false
    const [c, d] = [control(host, hp), control(guest, gp)]
    const run = async (seconds: number) => {
      for (let i = 0; i < seconds; i++) {
        s.clock += 1000
        if (i % 4 === 0) s.tick()
        c.reconcile()
        d.reconcile()
        await flush(0)
      }
    }
    await run(60)
    if (!gp.paused) gp.finish()
    await flush()
    await run(12)
    expect(guest.state.media).toEqual(yt2)
    expect(host.state.media).toEqual(yt2)
    expect(host.state.playing).toBe(true)
  })

  it('but a live stream is never over', async () => {
    const a = s.add('a', { media: yt, started: true })
    a.addToPlaylist(yt2)
    a.play(3600)
    for (let i = 0; i < 10; i++) {
      s.clock += 1000
      a.noteDuration(3600 + i)
    }
    // The phone goes to sleep: nobody tells how long it is by now.
    for (let i = 0; i < 20; i++) {
      s.clock += 4000
      s.tick()
    }
    expect(a.state.media).toEqual(yt)
    expect(a.state.playing).toBe(true)
  })
})

describe('A phone that puts the page to sleep', () => {
  it('during an ad stops the ad, and not the others', async () => {
    const [a, b] = [s.add('a', { media: yt, started: true }), s.add('b')]
    const [pa, pb] = [new FakePlayer(() => s.clock), new FakePlayer(() => s.clock)]
    let away = false
    control(a, pa)
    const phone = control(b, pb, { background: () => away })
    await flush()
    pa.userPlay()
    await flush()
    s.clock += 60_000
    pb.ev.emit({ type: 'ad', on: true, time: 60 })
    await flush()
    expect(pa.paused).toBe(true)
    away = true
    pb.paused = true
    pb.calls = []
    pb.ev.emit({ type: 'ad', on: false, paused: true })
    await flush()
    expect(pa.paused).toBe(false)
    expect(a.state.playing).toBe(true)
    expect(pb.calls).toEqual([])
    s.clock += 30_000
    away = false
    phone.wake()
    await flush()
    expect(pb.paused).toBe(false)
    expect(pb.getTime()).toBeCloseTo(90, 0)
  })

  it('does not pause the others, and catches up later', async () => {
    const a = s.add('a', { media: yt, started: true })
    const b = s.add('b')
    const p = new FakePlayer(() => s.clock)
    let hidden = false
    const c = control(b, p, { background: () => hidden })
    await flush()
    a.play(0)
    await flush()
    expect(p.paused).toBe(false)
    s.clock += 10_000
    hidden = true
    p.userPause()
    await flush()
    s.clock += 30_000
    c.reconcile()
    expect(a.state.playing).toBe(true)
    expect(p.paused).toBe(true)
    hidden = false
    c.wake()
    await flush()
    expect(p.paused).toBe(false)
    expect(p.getTime()).toBeCloseTo(40, 0)
    // In sight, a pause is a pause.
    s.clock += 5000
    p.userPause()
    await flush()
    expect(a.state.playing).toBe(false)
  })
})

describe('A player that is gone', () => {
  it('leaves the next video alone while it is being replaced', async () => {
    const a = s.add('a', { media: yt, started: true })
    const p = new FakePlayer(() => s.clock, 60)
    let old = false
    const c = control(a, p, { stale: () => old })
    p.userPlay()
    s.clock += 30_000
    p.calls = []
    old = true
    a.setMedia(yt2, 500, true)
    s.clock += 5000
    c.reconcile()
    await flush()
    expect(p.calls).toEqual([])
    expect(a.state.media).toEqual(yt2)
    expect(a.expected()).toBeCloseTo(505, 0)
  })

  it('stays silent, even when its answer comes late', async () => {
    const a = s.add('a', { media: yt, started: true })
    const p = new FakePlayer(() => s.clock)
    let answer: (ok: boolean) => void = () => {}
    p.play = () => new Promise((r) => (answer = r))
    const blocked: boolean[] = []
    const c = control(a, p, { onBlocked: (b) => blocked.push(b) })
    a.play(0)
    c.destroy()
    answer(false)
    p.ev.emit({ type: 'pause' })
    await flush()
    expect(blocked).toEqual([])
    expect(a.state.playing).toBe(true)
  })
})
