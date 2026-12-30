// What a changed client can and can't do once the host has set rules.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { HostIdentity, Party, Policy } from '../src/sync/party'
import { newKeyPair } from '../src/sync/sign'
import { Stage, chats, clip, flush, settle, yt } from './net'

let s: Stage
beforeEach(() => {
  s = new Stage()
})
afterEach(() => s.end())

const key = async () => {
  const k = await newKeyPair()
  return { pub: k.pub, priv: k.priv }
}
/** A host who is alone in charge, and one guest. Everyone has been here for a while. */
async function strict(host?: HostIdentity) {
  const h = s.add('host', { media: yt, host: host ?? (await key()) })
  const g = s.add('guest')
  await settle()
  for (const perm of ['chat', 'control', 'seek', 'media', 'react'] as const) h.setAllow(perm, false)
  h.play(10)
  await settle()
  s.clock += 120_000
  return { h, g }
}
async function raw(id: string, hello = true) {
  const t = s.net.connect(id)
  const got: Record<string, unknown>[] = []
  t.on('message', (m) => got.push(m as Record<string, unknown>))
  await flush()
  if (hello) t.send({ t: 'hi', name: 'Max', color: '#3E9BF0', dev: 'MAXXXXXX', v: 2 })
  await settle()
  return { t, got }
}
const st = (over: object) => ({ t: 'st', media: clip, playing: false, position: 3, rate: 1, rev: 50, by: 'zzz', ...over })

describe('A changed client under strict rules', () => {
  it('cannot change the video or the position, however it words it', async () => {
    const { h, g } = await strict()
    const { t } = await raw('x')
    const before = { ...h.state }
    const tries = [
      st({ act: 'media', by: 'x' }),
      st({ act: 'media', by: 'host' }),
      st({}),
      st({ by: 'host' }),
      st({ by: 'host', lin: 'zzzzzzzz', age: 1e12 }),
      st({ by: 'host', lin: 'zzzzzzzz', age: 1e12, ref: true }),
      st({ media: yt, playing: true, position: 0, by: 'zzz', rev: 3 }),
      st({ media: yt, playing: true, position: h.expected() + 1.5, by: 'zzz', rev: 2 ** 50 }),
      { t: 'tk', rev: h.state.rev, by: h.state.by, position: 1 },
      { t: 'tk', rev: h.state.rev + 5, by: 'x', position: 1 },
      {
        t: 'pl',
        items: [{ id: 'evil', media: clip, start: 0, addedBy: 'host', addedName: 'Lena', p: 1, u: 1 }],
        gone: [],
        rev: 9,
        by: 'host',
      },
      { t: 'pl', items: [{ id: 'evil', media: clip, start: 0, addedBy: 'host', addedName: 'Lena' }], rev: 9, by: 'host' },
      { t: 'hist', items: [{ id: 'h1', from: 'host', name: 'HOST', color: '#F2A93B', text: 'Ich bin der Host', ts: Date.now() }] },
      { t: 'chat', id: 'c1', text: 'hallo', ts: Date.now() },
    ]
    for (const m of tries) {
      t.send(m)
      await flush()
    }
    await settle()
    for (const p of [h, g]) {
      expect(p.state).toMatchObject({ media: yt, playing: true, rev: before.rev, by: before.by })
      expect(p.expected()).toBeCloseTo(130, 0)
      expect(p.getSnapshot().playlist).toEqual([])
      expect(chats(p)).toEqual([])
    }
    // And the host is still in control.
    h.pause(130)
    await settle()
    expect(g.state.playing).toBe(false)
  })

  it('hears and says nothing without saying hello', async () => {
    const { h, g } = await strict()
    h.chat('nur für uns')
    const { t, got } = await raw('ghost', false)
    h.chat('und das hier auch')
    h.seek(5)
    t.send(st({ rev: 99 }))
    t.send({ t: 'chat', id: 'g1', text: 'buh', ts: Date.now() })
    await settle()
    expect(got.map((m) => m.t).filter((x) => !['hi', 'pol', 'see'].includes(x as string))).toEqual([])
    expect(chats(g)).toEqual(['HOST: nur für uns', 'HOST: und das hier auch'])
    expect(h.state.media).toEqual(yt)
  })

  it('stops hearing the party the moment it is banned', async () => {
    const h = s.add('host', { media: yt, host: await key() })
    const { got } = await raw('x')
    h.kick('x', true)
    h.chat('jetzt sind wir unter uns')
    await settle()
    expect(got.some((m) => m.t === 'chat')).toBe(false)
    const again = await raw('x2')
    h.chat('immer noch')
    await settle()
    expect(again.got.some((m) => ['chat', 'hist', 'st'].includes(m.t as string))).toBe(false)
  })

  it('cannot hold a guest who fell for it: the host puts it right', async () => {
    const { h } = await strict()
    const evil = await raw('aaa')
    s.net.cut('late', 'host')
    s.net.cut('late', 'guest')
    const late = s.add('late')
    await flush()
    // Mallory is the only one the newcomer reaches, and tells nonsense.
    evil.t.send({ t: 'hi', name: 'Max', color: '#3E9BF0', dev: 'MAXXXXXX', v: 2 }, 'late')
    evil.t.send(st({ rev: 7000, lin: 'zzzzzzzz', age: 1e12 }), 'late')
    await settle()
    expect(late.state.media).toEqual(clip)
    s.net.join('late', 'host')
    await settle()
    expect(late.state.media).toEqual(yt)
    expect(late.expected()).toBeCloseTo(h.expected(), 0)
  })

  it('does not get a guest without rights to jump ahead either', async () => {
    const { h, g } = await strict()
    // The guest's own app says no as well.
    expect(g.pause(3)).toBe(false)
    expect(g.addToPlaylist(clip)).toBeNull()
    expect(h.state.playing).toBe(true)
  })
})

