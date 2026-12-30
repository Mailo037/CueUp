import { afterEach, describe, expect, it } from 'vitest'
import { Party } from '../src/sync/party'
import { Listeners, type Transport } from '../src/sync/transport'
import { SyncController } from '../src/player/controller'
import { Emitter, type PlayerAdapter } from '../src/player/types'

// An in-memory network. Messages arrive on the next microtask, like a real (fast) channel.
class Hub {
  peers = new Map<string, Listeners>()
  connect(id: string): Transport {
    const ev = new Listeners()
    const others = [...this.peers.keys()]
    this.peers.set(id, ev)
    queueMicrotask(() => {
      for (const o of others) {
        this.peers.get(o)?.emit('join', id)
        ev.emit('join', o)
      }
    })
    return {
      selfId: id,
      send: (data, to) => {
        const copy = JSON.parse(JSON.stringify(data))
        const targets = [...this.peers].filter(([pid]) => pid !== id && (!to || to === pid))
        queueMicrotask(() => {
          for (const [, l] of targets) l.emit('message', copy, id)
        })
      },
      on: (e, cb) => ev.on(e, cb),
      ping: async () => 0,
      leave: () => {
        this.peers.delete(id)
        for (const l of this.peers.values()) l.emit('leave', id)
      },
    }
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0))
const yt = { kind: 'youtube' as const, id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }

let clock = 0
const now = () => clock
const parties: Party[] = []
function make(hub: Hub, id: string, name: string, media = yt) {
  const p = new Party(hub.connect(id), { name, color: '#F2A93B', media, now })
  parties.push(p)
  return p
}

afterEach(() => {
  for (const p of parties.splice(0)) p.leave()
  clock = 0
})

