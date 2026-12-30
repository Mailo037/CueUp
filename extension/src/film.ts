// Finds the film on a page and follows it: which <video> it is, when the page puts an ad in its
// place, and when something else plays instead (the next episode).
import { lookAround } from './adsigns'
import { FILM_AREA, area, findAll, overlap, parentOf, visible } from './dom'

/**
 * page-pause: nobody touched the page, so it may be the page itself, e.g. for an ad.
 * film: something else started, and the address of the page doesn't tell.
 */
export type FilmEvent = 'play' | 'pause' | 'page-pause' | 'seek' | 'rate' | 'ended' | 'film'

/** Longer than this is no single ad. */
const AD_MAX = 120
/** Without sound and shorter than this it may be a trailer. */
const TRAILER_MAX = 180
/** An ad ends for real when nothing points to it for this long. Between two ads there is a gap. */
const AD_GAP_MS = 900
/** A frame or label alone has to stay for a moment before it counts. */
const LABEL_MS = 1500
/** A label that is there while the film simply goes on means nothing. */
const LABEL_LIES_MS = 1000
/** A pause may be the page itself: taking the video away, or making room for an ad. */
const PAUSE_WAIT_MS = 250
/** Nobody touched the page before the pause: more likely the page itself. */
const UNTOUCHED_WAIT_MS = 800
const TOUCH_MS = 1000
/** After the address changed, the old video is on its way out. */
const LEAVING_MS = 3000
/** Another film without a new address: wait this long whether the address follows. */
const ADDRESS_MS = 2500

const TOUCHES = ['pointerdown', 'pointerup', 'keydown'] as const

const length = (v: HTMLVideoElement) => (v.duration > 0 ? v.duration : 0)
const same = (a: number, b: number, off = 2) => a === b || Math.abs(a - b) <= off

export class Film {
  video: HTMLVideoElement | null = null
  ad = false
  /** Goes up when something else plays. A film that only loads again keeps its number. */
  gen = Math.floor(Math.random() * 1e9)
  /** How long the film is. Infinity for live. 0: not known yet. */
  length = 0
  /** The same, from the others in the party. Tells a pre-roll from the film. */
  partyLength = 0
  /** Where the film is. During an ad: where it was cut off. */
  time = 0
  buffering = false
  /** The last ad was a part of the film: its clock ran on, and it goes on after the ad. */
  through = false

  /** Since when a source is loaded that we haven't judged yet. */
  private newAt: number | null = performance.now()
  private leftAt = -Infinity
  private pauseWait: ReturnType<typeof setTimeout> | null = null
  private detach = () => {}
  private adSeen = -Infinity
  /** A short clip took the film's place, and nothing else says it is an ad. Until when we believe it. */
  private swapUntil: number | null = null
  private labelSince: number | null = null
  private hiddenSince: number | null = null
  private lastTime = 0
  private movedAt = -Infinity
  /** The film ran with an ad frame on top, so that frame means nothing on this page. */
  private frameLies = false
  /** The same for a label, for example in a menu that comes up with the mouse. */
  private labelLies = false
  private labelRanAt: number | null = null
  /** Another source took the film's place during this ad. */
  private swapped = false
  /** The viewer or the party paused the film. What shows up now is there because of that. */
  private resting = false
  private signsAt = -Infinity
  private signs = { sure: false, label: false, frame: false, banner: false }
  private address = location.href
  private touchedAt = -Infinity
  /** The film was last started, or moved to another place. */
  private startedAt = -Infinity

  constructor(
    private emit: (type: FilmEvent, time: number) => void,
    private changed: () => void,
    /** Do two addresses show the same thing? */
    private samePage: (a: string, b: string) => boolean,
  ) {
    for (const n of TOUCHES) addEventListener(n, this.touch, { capture: true, passive: true })
  }

  /** Is there something to steer? */
  get ready() {
    return !!this.video && this.video.readyState >= 1 && this.newAt === null
  }
  get paused() {
    // A pause that isn't confirmed yet doesn't count.
    return this.video ? (this.video.paused && !this.pauseWait) || this.video.ended : true
  }
  /** How much of the page the film fills. The biggest one in the tab is the one people watch. */
  get score() {
    const v = this.video
    if (!v) return 0
    const shown = visible(v) ? area(v) : this.ad ? area(parentOf(v) ?? v) : 0
    return shown * (this.length > 0 || this.ad ? 2 : 1)
  }
  /** Is it what people came for? Start pages like to play big trailers without sound. */
  get main() {
    const v = this.video
    if (!v || !this.ready || this.ad || (v.muted && this.length <= TRAILER_MAX)) return false
    // Previews in the tiles of a start page have no sound either, and can be as long as the film.
    const big = innerWidth * innerHeight * 0.2
    return area(v) > (v.muted ? big : Math.min(big, FILM_AREA))
  }

