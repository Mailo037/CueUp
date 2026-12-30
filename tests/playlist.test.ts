import { describe, expect, it } from 'vitest'
import { cleanPlaylist, MAX_PLAYLIST, Playlist, type PlaylistItem } from '../src/sync/playlist'
import { yt } from './net'

const item = (id: string): PlaylistItem => ({ id, media: yt, start: 0, addedBy: 'a', addedName: 'A' })
const ids = (p: Playlist) => p.items.map((i) => i.id).join('')
const list = (s: string) => {
  const p = new Playlist()
  for (const c of s) p.add(item(c))
  return p
}
/** The way it arrives at the others. */
const wire = (p: Playlist) => cleanPlaylist(JSON.parse(JSON.stringify(p.items)), p.deleted)!
const copy = (p: Playlist) => {
  const q = new Playlist()
  q.merge(wire(p))
  return q
}
const sync = (a: Playlist, b: Playlist) => {
  const [wa, wb] = [wire(a), wire(b)]
  a.merge(wb)
  b.merge(wa)
}

describe('Playlist', () => {
  it('keeps what both sides did at the same time', () => {
    const a = list('abcd')
    const b = copy(a)
    a.remove('b')
    b.move('d', 0)
    a.add(item('x'))
    b.add(item('y'))
    sync(a, b)
    expect(ids(a)).toBe(ids(b))
    expect(ids(a)[0]).toBe('d')
    expect([...ids(a)].sort().join('')).toBe('acdxy')
  })

  it('agrees on one order when both move the same entry', () => {
    const a = list('abcd')
    const b = copy(a)
    a.move('c', 0)
    b.move('c', 3)
    sync(a, b)
    expect(ids(a)).toBe(ids(b))
    expect(ids(a)).toHaveLength(4)
  })

  it('does not bring back what was removed', () => {
    const a = list('abc')
    const b = copy(a)
    a.remove('a')
    sync(a, b)
    b.merge(wire(list('abc')))
    expect(b.diff(wire(list('abc')))).toBe(false)
    expect(ids(b)).toBe('bc')
  })

  it('stays in order after hundreds of moves', () => {
    const p = list('abcdefgh')
    const want = [...'abcdefgh']
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
    for (let i = 0; i < 600; i++) {
      const id = want[rnd(want.length)]
      const to = rnd(want.length)
      want.splice(want.indexOf(id), 1)
      want.splice(to, 0, id)
      p.move(id, to)
    }
    expect(ids(p)).toBe(want.join(''))
    expect(ids(copy(p))).toBe(want.join(''))
  })

  it('has an upper limit and drops odd entries', () => {
    const many = Array.from({ length: 500 }, (_, i) => item('i' + i))
    expect(cleanPlaylist(many, [])!.items.length).toBeLessThanOrEqual(MAX_PLAYLIST)
    const odd = [null, {}, { id: 'x' }, { ...item('y'), media: { kind: 'file', url: 'javascript:alert(1)' } }, item('z'), item('z')]
    expect(cleanPlaylist(odd, [])!.items.map((i) => i.id)).toEqual(['z'])
    expect(cleanPlaylist('nope', [])).toBeNull()
  })
})
