import { afterEach, describe, expect, it } from 'vitest'
import { Party, type HostIdentity } from '../src/sync/party'
import { newKeyPair, fingerprint } from '../src/sync/sign'
import { Listeners, type Transport } from '../src/sync/transport'

// Same in-memory network as in party.test.ts.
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
        if (!this.peers.delete(id)) return
        for (const l of this.peers.values()) l.emit('leave', id)
      },
    }
  }
}

// Signing is async, so give it a few rounds.
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 5))
}
const yt = { kind: 'youtube' as const, id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }
const ROOM = 'K7QX4M'
const parties: Party[] = []

async function hostKey(): Promise<HostIdentity> {
  const kp = await newKeyPair()
  return { pub: kp.pub, priv: kp.priv }
}
function join(hub: Hub, id: string, name: string, opts: { device?: string; host?: HostIdentity; fp?: string } = {}) {
  const p = new Party(hub.connect(id), {
    name,
    color: '#F2A93B',
    media: yt,
    room: ROOM,
    device: opts.device ?? name.toUpperCase().padEnd(8, 'X'),
    host: opts.host ?? null,
    trust: { fp: opts.fp ?? null },
  })
  parties.push(p)
  return p
}

afterEach(() => {
  for (const p of parties.splice(0)) p.leave()
})

