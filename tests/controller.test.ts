// What the player does at the end of a video, in the background, and after it is gone.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SyncController, type ControllerOptions } from '../src/player/controller'
import type { Party } from '../src/sync/party'
import { FakePlayer, Stage, flush, yt, yt2 } from './net'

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

describe('A phone that puts the page to sleep', () => {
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
