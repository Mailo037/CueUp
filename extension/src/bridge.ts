// Messages between the content script (owns the page's <video>) and the side panel
// (runs the party). They travel over a chrome.runtime port named PORT_NAME.

export const PORT_NAME = 'cueup-video'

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

export type ToContent = { t: 'cmd'; id: number; c: 'play' | 'pause' | 'seek' | 'rate'; v?: number }
