import { describe, expect, it } from 'vitest'
import { compare, pageMedia, shows } from '../extension/src/page'

describe('The same page or another one', () => {
  it.each([
    ['https://www.site.com/watch/12', 'https://site.com/watch/12/'],
    ['https://site.com/de/watch/12?t=90', 'https://site.com/en/watch/12?t=5'],
    ['https://site.com/watch?id=12&utm_source=a', 'https://site.com/watch?id=12&ref=mail'],
    ['https://site.com/watch?id=12', 'https://site.com/watch?id=12#comments'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=abc&index=2', 'https://youtu.be/dQw4w9WgXcQ?t=20'],
    ['https://site.com/#/film/3', 'https://site.com/#/film/3&cueup=K7QX4M'],
    ['https://site.com/#/film/3', 'https://site.com/#/film/3?cueup=K7QX4M'],
  ])('%s is %s', (a, b) => {
    expect(compare(a, b)).toBe('same')
    expect(compare(b, a)).toBe('same')
  })

  it.each([
    ['https://site.com/watch/12', 'https://site.com/watch/13'],
    ['https://site.com/watch?id=12', 'https://site.com/watch?id=13'],
    ['https://site.com/#/film/3', 'https://site.com/#/film/4'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=aaaaaaaaaaa'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/'],
    ['https://a.com/watch/12', 'https://b.com/watch/12'],
  ])('%s is not %s', (a, b) => {
    expect(compare(a, b)).toBe('other')
    expect(compare(b, a)).toBe('other')
  })

  it('is not sure when only one address says more', () => {
    expect(compare('https://site.com/show', 'https://site.com/show?ep=2')).toBe('maybe')
    expect(compare('https://site.com/watch?id=12&player=2', 'https://site.com/watch?id=12')).toBe('maybe')
    expect(compare('https://site.com/watch?id=12&player=2', 'https://site.com/watch?id=13')).toBe('other')
  })

  it('knows when a tab shows what the party watches', () => {
    const yt = { kind: 'youtube' as const, id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }
    expect(shows('https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=3', yt)).toBe('same')
    expect(shows('https://site.com/watch', yt)).toBe('other')
    expect(shows('https://site.com/a', null)).toBe('other')
  })

  it('leaves our own part out of the link, and keeps a YouTube party one', () => {
    expect(pageMedia('https://site.com/#/film/3&cueup=K7QX4M')).toEqual({
      kind: 'page',
      url: 'https://site.com/#/film/3',
      host: 'site.com',
    })
    const yt = { kind: 'youtube' as const, id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }
    expect(pageMedia('https://www.youtube.com/watch?v=aaaaaaaaaaa&t=3', yt)).toMatchObject({ kind: 'youtube', id: 'aaaaaaaaaaa' })
  })
})