  /** Look again. Call it a few times a second. */
  tick() {
    const now = performance.now()
    if (location.href !== this.address) {
      if (!this.samePage(location.href, this.address)) this.leftAt = now
      this.address = location.href
    }
    this.follow(now)
    const v = this.video
    if (!v) return
    if (v.currentTime !== this.lastTime) {
      if (!v.paused && !v.seeking) this.movedAt = now
      this.lastTime = v.currentTime
    }
    this.judge(now)
    if (!this.ad && this.newAt === null) this.time = v.currentTime
  }

  /** Before touching the player: is this really the film, right now? Pages can be faster than we look. */
  steerable() {
    this.signsAt = -Infinity
    this.tick()
    return this.ready && !this.ad
  }
  /** The party pauses the film. */
  rest() {
    // Stopped already: that was the page, perhaps for an ad.
    if (this.video && !this.video.paused) this.resting = true
  }

  /** The party says how long the film is. */
  setPartyLength(n: number) {
    this.partyLength = n
    // Far too short for what the others watch: what we took for the film is an ad before it.
    if (this.length > 0 && this.length <= AD_MAX && n >= this.length * 2) this.length = 0
    this.tick()
  }

  stop() {
    for (const n of TOUCHES) removeEventListener(n, this.touch, { capture: true })
    this.detach()
    this.video = null
  }

  // ---------------------------------------------------------------- which video

  /** Sites swap their <video> element (next episode, ads). Keep following the film. */
  private follow(now: number) {
    const cur = this.video
    if (cur && !cur.isConnected) {
      this.detach()
      this.video = null
    }
    const v = this.video
    const shown = v && visible(v) && area(v) > 0
    this.hiddenSince = shown || !v ? null : (this.hiddenSince ?? now)
    let best: HTMLVideoElement | null = null
    let bestArea = 0
    for (const x of findAll<HTMLVideoElement>('video')) {
      const size = visible(x) ? area(x) * (length(x) > 0 ? 2 : 1) : 0
      if (size > bestArea) {
        best = x
        bestArea = size
      }
    }
    if (!best || best === v) return
    if (!v) return this.attach(best)
    // Stay with the film while an ad plays in another element.
    if (this.isAdNextTo(v, best)) return
    const hidden = this.hiddenSince !== null && now - this.hiddenSince > 1000
    if (hidden || (area(best) > area(v) * 1.5 && length(best) > AD_MAX && !best.paused)) this.attach(best)
  }

  /** Is the other element an ad for this film? */
  private isAdNextTo(film: HTMLVideoElement, other: HTMLVideoElement): boolean {
    if (!other.isConnected || other.paused || other.ended || !visible(other)) return false
    const d = length(other)
    if (!this.length || !d || d > AD_MAX || d > this.length / 2) return false
    const place = visible(film) ? film : parentOf(film)
    return !place || !area(place) || overlap(place, other) > 0.5 || overlap(other, place) > 0.8
  }

  private attach(v: HTMLVideoElement) {
    this.detach()
    this.video = v
    this.newAt = performance.now()
    this.swapUntil = null
    this.hiddenSince = null
    this.swapped = true
    this.resting = false
    const start = () => (this.startedAt = performance.now())
    const tell = (type: FilmEvent) => () => {
      if (this.quiet()) return this.changed()
      this.time = v.currentTime
      this.emit(type, v.currentTime)
    }
    const on: [string, () => void][] = [
      ['play', () => (start(), (this.resting = false), this.dropPause(), tell('play')())],
      ['pause', () => this.onPause(v)],
      ['seeked', tell('seek')],
      ['ratechange', tell('rate')],
      ['ended', () => (this.dropPause(), tell('ended')())],
      ['emptied', () => this.onNewSource()],
      ['loadedmetadata', () => this.tick()],
      ['durationchange', () => this.tick()],
      ['seeking', () => (start(), this.changed())],
      ['waiting', () => (this.buffering = true)],
      ['playing', () => (this.buffering = false)],
      ['canplay', () => (this.buffering = false)],
    ]
    for (const [n, h] of on) v.addEventListener(n, h)
    this.detach = () => {
      for (const [n, h] of on) v.removeEventListener(n, h)
      this.dropPause()
      this.detach = () => {}
    }
    this.changed()
  }

  /** What the video does now is not the viewer. */
  private quiet() {
    if (this.newAt !== null || this.ad || performance.now() - this.leftAt < LEAVING_MS) return true
    // The page may have started an ad since we last looked.
    this.signsAt = -Infinity
    this.judge(performance.now())
    return this.ad
  }

  /** Did someone just click or press a key in here? */
  touched() {
    return performance.now() - this.touchedAt < TOUCH_MS
  }
  private touch = (e: Event) => {
    if (e.isTrusted) this.touchedAt = performance.now()
  }

