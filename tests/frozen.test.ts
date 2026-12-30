import { describe, expect, it } from 'vitest'
import { FrozenClock } from '../src/player/frozen'

/** Look every 250 ms for `secs` seconds. `clock`: where the video is at each moment. */
function run(c: FrozenClock, from: number, secs: number, clock: (s: number) => number, playing = true) {
  let ad = false
  for (let ms = 0; ms <= secs * 1000; ms += 250) ad = c.look(playing, clock(ms / 1000), from + ms)
  return ad
}

describe('Ads in a player that says nothing about them', () => {
  it('sees a clock that stands still, and the end of it', () => {
    const c = new FrozenClock()
    expect(run(c, 0, 10, (s) => 50 + s)).toBe(false)
    expect(run(c, 10_000, 2, () => 60)).toBe(false)
    expect(run(c, 12_000, 2, () => 60)).toBe(true)
    expect(c.at).toBe(60)
    expect(run(c, 14_000, 15, () => 60)).toBe(true)
    expect(run(c, 29_000, 1, (s) => 60.1 + s)).toBe(false)
  })

  it('leaves pauses and loading alone', () => {
    const c = new FrozenClock()
    expect(run(c, 0, 60, () => 60, false)).toBe(false)
    // Loading for a moment after a jump.
    expect(run(c, 60_000, 2, () => 300)).toBe(false)
    expect(run(c, 62_250, 5, (s) => 300.2 + s)).toBe(false)
  })

  it('does not fall for a page in the background that looks once a minute', () => {
    const c = new FrozenClock()
    let ad = false
    for (let i = 0; i < 4; i++) ad ||= c.look(true, 60, i * 60_000)
    expect(ad).toBe(false)
  })
})