describe('Host rules', () => {
  it('marks the host and shares the rules', async () => {
    const hub = new Hub()
    const host = join(hub, 'h', 'Lena', { host: await hostKey() })
    const guest = join(hub, 'g', 'Tom')
    await settle()
    expect(host.getSnapshot().host.me).toBe(true)
    expect(guest.getSnapshot().host.me).toBe(false)
    expect(guest.getSnapshot().members.find((m) => m.id === 'h')?.host).toBe(true)
    expect(guest.getSnapshot().policy?.allow.chat).toBe(true)
  })

  it('only the host can pause when the host says so', async () => {
    const hub = new Hub()
    const host = join(hub, 'h', 'Lena', { host: await hostKey() })
    const guest = join(hub, 'g', 'Tom')
    await settle()
    host.play(10)
    host.setAllow('control', false)
    await settle()
    expect(guest.getSnapshot().can.control).toBe(false)
    expect(guest.pause(12)).toBe(false)
    expect(guest.state.playing).toBe(true)
    expect(guest.getSnapshot().denied?.perm).toBe('control')
    // A changed client sending the pause anyway is ignored.
    const raw = hub.connect('x')
    await settle()
    raw.send({ t: 'hi', name: 'Max', color: '#3E9BF0', dev: 'TOMXXXXX' })
    await settle()
    raw.send({ t: 'st', act: 'pause', media: yt, playing: false, position: 3, rate: 1, rev: 99, by: 'x' })
    await settle()
    expect(host.state.playing).toBe(true)
    expect(guest.state.playing).toBe(true)
    // The host still can.
    expect(host.pause(20)).toBe(true)
    await settle()
    expect(guest.state.playing).toBe(false)
  })

  it('turns the chat off, for everyone or for one person', async () => {
    const hub = new Hub()
    const host = join(hub, 'h', 'Lena', { host: await hostKey() })
    const tom = join(hub, 't', 'Tom')
    const mia = join(hub, 'm', 'Mia')
    await settle()
    host.setDeny('t', 'chat', true)
    await settle()
    tom.chat('hallo?')
    mia.chat('hi')
    await settle()
    const texts = (p: Party) => p.getSnapshot().feed.flatMap((f) => (f.type === 'chat' ? [f.text] : []))
    expect(texts(host)).toEqual(['hi'])
    expect(tom.getSnapshot().can.chat).toBe(false)
    expect(host.getSnapshot().members.find((m) => m.id === 't')?.deny).toEqual(['chat'])

    host.setAllow('chat', false)
    await settle()
    mia.chat('noch da?')
    host.chat('Pause, gleich gehts weiter')
    await settle()
    expect(texts(mia)).toEqual(['hi', 'Pause, gleich gehts weiter'])
    expect(mia.getSnapshot().feed.some((f) => f.type === 'event' && f.event === 'chat-off')).toBe(true)
  })

  it('kicks and bans', async () => {
    const hub = new Hub()
    const host = join(hub, 'h', 'Lena', { host: await hostKey() })
    const tom = join(hub, 't', 'Tom')
    const mia = join(hub, 'm', 'Mia')
    await settle()
    host.kick('t', false)
    await settle()
    expect(tom.getSnapshot().removed).toBe('kicked')
    expect(mia.getSnapshot().members.map((m) => m.id)).not.toContain('t')

    host.kick('m', true)
    await settle()
    expect(mia.getSnapshot().removed).toBe('banned')
    expect(host.getSnapshot().policy?.banned).toContain('MIAXXXXX')

    // Same device, new connection: still banned.
    const again = join(hub, 'm2', 'Mia')
    await settle()
    expect(again.getSnapshot().removed).toBe('banned')
    expect(host.getSnapshot().members.map((m) => m.id)).not.toContain('m2')

    host.unbanAll()
    await settle()
    const back = join(hub, 'm3', 'Mia')
    await settle()
    expect(back.getSnapshot().removed).toBe(null)
  })

  it('keeps the rules when the host is away', async () => {
    const hub = new Hub()
    const host = join(hub, 'h', 'Lena', { host: await hostKey() })
    const tom = join(hub, 't', 'Tom')
    await settle()
    host.setAllow('seek', false)
    await settle()
    host.leave()
    await settle()
    const mia = join(hub, 'm', 'Mia')
    await settle()
    expect(mia.getSnapshot().policy?.allow.seek).toBe(false)
    expect(mia.seek(50)).toBe(false)
    expect(tom.seek(50)).toBe(false)
  })

  it("ignores rules from someone who isn't the host", async () => {
    const hub = new Hub()
    const real = await hostKey()
    const host = join(hub, 'h', 'Lena', { host: real })
    const tom = join(hub, 't', 'Tom')
    await settle()
    // Someone else makes their own key and claims to be host.
    const fake = join(hub, 'f', 'Fake', { host: await hostKey() })
    await settle()
    fake.setAllow('chat', false)
    await settle()
    expect(tom.getSnapshot().policy?.allow.chat).toBe(true)
    expect(tom.getSnapshot().members.find((m) => m.id === 'f')?.host).toBe(false)

    // Someone joining with the link (which names the real host) also follows the real one.
    const mia = join(hub, 'm', 'Mia', { fp: await fingerprint(real.pub) })
    await settle()
    expect(mia.getSnapshot().host.fp).toBe(await fingerprint(real.pub))
    expect(mia.getSnapshot().policy?.host).toBe('h')
    void host
  })

  it('sends mentions along with the message', async () => {
    const hub = new Hub()
    const a = join(hub, 'a', 'Lena')
    const b = join(hub, 'b', 'Tom')
    await settle()
    a.chat('@Tom schau mal', ['b', 'nobody'])
    await settle()
    const msg = b.getSnapshot().feed.find((f) => f.type === 'chat')
    expect(msg && msg.type === 'chat' ? msg.mentions : null).toEqual(['b'])
  })

  it('enforces media permission on playlist edits', async () => {
    const hub = new Hub()
    const host = join(hub, 'h', 'Lena', { host: await hostKey() })
    const guest = join(hub, 'g', 'Tom')
    const yt2 = { kind: 'youtube' as const, id: '9bZkp7q19f0', url: 'https://www.youtube.com/watch?v=9bZkp7q19f0' }
    await settle()

    const item = host.addToPlaylist(yt2, 0)
    host.setAllow('media', false)
    await settle()
    expect(item).not.toBeNull()
    expect(guest.getSnapshot().playlist).toHaveLength(1)
    expect(guest.addToPlaylist(yt, 0)).toBeNull()
    expect(guest.removeFromPlaylist(item!.id)).toBe(false)
    expect(guest.playFromPlaylist(item!.id)).toBe(false)
    expect(guest.getSnapshot().denied?.perm).toBe('media')

    // Even a raw client pushing a playlist edit is ignored.
    const raw = hub.connect('x')
    await settle()
    raw.send({ t: 'hi', name: 'Max', color: '#3E9BF0', dev: 'MAXXXXXX' })
    await settle()
    raw.send({ t: 'pl', act: 'pl-del', items: [], rev: 99, by: 'x' })
    await settle()
    expect(host.getSnapshot().playlist).toHaveLength(1)
    expect(guest.getSnapshot().playlist).toHaveLength(1)

    // The host can still remove it.
    expect(host.removeFromPlaylist(item!.id)).toBe(true)
    await settle()
    expect(guest.getSnapshot().playlist).toHaveLength(0)
  })
})
