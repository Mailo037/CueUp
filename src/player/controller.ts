// Connects one player to the party, in both directions:
// - things the viewer does in the player become party actions
// - the party state is applied to the player, and drift is corrected
//
// Echo protection: when we apply a remote "pause", the player fires its own pause event.
// Events that match the party state are ignored. Events that contradict it right after we
// sent the player a command are side effects (buffering, autoplay rules), not the viewer.
import type { Party } from '../sync/party'
import type { PlayerAdapter } from './types'

export interface ControllerOptions {
  /** Max drift before we jump, in seconds. YouTube seeks are slow, so it gets more room. */
  tolerance?: number
  onBlocked?: (blocked: boolean) => void
  onError?: (code: string) => void
  now?: () => number
}

const SEEK_NOTICE = 1.0
const GRACE_MS = 1500
const CORRECT_COOLDOWN_MS = 3000
/** A jump we asked for can take this long to finish (a file loading over the network). */
const OWN_SEEK_MS = 20_000

export class SyncController {
  private timer: ReturnType<typeof setInterval>
  private unsub: () => void
  private lastCorrection = -Infinity
  private cmdAt = -Infinity
  private appliedRev = -1
  /** Where we last told the player to jump, so its late "seeked" isn't taken for the viewer's. */
  private ownSeek: { t: number; at: number } | null = null
  private blocked = false
  private starting = false
  private busy = false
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
      const s = party.state
      const fresh = this.now() - this.cmdAt < GRACE_MS
      switch (e.type) {
        case 'ready':
          this.appliedRev = -1
          this.reconcile()
          return
        // When the host's rules don't allow an action, the party says no and the player goes back.
        case 'play':
          this.setBlocked(false)
          if (!s.playing && !fresh) {
            if (!party.play(player.getTime())) this.revert()
          } else this.reconcile()
          return
        case 'pause':
          if (s.playing && !fresh && !this.nearEnd(player.getTime()) && !party.pause(player.getTime())) this.revert()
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
        case 'error':
          opts.onError?.(e.code)
          return
      }
    })
    this.unsub = party.subscribe(() => this.reconcile())
    this.timer = setInterval(() => this.reconcile(), 1000)
  }

  /** Put the player back to the party state right away. */
  private revert() {
    this.appliedRev = -1
    this.lastCorrection = -Infinity
    this.reconcile()
  }

  private nearEnd(t: number) {
    const d = this.player.getDuration()
    return d > 0 && t >= d - 0.4
  }

  private setBlocked(b: boolean) {
    if (b === this.blocked) return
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

  reconcile() {
    if (this.busy) return
    this.busy = true
    try {
      this.apply()
    } finally {
      this.busy = false
    }
  }

  private apply() {
    const p = this.player
    if (!p.ready || !this.party.state.media) return
    // A seek the viewer just made updates the party first, then we compare against that.
    p.sync?.()
    const s = this.party.state
    const changed = s.rev !== this.appliedRev
    this.appliedRev = s.rev
    const want = this.party.expected()
    const t = p.getTime()

    if (Math.abs(p.getRate() - s.rate) > 0.01) {
      this.mark()
      p.setRate(s.rate)
    }

    if (s.playing && !this.nearEnd(want)) {
      if (!p.isPlaying()) {
        if (this.blocked || this.starting) return
        this.mark()
        if (Math.abs(t - want) > 0.3) this.seekTo(want)
        this.starting = true
        p.play().then((ok) => {
          this.starting = false
          this.setBlocked(!ok)
        })
        return
      }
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
    const d = p.getDuration()
    const target = d > 0 ? Math.min(s.position, d) : s.position
    // Don't fight a seek that is still in progress; its "seeked" event will tell us where it landed.
    if (Math.abs(t - target) > 0.25 && (changed || (!p.isPlaying() && !p.isBuffering()))) {
      this.mark()
      this.seekTo(target)
    }
  }

  destroy() {
    clearInterval(this.timer)
    this.unsub()
  }
}
