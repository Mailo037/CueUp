export type PlayerEvent =
  | { type: 'ready' }
  | { type: 'play' }
  /** `byPage`: nobody touched anything, so the page may just make room for an ad. */
  | { type: 'pause'; byPage?: boolean }
  | { type: 'seek'; time: number }
  | { type: 'rate'; rate: number }
  | { type: 'ended' }
  /**
   * The player shows an ad instead of the video, or is done with it. `time`: where it cut in. At the
   * end: where the film goes on, if the ad was a part of it. `paused`: it ended with a pause.
   */
  | { type: 'ad'; on: boolean; time?: number; paused?: boolean }
  | { type: 'error'; code: PlayerError }

export type PlayerError = 'embed-blocked' | 'not-found' | 'load-failed'

/** One interface for every kind of player: YouTube, <video>, or a video on another page. */
export interface PlayerAdapter {
  readonly ready: boolean
  getTime(): number
  getDuration(): number
  /** True while playing or buffering on the way to playing. */
  isPlaying(): boolean
  isBuffering(): boolean
  /** Resolves false when the browser blocked playback (autoplay rules). */
  play(): Promise<boolean>
  pause(): void
  seek(t: number): void
  getRate(): number
  setRate(r: number): void
  on(cb: (e: PlayerEvent) => void): void
  /** Run pending checks now (e.g. spot a seek) so we never "correct" a jump the viewer just made. */
  sync?(): void
  destroy(): void
}

export class Emitter {
  private cbs: ((e: PlayerEvent) => void)[] = []
  on(cb: (e: PlayerEvent) => void) {
    this.cbs.push(cb)
  }
  emit(e: PlayerEvent) {
    for (const cb of this.cbs) cb(e)
  }
}
