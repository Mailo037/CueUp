// Connects one player to the party, in both directions:
// - things the viewer does in the player become party actions
// - the party state is applied to the player, and drift is corrected
//
// Echo protection: when we apply a remote "pause", the player fires its own pause event.
// Events that match the party state are ignored. Events that contradict it right after we
// sent the player a command are side effects (buffering, autoplay rules), not the viewer.
//
// While the player shows an ad, it is left alone: its clock is the ad's, not the video's.
// The party hears about the ad and waits.
import type { Party } from '../sync/party'
import type { PlayerAdapter } from './types'

export interface ControllerOptions {
  /** Max drift before we jump, in seconds. YouTube seeks are slow, so it gets more room. */
  tolerance?: number
  onBlocked?: (blocked: boolean) => void
  onError?: (code: string) => void
  now?: () => number
  /** Is the page out of sight in a way that makes phones stop the video by themselves? */
  background?: () => boolean
  /** Has the party moved on to a video that this player is not for? It is about to be replaced. */
  stale?: () => boolean
}

const SEEK_NOTICE = 1.0
const GRACE_MS = 1500
const CORRECT_COOLDOWN_MS = 3000
/** A jump we asked for can take this long to finish (a file loading over the network). */
const OWN_SEEK_MS = 20_000
/** So close to the end the player finishes on its own. */
const END_GAP = 0.4
/** This long after the end (in seconds) the video is over, even if our player never got there. */
const OVERDUE = 2
/** So long after the page paused the video, an ad can still be the reason. */
const AD_COMES_MS = 8000

export class SyncController {
  private timer: ReturnType<typeof setInterval>
  private unsub: () => void
  private lastCorrection = -Infinity
  private cmdAt = -Infinity
  private applied = ''
  /** Where we last told the player to jump, so its late "seeked" isn't taken for the viewer's. */
  private ownSeek: { t: number; at: number } | null = null
  private blocked = false
  private starting = false
  private busy = false
  private ad = false
  /** The video was there before the ad. */
  private started = false
  /** The party was paused when the ad came. This was its state. */
  private pausedAt: string | null = null
  /** The page paused the video by itself. If an ad follows, that was no pause but the ad coming in. */
  private roomFor: { key: string; at: number } | null = null
  /** The phone stopped the video because the page is out of sight. */
  private asleep = false
  private dead = false
  private tolerance: number
  private now: () => number

  constructor(
    private party: Party,
    private player: PlayerAdapter,
    private opts: ControllerOptions = {},
  ) {
    this.tolerance = opts.tolerance ?? 0.6
    this.now = opts.now ?? (() => performance.now())
    player.on((e) => {
      if (this.dead) return
      if (e.type === 'error') return opts.onError?.(e.code)
      if (e.type === 'ad') return this.setAd(e.on, e.time, e.paused)
      if (this.ad) return
      const s = party.state
      const playing = this.running()
      const fresh = this.now() - this.cmdAt < GRACE_MS
      switch (e.type) {
        case 'ready':
          this.applied = ''
          this.reconcile()
          return
        // When the host's rules don't allow an action, the party says no and the player goes back.
        case 'play':
          this.asleep = false
          this.setBlocked(false)
          if (!playing && !fresh) {
            if (!party.play(player.getTime())) this.revert()
          } else this.reconcile()
          return
        case 'pause':
          if (!playing || fresh || this.nearEnd(player.getTime())) return
          if (opts.background?.()) {
            // Nobody pressed pause. Only this device stops, the others watch on.
            this.asleep = true
            return
          }
          if (!party.pause(player.getTime())) this.revert()
          else if (e.byPage) this.roomFor = { key: this.key(), at: this.now() }
          return
        case 'seek': {
          const own = this.ownSeek
          if (own && Math.abs(e.time - own.t) < 0.5 && this.now() - own.at < OWN_SEEK_MS) {
            this.ownSeek = null
            this.reconcile()
            return
          }
          if (Math.abs(e.time - party.expected()) > SEEK_NOTICE && !party.seek(e.time)) this.revert()
          return
        }
        case 'rate':
          if (Math.abs(e.rate - s.rate) > 0.01 && !fresh && !party.setRate(e.rate)) this.revert()
          return
        case 'ended':
          party.ended(player.getDuration() || player.getTime())
          return
      }
    })
    this.unsub = party.subscribe(() => this.reconcile())
    this.timer = setInterval(() => this.reconcile(), 1000)
  }

  /** Which change the party is at. */
  private key() {
    return `${this.party.state.rev}|${this.party.state.by}`
  }

  /** Is the party's clock running? Not while everyone waits for an ad. */
  private running() {
    return this.party.state.playing && !this.party.held
  }

