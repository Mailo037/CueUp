// How the parts of the extension talk to each other.
//
//   content script (in every frame)  ──VIDEO_PORT──▶  offscreen document (runs the party)
//   side panel                       ──PANEL_PORT──▶  offscreen document
//   mini window (iframe on page)     ──MINI_PORT───▶  offscreen document
//
// The party lives in the offscreen document, so it keeps going when the side panel is closed.
// Only the background worker may put scripts into pages, so the others ask it to (ToWorker).
import type { Media } from '../../src/lib/media'
import type { Perm, Reaction, Snapshot } from '../../src/sync/party'
import type { FilmEvent } from './film'

export const VIDEO_PORT = 'cueup-video'
export const PANEL_PORT = 'cueup-panel'
export const MINI_PORT = 'cueup-mini'

export type Session = {
  code: string
  tabId: number
  windowId: number
  url: string
  host: string
  me: { name: string; color: string }
  /** You started this party, so this browser is its host. */
  create?: boolean
  /** The host's key id from the link, so nobody else can pose as the host. */
  fp?: string | null
}

export type Flags = {
  hasVideo: boolean
  blocked: boolean
  tabGone: boolean
  failed: boolean
  /** The website we may not touch (anymore). */
  noAccess: string | null
  /** Where big embedded players come from. We may need access to those too. */
  frames: string[]
  /** The party watches something other than this tab. */
  away: boolean
}
export const NO_FLAGS: Flags = { hasVideo: true, blocked: false, tabGone: false, failed: false, noAccess: null, frames: [], away: false }

/** open: the floating card. bubble: a small round button. off: nothing on the page. */
export type MiniMode = 'open' | 'bubble' | 'off'

// ---- page video <-> offscreen

export type VideoState = {
  t: 'state'
  ready: boolean
  /** Where the film is. While an ad runs: where it was cut off. */
  time: number
  duration: number
  paused: boolean
  rate: number
  buffering: boolean
  ad: boolean
  /** The last ad was a part of the film, so the film goes on where the ad ended. */
  through: boolean
  /** Another number means another film. */
  gen: number
  /** How much of the page the video fills. 0: no video here. */
  score: number
  /** Surely what people came for, no trailer or banner. */
  main: boolean
  /** Address of this frame. */
  url: string
  /** Where big embedded frames in here come from. */
  frames: string[]
}

export type ToPanel = VideoState | { t: 'evt'; type: FilmEvent; time: number; rate: number } | { t: 'res'; id: number; ok: boolean }

export type ToContent =
  | { t: 'cmd'; id: number; c: 'play' | 'pause' | 'seek' | 'rate'; v?: number }
  | { t: 'mini'; show: boolean; mode: MiniMode }
  /** How long the film is for the others. */
  | { t: 'length'; v: number }
  | { t: 'end' }

// ---- side panel / mini window <-> offscreen

export type ToUi =
  | { t: 'hello'; session: Session | null; snap: Snapshot | null; exp: number; flags: Flags; mini: MiniMode; read: number; draft: string }
  | { t: 'session'; session: Session }
  | { t: 'snap'; snap: Snapshot; exp: number }
  | { t: 'flags'; flags: Flags }
  | { t: 'mini'; mode: MiniMode }
  | { t: 'read'; n: number }
  | { t: 're'; r: Reaction }
  | { t: 'ended' }

export type FromUi =
  | { t: 'start'; session: Session }
  | { t: 'leave' }
  /** Carry on in another tab. */
  | { t: 'tab'; tabId: number; windowId: number; url: string }
  /** Take the video on this page, although the party has another address. */
  | { t: 'here' }
  | { t: 'chat'; text: string; men?: string[] }
  /** Everything up to this message is read. */
  | { t: 'read'; n: number }
  /** What's written but not sent, so it survives switching between panel and mini window. */
  | { t: 'draft'; text: string }
  | { t: 'allow'; perm: Perm; on: boolean }
  | { t: 'deny'; id: string; perm: Perm; denied: boolean }
  | { t: 'kick'; id: string; ban: boolean }
  | { t: 'unban' }
  | { t: 'react'; e: string }
  | { t: 'name'; name: string }
  | { t: 'go-on' }
  | { t: 'pl-add'; media: Media; start?: number; title?: string }
  | { t: 'pl-del'; id: string }
  | { t: 'pl-move'; id: string; toIndex: number }
  | { t: 'pl-play'; id: string }
  | { t: 'pl-next' }
  | { t: 'mini'; mode: MiniMode }
  | { t: 'panel'; windowId: number }

// ---- one-off messages (chrome.runtime.sendMessage)

/** To the background worker. */
export type ToWorker = { t: 'cueup:end' } | { t: 'cueup:inject'; tabId?: number }

/** From the background worker to the offscreen document. */
export type FromWorker =
  | { t: 'cueup:tab-gone'; tabId: number }
  | { t: 'cueup:tab-moved'; tabId: number; windowId: number }
  /** We were kept out of this website. */
  | { t: 'cueup:locked'; tabId: number; origin: string }
