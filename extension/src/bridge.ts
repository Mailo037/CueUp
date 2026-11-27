// How the parts of the extension talk to each other.
//
//   content script (in the page)  ──VIDEO_PORT──▶  offscreen document (runs the party)
//   side panel                    ──PANEL_PORT──▶  offscreen document
//   mini window (iframe on page)  ──MINI_PORT───▶  offscreen document
//
// The party lives in the offscreen document, so it keeps going when the side panel is closed.
import type { Media } from '../../src/lib/media'
import type { Perm, Reaction, Snapshot } from '../../src/sync/party'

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
}

export type Flags = { hasVideo: boolean; blocked: boolean; tabGone: boolean; failed: boolean }
export const NO_FLAGS: Flags = { hasVideo: true, blocked: false, tabGone: false, failed: false }

/** open: the floating card. bubble: a small round button. off: nothing on the page. */
export type MiniMode = 'open' | 'bubble' | 'off'

// ---- page video <-> offscreen

export type VideoState = {
  t: 'state'
  ready: boolean
  time: number
  duration: number
  paused: boolean
  rate: number
  buffering: boolean
}

export type ToPanel =
  | VideoState
  | { t: 'evt'; type: 'play' | 'pause' | 'seek' | 'rate' | 'ended'; time: number; rate: number }
  | { t: 'res'; id: number; ok: boolean }

export type ToContent =
  | { t: 'cmd'; id: number; c: 'play' | 'pause' | 'seek' | 'rate'; v?: number }
  | { t: 'mini'; show: boolean; mode: MiniMode }
  | { t: 'end' }

// ---- side panel / mini window <-> offscreen

export type ToUi =
  | { t: 'hello'; session: Session | null; snap: Snapshot | null; exp: number; flags: Flags; mini: MiniMode }
  | { t: 'snap'; snap: Snapshot; exp: number }
  | { t: 'flags'; flags: Flags }
  | { t: 'mini'; mode: MiniMode }
  | { t: 're'; r: Reaction }
  | { t: 'ended' }

export type FromUi =
  | { t: 'start'; session: Session }
  | { t: 'leave' }
  | { t: 'chat'; text: string; men?: string[] }
  | { t: 'allow'; perm: Perm; on: boolean }
  | { t: 'deny'; id: string; perm: Perm; denied: boolean }
  | { t: 'kick'; id: string; ban: boolean }
  | { t: 'unban' }
  | { t: 'react'; e: string }
  | { t: 'name'; name: string }
  | { t: 'pl-add'; media: Media; start?: number; title?: string }
  | { t: 'pl-del'; id: string }
  | { t: 'pl-move'; id: string; toIndex: number }
  | { t: 'pl-play'; id: string }
  | { t: 'pl-next' }
  | { t: 'mini'; mode: MiniMode }
  | { t: 'panel'; windowId: number }
