// The side panel and the mini window don't run the party themselves.
// They connect to the offscreen document and show what it sends.
import { useSyncExternalStore } from 'react'
import type { Media } from '../../src/lib/media'
import type { PartyLike, Perm, PlaylistItem, Reaction, Snapshot } from '../../src/sync/party'
import { NO_FLAGS, type Flags, type FromUi, type MiniMode, type Session, type ToUi } from './bridge'

/** Looks like a Party to the UI components, but every action is sent to the offscreen document. */
export class RemoteParty implements PartyLike {
  private snap: Snapshot | null = null
  private exp = 0
  private at = 0
  private subs = new Set<() => void>()
  private reactionSubs = new Set<(r: Reaction) => void>()

  constructor(private post: (m: FromUi) => void) {}

  set(snap: Snapshot | null, exp: number) {
    this.snap = snap
    this.exp = exp
    this.at = performance.now()
    this.subs.forEach((cb) => cb())
  }
  reaction(r: Reaction) {
    this.reactionSubs.forEach((cb) => cb(r))
  }

  subscribe = (cb: () => void) => {
    this.subs.add(cb)
    return () => {
      this.subs.delete(cb)
    }
  }
  getSnapshot = () => this.snap as Snapshot
  expected() {
    const s = this.snap?.state
    return s?.playing ? this.exp + ((performance.now() - this.at) / 1000) * s.rate : this.exp
  }
  chat(text: string, men?: string[]) {
    this.post({ t: 'chat', text, men })
  }
  addToPlaylist(media: Media, start?: number, title?: string): PlaylistItem | null {
    this.post({ t: 'pl-add', media, start, title })
    return null
  }
  removeFromPlaylist(id: string): boolean {
    this.post({ t: 'pl-del', id })
    return true
  }
  movePlaylistItem(id: string, toIndex: number): boolean {
    this.post({ t: 'pl-move', id, toIndex })
    return true
  }
  playFromPlaylist(id: string): boolean {
    this.post({ t: 'pl-play', id })
    return true
  }
  playNext(): boolean {
    this.post({ t: 'pl-next' })
    return true
  }
  setAllow(perm: Perm, on: boolean) {
    this.post({ t: 'allow', perm, on })
  }
  setDeny(id: string, perm: Perm, denied: boolean) {
    this.post({ t: 'deny', id, perm, denied })
  }
  kick(id: string, ban: boolean) {
    this.post({ t: 'kick', id, ban })
  }
  unbanAll() {
    this.post({ t: 'unban' })
  }
  react(e: string) {
    this.post({ t: 'react', e })
  }
  setName(name: string) {
    this.post({ t: 'name', name })
  }
  onReaction(cb: (r: Reaction) => void) {
    this.reactionSubs.add(cb)
    return () => {
      this.reactionSubs.delete(cb)
    }
  }
}

export type LinkState = { ready: boolean; session: Session | null; flags: Flags; mini: MiniMode }

export async function offscreenExists(): Promise<boolean> {
  const ctx = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] })
  return ctx.length > 0
}

export async function ensureOffscreen() {
  if (await offscreenExists()) return
  try {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: [chrome.offscreen.Reason.WEB_RTC],
      justification: 'Keeps the watch party connected while the side panel is closed.',
    })
  } catch {
    /* created by another view in the meantime */
  }
}

/** One connection to the offscreen document. */
export class Link {
  readonly party = new RemoteParty((m) => this.post(m))
  private port: chrome.runtime.Port | null = null
  private state: LinkState = { ready: false, session: null, flags: NO_FLAGS, mini: 'bubble' }
  private subs = new Set<() => void>()

  constructor(private name: string) {}

  /** Connect if a party host exists (or create one). Resolves once the host said hello. */
  async open(create = false): Promise<boolean> {
    if (this.port) return true
    if (create) await ensureOffscreen()
    else if (!(await offscreenExists())) {
      this.update({ ready: true, session: null })
      return false
    }
    return new Promise((resolve) => {
      const port = chrome.runtime.connect({ name: this.name })
      this.port = port
      let greeted = false
      port.onMessage.addListener((m: ToUi) => {
        if (m.t === 'hello' && !greeted) {
          greeted = true
          resolve(true)
        }
        this.onMessage(m)
      })
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError
        if (this.port === port) this.port = null
        this.party.set(null, 0)
        this.update({ ready: true, session: null })
        if (!greeted) resolve(false)
      })
    })
  }

  post(m: FromUi) {
    try {
      this.port?.postMessage(m)
    } catch {
      /* host is gone */
    }
  }

  private onMessage(m: ToUi) {
    switch (m.t) {
      case 'hello':
        this.party.set(m.snap, m.exp)
        return this.update({ ready: true, session: m.session, flags: m.flags, mini: m.mini })
      case 'snap':
        return this.party.set(m.snap, m.exp)
      case 'flags':
        return this.update({ flags: m.flags })
      case 'mini':
        return this.update({ mini: m.mode })
      case 're':
        return this.party.reaction(m.r)
      case 'ended':
        this.party.set(null, 0)
        return this.update({ session: null })
    }
  }

  private update(patch: Partial<LinkState>) {
    this.state = { ...this.state, ...patch }
    this.subs.forEach((cb) => cb())
  }

  subscribe = (cb: () => void) => {
    this.subs.add(cb)
    return () => {
      this.subs.delete(cb)
    }
  }
  getState = () => this.state
}

export function useLink(link: Link): LinkState {
  return useSyncExternalStore(link.subscribe, link.getState)
}

/** End the party: tell the host, then let the background close it. */
export function endParty(link: Link) {
  link.post({ t: 'leave' })
  chrome.runtime.sendMessage({ t: 'cueup:end' }).catch(() => {})
}