  private onPause(v: HTMLVideoElement) {
    if (v.ended || this.newAt !== null || this.ad) return
    const at = v.currentTime
    // The click that started the film, or moved it, doesn't stop it as well. That is the page, for an ad.
    const byHand = this.touched() && this.touchedAt > this.startedAt
    if (byHand) this.resting = true
    this.dropPause()
    this.pauseWait = setTimeout(
      () => {
        this.pauseWait = null
        if (this.video === v && v.paused && v.isConnected && !this.quiet()) this.emit(byHand ? 'pause' : 'page-pause', at)
        this.changed()
      },
      byHand ? PAUSE_WAIT_MS : UNTOUCHED_WAIT_MS,
    )
  }
  private dropPause() {
    if (this.pauseWait) clearTimeout(this.pauseWait)
    this.pauseWait = null
  }

  private onNewSource() {
    this.dropPause()
    this.newAt = performance.now()
    // Every clip of a break counts for itself.
    this.swapUntil = null
    this.swapped = true
    this.buffering = false
    this.changed()
  }

  // ---------------------------------------------------------------- film or ad

  private judge(now: number) {
    const v = this.video
    if (!v) return
    const loaded = v.readyState >= 1
    const d = length(v)
    if (now - this.signsAt >= 450) {
      this.signsAt = now
      this.signs = lookAround(v)
    }
    if (this.isAd(v, d, loaded, now)) {
      this.adSeen = now
      if (!this.ad) {
        this.ad = true
        this.through = false
        this.swapped = this.newAt !== null
        this.dropPause()
        this.changed()
      }
      return
    }
    // Still between two ads, or the film is loading again. If it plays, there is no doubt.
    const back = loaded && this.length > 0 && same(d, this.length) && now - this.movedAt < 400
    if (this.ad && !loaded) return
    if (this.ad && !back && now - this.adSeen < AD_GAP_MS) return
    let news = this.ad
    if (this.newAt !== null) {
      if (!loaded || !this.welcome(v, d, now)) return
      this.newAt = null
      news = true
    }
    if (this.ad) {
      this.ad = false
      this.through = !this.swapped && v.currentTime > this.time + 1
      this.swapUntil = null
    }
    if (!this.length && d) {
      this.length = d
      news = true
    }
    if (news) {
      this.time = v.currentTime
      this.changed()
    }
  }

  /** A new source that is no ad. Is it the film, or something else? False: can't tell yet. */
  private welcome(v: HTMLVideoElement, d: number, now: number): boolean {
    const known = this.length
    const moved = now - this.leftAt < 60_000
    if (known && same(d, known, moved ? 0.2 : 2)) return true
    // The others are in this film already, so what came before was an ad. The party knows where to go on.
    if (!moved && this.partyLength && same(d, this.partyLength)) {
      this.length = d
      return true
    }
    if (known && !moved) {
      if (known <= AD_MAX && d >= known * 2) {
        // What came before was an ad after all. The film starts now, for everyone.
        this.length = d
        setTimeout(() => this.video === v && this.emit('film', v.currentTime))
        return true
      }
      if (now - (this.newAt ?? now) < ADDRESS_MS) return false
      this.length = d
      this.gen++
      return true
    }
    this.length = d
    this.partyLength = 0
    this.leftAt = -Infinity
    this.gen++
    return true
  }

  private isAd(v: HTMLVideoElement, d: number, loaded: boolean, now: number): boolean {
    const s = this.signs
    if (s.sure) return true
    const moving = now - this.movedAt < 700
    const known = this.length || this.partyLength

    // A short clip in the film's place, in the middle of the film.
    const short = loaded && d > 0 && d <= AD_MAX && known > 0 && d < known / 2
    if (short) {
      const over = this.length > 0 && Number.isFinite(this.length) && this.time > this.length - 10
      if (s.label || s.frame) return true
      this.swapUntil ??= over || now - this.leftAt < 60_000 ? -Infinity : now + (d + 15) * 1000
      // Paused or loading: it still has as long to go as its clock says.
      if (now < this.swapUntil && !v.ended) this.swapUntil = Math.max(this.swapUntil, now + (d - v.currentTime + 15) * 1000)
      if (now < this.swapUntil) return true
    } else if (loaded) this.swapUntil = null

    // An ad in an element of its own, while the film waits.
    if (!moving && this.length) for (const x of findAll<HTMLVideoElement>('video')) if (x !== v && this.isAdNextTo(v, x)) return true

    // Google's ad frame on top of a film that stands still.
    if (s.frame && moving && !v.paused && !short) this.frameLies = true
    if (s.frame && !this.frameLies && !this.resting && v.paused && !v.ended) return this.stays(now)

    // Only a label. Banners have one too, but then the film goes on. Some sites show an ad when you pause.
    const runs = moving && this.newAt === null && this.length > 0 && same(d, this.length)
    if (!s.label || !runs) this.labelRanAt = null
    else if (now - (this.labelRanAt ??= now) > LABEL_LIES_MS) this.labelLies = true
    if (s.label && !s.banner && !runs && !this.labelLies && !this.resting) return this.stays(now)
    this.labelSince = null
    return false
  }

  private stays(now: number): boolean {
    this.labelSince ??= now
    return now - this.labelSince >= LABEL_MS
  }
}
