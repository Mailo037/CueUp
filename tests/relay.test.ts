// Two people without a direct connection, and someone in between who reaches both.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { newKeyPair } from '../src/sync/sign'
import type { Party } from '../src/sync/party'
import { Stage, chats, flush, settle, yt, yt2 } from './net'

let s: Stage
beforeEach(() => {
  s = new Stage()
})
afterEach(() => s.end())
const farAfter = 20
const names = (p: Party) =>
  p
    .getSnapshot()
    .members.map((m) => m.name)
    .sort()
/** Long enough for "whom do you reach" and the waiting time. */
const meet = () => flush(450)
const host = async () => {
  const k = await newKeyPair()
  return { pub: k.pub, priv: k.priv }
}

describe('Relay', () => {
  it('carries play, pause, chat and the playlist through the person in between', async () => {
    s.net.cut('tom', 'mia')
    const lena = s.add('lena', { farAfter, media: yt, started: true })
    const tom = s.add('tom', { farAfter })
    const mia = s.add('mia', { farAfter })
    await meet()
    expect(names(tom)).toEqual(['LENA', 'MIA', 'TOM'])
    expect(names(mia)).toEqual(['LENA', 'MIA', 'TOM'])
    tom.play(12)
    tom.chat('Popcorn?')
    tom.addToPlaylist(yt2)
    await flush()
    expect(mia.state.playing).toBe(true)
    expect(mia.expected()).toBeCloseTo(12, 0)
    expect(chats(mia)).toEqual(['TOM: Popcorn?'])
    expect(chats(lena)).toEqual(['TOM: Popcorn?'])
    expect(mia.getSnapshot().playlist).toHaveLength(1)
    mia.setAd(true)
    await flush()
    expect(tom.held).toBe(true)
    // Tom leaves, and Mia hears about it from Lena.
    tom.leave()
    await meet()
    expect(names(mia)).toEqual(['LENA', 'MIA'])
  })

  it('switches to the direct way as soon as there is one', async () => {
    s.net.cut('tom', 'mia')
    s.add('lena', { farAfter, media: yt, started: true })
    const tom = s.add('tom', { farAfter })
    const mia = s.add('mia', { farAfter })
    await meet()
    s.net.join('tom', 'mia')
    await flush()
    s.net.log = []
    tom.chat('direkt')
    await flush()
    expect(chats(mia)).toEqual(['TOM: direkt'])
    expect(s.net.log.some((l) => l.data.t === 'fw')).toBe(false)
  })

  it('does not let the person in between speak for the host', async () => {
    s.net.cut('host', 'mia')
    const h = s.add('host', { farAfter, media: yt, host: await host() })
    s.add('tom', { farAfter })
    const mia = s.add('mia', { farAfter })
    await meet()
    await settle()
    h.setAllow('chat', false)
    h.setAllow('control', false)
    await settle()
    expect(mia.getSnapshot().policy?.allow.control).toBe(false)
    expect(mia.getSnapshot().members.find((m) => m.id === 'host')?.host).toBe(true)
    // What the host really does arrives.
    s.clock += 30_000
    h.play(20)
    h.chat('Los')
    await settle()
    expect(mia.state.playing).toBe(true)
    expect(chats(mia)).toEqual(['HOST: Los'])
    // What Tom makes up does not.
    const forge = (body: object) =>
      s.net.peers
        .get('mia')!
        .ev.emit('message', { t: 'fw', from: 'host', n: Date.now() + 1e6, body: JSON.stringify(body), sig: 'AAAA' }, 'tom')
    forge({ t: 'st', act: 'pause', media: yt, playing: false, position: 3, rate: 1, rev: 900, by: 'host' })
    forge({ t: 'chat', id: 'fake1', text: 'gefälscht', ts: Date.now() })
    await settle()
    expect(mia.state.playing).toBe(true)
    expect(chats(mia)).toEqual(['HOST: Los'])
  })

  it('says when a shared file needs a direct connection', async () => {
    s.net.cut('tom', 'mia')
    s.add('lena', { farAfter })
    const tom = s.add('tom', { farAfter })
    const mia = s.add('mia', { farAfter })
    await meet()
    tom.shareFile(new File([new Uint8Array(100)], 'a.mp4'))
    await flush()
    expect(mia.getSnapshot().source).toEqual({ state: 'far' })
    s.net.join('tom', 'mia')
    await flush()
    expect(mia.getSnapshot().source).toEqual({ state: 'ready' })
  })
})
