// The YouTube player and its ads. The double behaves like the real one: during an ad it says
// "playing", but the clock of the video stands still.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SyncController } from '../src/player/controller'
import type { PlayerEvent } from '../src/player/types'
import { YouTubeAdapter } from '../src/player/youtube'
import type { Party } from '../src/sync/party'
import { Stage, events, yt } from './net'

const PLAYING = 1
const PAUSED = 2

class FakeYouTube {
  static all: FakeYouTube[] = []
  state = -1
  ad = 0
  seeks: number[] = []
  private at = 0
  private since = 0
  private tell: (e: { data: number }) => void

  constructor(_el: unknown, o: { events: { onReady(): void; onStateChange(e: { data: number }): void } }) {
    FakeYouTube.all.push(this)
    this.tell = o.events.onStateChange
    setTimeout(() => o.events.onReady(), 50)
  }
  private set(state: number) {
    this.pin()
    if (state === this.state) return
    this.state = state
    setTimeout(() => this.tell({ data: state }), 10)
  }
  private pin() {
    this.at = this.getCurrentTime()
    this.since = performance.now()
  }
  getCurrentTime = () => (this.state === PLAYING && !this.ad ? this.at + (performance.now() - this.since) / 1000 : this.at)
  /** Something live gets longer all the time, whatever the player does. */
  static live = false
  getDuration = () => this.ad || (FakeYouTube.live ? 3600 + performance.now() / 1000 : 212)
  getPlaybackRate = () => 1
  setPlaybackRate() {}
  playVideo = () => this.set(PLAYING)
  pauseVideo = () => this.set(PAUSED)
  /** An ad doesn't care. */
  seekTo(t: number) {
    this.seeks.push(t)
    if (this.ad) return
    this.at = t
    this.since = performance.now()
  }
  destroy() {}
  startAd(length: number) {
    this.pin()
    this.ad = length
  }
  endAd() {
    this.ad = 0
    this.since = performance.now()
  }
}

let s: Stage
const ctls: SyncController[] = []
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] })
  FakeYouTube.all = []
  FakeYouTube.live = false
  vi.stubGlobal('window', { YT: { Player: FakeYouTube } })
  vi.stubGlobal('document', { createElement: () => ({}) })
  s = new Stage()
})
afterEach(() => {
  for (const c of ctls.splice(0)) c.destroy()
  s.end()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const watch = async (party: Party) => {
  const adapter = new YouTubeAdapter({ appendChild() {} } as never, yt.id)
  const heard: PlayerEvent[] = []
  adapter.on((e) => heard.push(e))
  ctls.push(new SyncController(party, adapter, { tolerance: 1 }))
  await wait(100)
  return { adapter, heard, player: FakeYouTube.all.at(-1)! }
}
const two = async () => {
  const now = () => performance.now()
  const a = s.add('a', { media: yt, started: true, now })
  const b = s.add('b', { now })
  await wait(5)
  return { a, b, A: await watch(a), B: await watch(b) }
}

describe('Jumps', () => {
  it('by the viewer count, our own do not', async () => {
    const { a, b, A, B } = await two()
    a.play(30)
    await wait(3000)
    expect(B.player.getCurrentTime()).toBeCloseTo(33, 0)
    expect(B.heard.filter((e) => e.type === 'seek')).toEqual([])
    B.player.seekTo(120)
    await wait(1500)
    expect(b.state.by).toBe('b')
    expect(A.player.getCurrentTime()).toBeCloseTo(121.5, 0)
    expect(A.heard.filter((e) => e.type === 'seek')).toEqual([])
    expect(events(a)).toEqual(['play', 'seek'])
  })
})

it('A live stream is not over after a pause', async () => {
  FakeYouTube.live = true
  const { a, b, A, B } = await two()
  a.play(3590)
  await wait(8000)
  A.player.pauseVideo()
  await wait(60_000)
  expect([a.state.playing, b.state.playing]).toEqual([false, false])
  // Back to live.
  A.player.seekTo(3650)
  A.player.playVideo()
  await wait(8000)
  expect([a.state.playing, b.state.playing]).toEqual([true, true])
  expect([A.player.state, B.player.state]).toEqual([PLAYING, PLAYING])
  expect(B.player.getCurrentTime()).toBeGreaterThan(3655)
})

describe('An ad on YouTube', () => {
  it('stops everyone, and is never taken for a jump', async () => {
    const { a, b, A, B } = await two()
    a.play(0)
    await wait(6000)
    B.player.startAd(100)
    await wait(8000)
    expect([a.held, b.held]).toEqual([true, true])
    expect(A.player.state).toBe(PAUSED)
    expect(A.player.getCurrentTime()).toBeCloseTo(B.player.getCurrentTime(), 0)
    B.player.endAd()
    await wait(3000)
    expect([a.held, b.held]).toEqual([false, false])
    expect(A.player.state).toBe(PLAYING)
    expect(Math.abs(A.player.getCurrentTime() - B.player.getCurrentTime())).toBeLessThan(1)
    expect(events(a)).not.toContain('seek')
    expect(B.heard.filter((e) => e.type === 'seek')).toEqual([])
  })

  it('can be paused: a break for everyone, and the others never start in between', async () => {
    const { a, b, A, B } = await two()
    a.play(0)
    await wait(6000)
    B.player.startAd(15)
    await wait(5000)
    expect(a.held).toBe(true)
    let started = false
    A.adapter.on((e) => (started ||= e.type === 'play'))
    B.player.pauseVideo()
    await wait(3000)
    expect(started).toBe(false)
    expect([a.state.playing, b.state.playing]).toEqual([false, false])
    expect([a.held, b.held]).toEqual([false, false])
  })

  it('before the video starts, longer than the video itself, does not end the video early', async () => {
    const { a, b, A, B } = await two()
    B.player.startAd(420)
    a.play(0)
    await wait(6000)
    expect([a.held, b.held]).toEqual([true, true])
    B.player.endAd()
    await wait(4000)
    expect(B.adapter.getDuration()).toBe(212)
    expect([a.duration, b.duration]).toEqual([212, 212])
    expect([a.held, b.held]).toEqual([false, false])
    expect([A.player.state, B.player.state]).toEqual([PLAYING, PLAYING])
  })

  it('before the video starts, very short, does not end the video either', async () => {
    const { a, b, B } = await two()
    B.player.startAd(6)
    a.play(100)
    await wait(12_000)
    // Whoever is in the ad doesn't pull the others to the start.
    expect([a.held, b.held]).toEqual([true, true])
    expect(a.expected()).toBeGreaterThan(100)
    B.player.endAd()
    await wait(3000)
    expect(B.player.getCurrentTime()).toBeGreaterThan(100)
    expect(events(a)).not.toContain('seek')
    expect([a.state.playing, b.state.playing]).toEqual([true, true])
    expect(events(a)).not.toContain('ended')
    expect(a.expected()).toBeGreaterThan(100)
  })
})
