import { describe, expect, it } from 'vitest'
import { findUrl, parseMedia, parseYouTubeTime, sanitizeMedia } from '../src/lib/media'
import { codeFromText, normalizeCode, newCode } from '../src/lib/code'
import { timecode } from '../src/lib/time'

describe('parseMedia', () => {
  it('reads every common YouTube link shape', () => {
    const urls = [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=x',
      'youtu.be/dQw4w9WgXcQ',
    ]
    for (const u of urls) {
      const p = parseMedia(u)
      expect(p?.media).toMatchObject({ kind: 'youtube', id: 'dQw4w9WgXcQ' })
    }
  })

  it('keeps the start time', () => {
    expect(parseMedia('https://youtu.be/dQw4w9WgXcQ?t=90')?.start).toBe(90)
    expect(parseMedia('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s')?.start).toBe(90)
    expect(parseYouTubeTime('1h2m3s')).toBe(3723)
  })

  it('finds the link inside shared text', () => {
    expect(findUrl('Schau mal: https://youtu.be/dQw4w9WgXcQ, voll gut')).toBe('https://youtu.be/dQw4w9WgXcQ')
    expect(parseMedia('Rick Astley - Never Gonna Give You Up https://youtu.be/dQw4w9WgXcQ')?.media.kind).toBe('youtube')
  })

  it('sorts files, streams and other pages', () => {
    expect(parseMedia('https://example.com/a/movie.mp4')?.media.kind).toBe('file')
    expect(parseMedia('https://example.com/live/index.m3u8')?.media.kind).toBe('hls')
    expect(parseMedia('https://www.netflix.com/watch/123')?.media).toMatchObject({ kind: 'page', host: 'netflix.com' })
  })

  it('rejects things we cannot play', () => {
    expect(parseMedia('')).toBeNull()
    expect(parseMedia('hallo')).toBeNull()
    expect(parseMedia('javascript:alert(1)')).toBeNull()
  })
})

describe('sanitizeMedia', () => {
  it('drops bad input from peers', () => {
    expect(sanitizeMedia({ kind: 'file', url: 'javascript:alert(1)' })).toBeNull()
    expect(sanitizeMedia({ kind: 'youtube', id: '<script>', url: 'https://youtube.com' })).toBeNull()
    expect(sanitizeMedia({ kind: 'nope', url: 'https://a.b' })).toBeNull()
    expect(sanitizeMedia({ kind: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://evil.example' })).toEqual({
      kind: 'youtube',
      id: 'dQw4w9WgXcQ',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    })
  })
})

describe('room codes', () => {
  it('makes valid codes and reads them back', () => {
    for (let i = 0; i < 50; i++) {
      const c = newCode()
      expect(normalizeCode(c)).toBe(c)
    }
    expect(normalizeCode('k7q-x4m')).toBe('K7QX4M')
    expect(normalizeCode('ABC')).toBeNull()
    expect(normalizeCode('OOOOOO')).toBeNull()
    expect(codeFromText('https://cueup.vercel.app/r/K7QX4M?v=abc')).toBe('K7QX4M')
  })
})

describe('timecode', () => {
  it('formats like a player does', () => {
    expect(timecode(0)).toBe('0:00')
    expect(timecode(754.2)).toBe('12:34')
    expect(timecode(3754)).toBe('1:02:34')
  })
})
