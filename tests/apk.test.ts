import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain script without types
import { expectedKey, readApk } from '../scripts/apk.mjs'
import { older } from '../src/lib/version'

describe('the Android app on the website', () => {
  const apk = readApk('public/cueup.apk')

  it('has a version that can be compared', () => {
    expect(apk.id).toBe('app.cueup')
    expect(apk.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(apk.code).toBeGreaterThan(0)
  })

  it('is signed with the key that opens party links', () => {
    expect(apk.key).toBe(expectedKey())
  })
})

describe('older', () => {
  it.each([
    ['1.1.0', '1.4.0', true],
    ['1.4.0', '1.4.0', false],
    ['1.10.0', '1.9.3', false],
    ['1.9.3', '1.10.0', true],
    ['1.1', '1.1.0', false],
    ['1.1', '1.1.1', true],
    ['2.0.0', '1.9.9', false],
  ])('%s before %s: %s', (a, b, yes) => expect(older(a, b)).toBe(yes))
})