  private setAd(on: boolean, time?: number, paused = false) {
    if (on === this.ad) return
    // Pressing play can bring an ad first. Then the video runs, and nobody has heard of it yet.
    // Look before the party hears about the end of the ad: it would put the player back to "paused".
    const ran = !on && this.pausedAt === this.key() && this.player.isPlaying()
    this.ad = on
    this.ownSeek = null
    this.setBlocked(false)
    if (on && this.roomFor?.key === this.key() && this.now() - this.roomFor.at < AD_COMES_MS) this.party.play(time ?? this.player.getTime())
    this.roomFor = null
    if (on) this.pausedAt = this.started && !this.party.state.playing ? this.key() : null
    // The phone stopped the ad because the page is out of sight. The others watch on.
    if (paused && this.opts.background?.()) this.asleep = true
    // Whoever pauses during an ad wants a break. Say so first, or the others start for a moment.
    else if (paused && this.party.state.playing) this.party.pause(this.party.expected())
    this.party.setAd(on, time)
    if (on) return
    if (ran) this.party.play(this.player.getTime())
    this.revert()
  }

  /** Put the player back to the party state right away. */
  private revert() {
    this.applied = ''
    this.lastCorrection = -Infinity
    this.reconcile()
  }

  private nearEnd(t: number) {
    const d = this.player.getDuration()
    return d > 0 && t >= d - END_GAP
  }

  private setBlocked(b: boolean) {
    if (b === this.blocked || this.dead) return
    this.blocked = b
    this.opts.onBlocked?.(b)
  }

  private mark() {
    this.cmdAt = this.now()
  }

  private seekTo(t: number) {
    this.ownSeek = { t, at: this.now() }
    this.player.seek(t)
  }

  /** Call from a click handler so the browser allows playback. */
  async unblock() {
    this.mark()
    this.seekTo(this.party.expected())
    const ok = await this.player.play()
    this.setBlocked(!ok)
  }

  /** The page is back in sight: catch up with the party. */
  wake() {
    if (!this.asleep) return
    this.asleep = false
    this.revert()
  }

  reconcile() {
    if (this.busy || this.dead || this.opts.stale?.()) return
    this.busy = true
    try {
      this.apply()
    } finally {
      this.busy = false
    }
  }

  private apply() {
    const p = this.player
    if (this.ad) return this.party.setAd(true)
    if (!p.ready || !this.party.state.media || this.asleep) return
    // A seek the viewer just made updates the party first, then we compare against that.
    p.sync?.()
    if (this.ad) return
    this.started = true
    const s = this.party.state
    const playing = this.running()
    const key = `${s.rev}|${s.by}|${playing}`
    const changed = key !== this.applied
    this.applied = key
    const want = this.party.expected()
    const t = p.getTime()
    const d = p.getDuration()
    this.party.noteDuration(d)

    if (Math.abs(p.getRate() - s.rate) > 0.01) {
      this.mark()
      p.setRate(s.rate)
    }

    if (playing && this.nearEnd(want)) {
      // The last moments belong to the player: it finishes and reports "ended". If it can't
      // (blocked, stuck, far behind), the video still counts as over at some point, so that
      // the playlist goes on.
      if (want > d + OVERDUE) this.party.ended(d)
      return
    }

    if (playing) {
      if (!p.isPlaying()) {
        if (this.blocked || this.starting) return
        this.mark()
        if (Math.abs(t - want) > 0.3) this.seekTo(want)
        this.starting = true
        p.play().then((ok) => {
          this.starting = false
          if (this.running() && !this.ad) this.setBlocked(!ok)
        })
        return
      }
      if (!this.starting && !p.isBuffering()) this.setBlocked(false)
      const now = this.now()
      const drift = Math.abs(t - want)
      if (changed && drift > 0.3) {
        this.mark()
        this.seekTo(want)
      } else if (!p.isBuffering() && drift > this.tolerance && now - this.lastCorrection > CORRECT_COOLDOWN_MS) {
        this.lastCorrection = now
        this.mark()
        this.seekTo(want)
      }
      return
    }

    this.setBlocked(false)
    // A player that is buffering on its own may be the viewer pressing play. Leave it,
    // unless the party just told us to pause.
    if (p.isPlaying() && (changed || !p.isBuffering())) {
      this.mark()
      p.pause()
    }
    const target = d > 0 ? Math.min(want, d) : want
    // Don't fight a seek that is still in progress; its "seeked" event will tell us where it landed.
    if (Math.abs(t - target) > 0.25 && (changed || (!p.isPlaying() && !p.isBuffering()))) {
      this.mark()
      this.seekTo(target)
    }
  }

  destroy() {
    if (this.dead) return
    this.dead = true
    clearInterval(this.timer)
    this.unsub()
    if (this.ad) this.party.setAd(false)
  }
}