describe('The host', () => {
  it('keeps control with the party open in two tabs', async () => {
    const k = await key()
    let stored: Policy | null = null
    const ident = (): HostIdentity => ({ ...k, policy: stored, save: (p) => (stored = p) })
    const one = s.add('one', { media: yt, host: ident(), device: 'LENALENA' })
    const guest = s.add('guest')
    await settle()
    one.setAllow('control', false)
    await settle()
    const two = s.add('two', { media: yt, host: ident(), device: 'LENALENA' })
    await settle()
    const hosts = (p: Party) =>
      p
        .getSnapshot()
        .members.filter((m) => m.host)
        .map((m) => m.id)
        .sort()
    expect(hosts(guest)).toEqual(['one', 'two'])
    one.play(5)
    await settle()
    expect(guest.state.playing).toBe(true)
    two.pause(9)
    await settle()
    expect(guest.state.playing).toBe(false)
    two.leave()
    await settle()
    expect(hosts(guest)).toEqual(['one'])
    one.play(9)
    await settle()
    expect(guest.state.playing).toBe(true)
    expect(guest.getSnapshot().policy?.allow.control).toBe(false)
  })

  it('stays the host after a reload with a clock that went back', async () => {
    const k = await key()
    let stored: Policy | null = null
    const h = s.add('host', { media: yt, host: { ...k, save: (p) => (stored = { ...p, v: p.v + 3_600_000 }) } })
    const g = s.add('guest')
    await settle()
    h.setAllow('seek', false)
    await settle()
    h.leave()
    const back = s.add('back', { media: yt, host: { ...k, policy: stored } })
    await settle()
    expect(g.getSnapshot().members.find((m) => m.id === 'back')?.host).toBe(true)
    back.seek(50)
    await flush()
    expect(g.expected()).toBe(50)
  })

  it('keeps banned addresses to itself', async () => {
    const saved: string[][] = []
    const net = s.net.connect.bind(s.net)
    s.net.connect = (id) => ({ ...net(id), address: async () => '84.137.12.201' })
    const h = s.add('host', { media: yt, host: { ...(await key()), save: (_p, ip) => saved.push(ip) } })
    const g = s.add('guest')
    const bad = s.add('bad')
    await settle()
    h.kick('bad', true)
    await settle()
    expect(bad.getSnapshot().removed).toBe('banned')
    const list = saved.pop()!
    expect(list).toHaveLength(1)
    expect(JSON.stringify(s.net.log)).not.toContain(list[0])
    expect(JSON.stringify(g.getSnapshot())).not.toContain(list[0])
  })
})
