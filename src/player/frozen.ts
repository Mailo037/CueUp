// Spots ads in a player that doesn't tell us about them, like YouTube's embedded one.
// While an ad runs it says "playing", but the clock of the video stands still.

const FROZEN_MS = 2500
/** A page in the background looks rarely. Standing still counts only after a few looks. */
const LOOKS = 6

export class FrozenClock {
  /** The last place the clock was seen moving. */
  at = 0
  private since = 0
  /** Standing still, but not for long enough to call it an ad. */
  still = false
  private looks = 0

  /** Is this an ad? `sure`: something else already says so. */
  look(playing: boolean, time: number, now: number, sure = false): boolean {
    if (!playing || Math.abs(time - this.at) > 0.05) {
      if (!sure) this.at = time
      this.since = now
      this.looks = 0
      this.still = false
      return sure
    }
    this.looks++
    this.still = now - this.since > 500
    return sure || (this.looks >= LOOKS && now - this.since >= FROZEN_MS)
  }
}