describe('Party', () => {
  it('shares play, pause and seek', async () => {
    const hub = new Hub()
    const a = make(hub, 'a', 'Lena')
    const b = make(hub, 'b', 'Tom')
    await flush()
    expect(a.getSnapshot().members.map((m) => m.name)).toEqual(['Lena', 'Tom'])

    a.play(10)
    await flush()
    expect(b.state.playing).toBe(true)
    clock += 5000
    expect(b.expected()).toBeCloseTo(15, 1)

    b.pause(15.2)
    await flush()
    expect(a.state.playing).toBe(false)
    expect(a.expected()).toBeCloseTo(15.2)

    a.seek(100)
    await flush()
    expect(b.expected()).toBe(100)
    const events = b
      .getSnapshot()
      .feed.filter((f) => f.type === 'event')
      .map((f) => (f.type === 'event' ? f.event : ''))
    expect(events).toEqual(['play', 'pause', 'seek'])
  })

  it('brings late joiners up to date, chat included', async () => {
    const hub = new Hub()
    const a = make(hub, 'a', 'Lena')
    await flush()
    a.play(30)
    a.chat('Popcorn ist fertig')
    clock += 2000
    const c = make(hub, 'c', 'Max', null as never)
    await flush()
    await flush()
    expect(c.state.playing).toBe(true)
    expect(c.state.media).toEqual(yt)
    expect(c.expected()).toBeCloseTo(32, 0)
    expect(c.getSnapshot().feed.some((f) => f.type === 'chat' && f.text === 'Popcorn ist fertig')).toBe(true)
  })

  it('agrees on one winner when two people click at once', async () => {
    const hub = new Hub()
    const a = make(hub, 'a', 'Lena')
    const b = make(hub, 'b', 'Tom')
    await flush()
    a.play(5)
    b.pause(7)
    await flush()
    expect(a.state).toEqual(b.state)
    expect(a.state.by).toBe('b')
  })

  it('ignores junk from peers', async () => {
    const hub = new Hub()
    const a = make(hub, 'a', 'Lena')
    await flush()
    const evil = hub.connect('z')
    await flush()
    evil.send({ t: 'st', media: { kind: 'file', url: 'javascript:alert(1)' }, playing: true, position: 1, rate: 1, rev: 99, by: 'z' })
    evil.send({ t: 'hi', name: '<b>' + 'x'.repeat(100), color: 'red' })
    evil.send({
      t: 'pl',
      rev: 50,
      by: 'z',
      items: [
        { id: 'bad', media: { kind: 'file', url: 'javascript:alert(1)' }, start: 0, addedBy: 'z', addedName: 'Evil' },
        { id: 'ok1', media: yt, start: 12, addedBy: 'z', addedName: '<b>Evil' },
      ],
    })
    await flush()
    expect(a.state.rev).toBe(0)
    const z = a.getSnapshot().members.find((m) => m.id === 'z')
    expect(z?.name.length).toBeLessThanOrEqual(24)
    expect(z?.color).toMatch(/^#/)
    expect(a.getSnapshot().playlist).toHaveLength(1)
    expect(a.getSnapshot().playlist[0].id).toBe('ok1')
  })

  it('syncs playlist add, reorder, play and delete across peers', async () => {
    const hub = new Hub()
    const a = make(hub, 'a', 'Lena')
    const b = make(hub, 'b', 'Tom')
    const yt2 = { kind: 'youtube' as const, id: '9bZkp7q19f0', url: 'https://www.youtube.com/watch?v=9bZkp7q19f0' }
    const yt3 = { kind: 'file' as const, url: 'https://example.com/clip.mp4' }
    await flush()

    const first = a.addToPlaylist(yt2, 15, 'Song 2')
    const second = a.addToPlaylist(yt3, 0)
    await flush()
    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
    expect(b.getSnapshot().playlist.map((x) => x.id)).toEqual([first!.id, second!.id])

    b.movePlaylistItem(second!.id, 0)
    await flush()
    expect(a.getSnapshot().playlist.map((x) => x.id)).toEqual([second!.id, first!.id])

    a.playFromPlaylist(first!.id)
    await flush()
    expect(b.state.media).toEqual(yt2)
    expect(b.state.playing).toBe(true)
    expect(b.state.queueId).toBe(first!.id)
    expect(b.expected()).toBeCloseTo(15, 0)

    b.removeFromPlaylist(second!.id)
    await flush()
    expect(a.getSnapshot().playlist.map((x) => x.id)).toEqual([first!.id])
    const events = a
      .getSnapshot()
      .feed.filter((f) => f.type === 'event')
      .map((f) => (f.type === 'event' ? f.event : ''))
    expect(events).toContain('pl-add')
    expect(events).toContain('pl-del')
  })

  it('brings late joiners up to date with the playlist and loads first item on empty room', async () => {
    const hub = new Hub()
    const a = make(hub, 'a', 'Lena', null as never)
    await flush()
    const added = a.addToPlaylist(yt, 5)
    expect(added).not.toBeNull()
    expect(a.state.media).toEqual(yt)
    expect(a.state.queueId).toBe(added!.id)

    const c = make(hub, 'c', 'Max', null as never)
    await flush()
    await flush()
    expect(c.getSnapshot().playlist.map((x) => x.id)).toEqual([added!.id])
    expect(c.state.media).toEqual(yt)
  })

  it('auto-advances through the playlist when a video ends without skipping twice', async () => {
    const hub = new Hub()
    const a = make(hub, 'a', 'Lena')
    const b = make(hub, 'b', 'Tom')
    const yt2 = { kind: 'youtube' as const, id: '9bZkp7q19f0', url: 'https://www.youtube.com/watch?v=9bZkp7q19f0' }
    const yt3 = { kind: 'file' as const, url: 'https://example.com/clip.mp4' }
    await flush()

    const q2 = a.addToPlaylist(yt2, 0)!
    const q3 = a.addToPlaylist(yt3, 0)!
    a.play(100)
    await flush()

    // Both reach the end at the same time: only the leader advances, so we land on yt2 (not yt3).
    a.ended(120)
    b.ended(120)
    await flush()
    expect(a.state.media).toEqual(yt2)
    expect(b.state.media).toEqual(yt2)
    expect(a.state.queueId).toBe(q2.id)
    expect(b.state.playing).toBe(true)

    // Next end advances to yt3.
    a.ended(180)
    b.ended(180)
    await flush()
    expect(b.state.media).toEqual(yt3)
    expect(b.state.queueId).toBe(q3.id)

    // Final video ends: playback stops cleanly.
    a.ended(90)
    b.ended(90)
    await flush()
    expect(a.state.playing).toBe(false)
    expect(b.state.playing).toBe(false)
  })
})

class FakePlayer implements PlayerAdapter {
  ev = new Emitter()
  ready = true
  t = 0
  paused = true
  calls: string[] = []
  getTime = () => this.t
  getDuration = () => 600
  isPlaying = () => !this.paused
  isBuffering = () => false
  async play() {
    this.calls.push('play')
    this.paused = false
    this.ev.emit({ type: 'play' })
    return true
  }
  pause() {
    this.calls.push('pause')
    this.paused = true
    this.ev.emit({ type: 'pause' })
  }
  seek(t: number) {
    this.calls.push('seek')
    this.t = t
    this.ev.emit({ type: 'seek', time: t })
  }
  getRate = () => 1
  setRate() {}
  on(cb: Parameters<PlayerAdapter['on']>[0]) {
    this.ev.on(cb)
  }
  destroy() {}
  // what a viewer clicking the player looks like
  userPause() {
    this.paused = true
    this.ev.emit({ type: 'pause' })
  }
}

describe('SyncController', () => {
  it('applies remote changes without echoing them back', async () => {
    const hub = new Hub()
    const a = make(hub, 'a', 'Lena')
    const b = make(hub, 'b', 'Tom')
    const player = new FakePlayer()
    const ctl = new SyncController(b, player, { now })
    await flush()

    a.play(42)
    await flush()
    await flush()
    expect(player.calls).toContain('play')
    expect(player.t).toBeCloseTo(42, 0)
    const rev = a.state.rev

    a.pause(50)
    await flush()
    expect(player.paused).toBe(true)
    await flush()
    // B's player fired pause and seek events, but A saw nothing new from B.
    expect(a.state.rev).toBe(rev + 1)
    expect(a.state.by).toBe('a')

    clock += 5000
    player.userPause()
    player.paused = false
    player.ev.emit({ type: 'play' })
    await flush()
    expect(a.state.playing).toBe(true)
    expect(a.state.by).toBe('b')
    ctl.destroy()
  })

  it('does not take its own slow jump for the viewer jumping', async () => {
    const hub = new Hub()
    const a = make(hub, 'a', 'Lena')
    const b = make(hub, 'b', 'Tom')
    const player = new FakePlayer()
    // A file over the network: the jump finishes ("seeked") only seconds later.
    let late: number | null = null
    player.seek = (t: number) => {
      player.calls.push('seek')
      late = t
    }
    const ctl = new SyncController(b, player, { now })
    await flush()
    a.play(0)
    await flush()
    await flush()
    a.seek(40)
    await flush()
    await flush()
    expect(late).toBeCloseTo(40, 0)
    const rev = a.state.rev
    clock += 3000
    player.t = late!
    player.ev.emit({ type: 'seek', time: late! })
    await flush()
    // Nobody got sent back to 0:40.
    expect(a.state.rev).toBe(rev)
    expect(a.state.by).toBe('a')
    ctl.destroy()
  })
})
