// The side panel and the mini window don't run the party themselves.
// They connect to the offscreen document and show what it sends.
import { useSyncExternalStore } from 'react'
import type { Media } from '../../src/lib/media'
import type { PartyLike, Perm, PlaylistItem, Reaction, Snapshot } from '../../src/sync/party'
import { NO_FLAGS, type Flags, type FromUi, type MiniMode, type Session, type ToUi, type ToWorker } from './bridge'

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
    return s?.playing && !this.snap?.held ? this.exp + ((performance.now() - this.at) / 1000) * s.rate : this.exp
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
  dontWait(): boolean {
    this.post({ t: 'go-on' })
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

export type LinkState = {
  ready: boolean
  session: Session | null
  flags: Flags
  mini: MiniMode
  /** How many messages were read, here or in the other window. Compare with `snap.heard`. */
  read: number
}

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
  private state: LinkState = { ready: false, session: null, flags: NO_FLAGS, mini: 'bubble', read: 0 }
  private subs = new Set<() => void>()
  /** What's written but not sent. */
  draft = ''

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

  saveDraft = (text: string) => {
    this.draft = text
    this.post({ t: 'draft', text })
  }
  /** Everything that has arrived so far is read. */
  markRead(heard: number) {
    if (heard > this.state.read) this.post({ t: 'read', n: heard })
  }

  private onMessage(m: ToUi) {
    switch (m.t) {
      case 'hello':
        this.party.set(m.snap, m.exp)
        this.draft = m.draft
        return this.update({ ready: true, session: m.session, flags: m.flags, mini: m.mini, read: m.read })
      case 'session':
        return this.update({ session: m.session })
      case 'read':
        return this.update({ read: m.n })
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

const worker = (m: ToWorker) => chrome.runtime.sendMessage(m).catch(() => {})

/** End the party: tell the host, then let the background close it. */
export function endParty(link: Link) {
  link.post({ t: 'leave' })
  void worker({ t: 'cueup:end' })
}

/** Let us into these websites. Has to be called right in a click. */
export const askAccess = (origins: string[]) =>
  chrome.permissions.request({ origins: [...new Set(origins)].map((o) => o + '/*') }).catch(() => false)

/** Which of these websites may we not touch yet? */
export async function lacking(origins: string[]): Promise<string[]> {
  const has = await Promise.all(origins.map((o) => chrome.permissions.contains({ origins: [o + '/*'] }).catch(() => true)))
  return origins.filter((_, i) => !has[i])
}

/** Put the content script into the party's tab again. */
export const injectAgain = (tabId: number) => worker({ t: 'cueup:inject', tabId })
