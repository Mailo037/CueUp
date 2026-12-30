// The offscreen document: a hidden page of the extension that stays alive while a party runs.
// It holds the party connection and drives the video, so the side panel can be closed.
import { deviceId } from '../../src/lib/device'
import { becomeHost, hostIdentity, hostTrust } from '../../src/lib/hostkey'
import type { Media } from '../../src/lib/media'
import { SyncController } from '../../src/player/controller'
import { Party, type Snapshot } from '../../src/sync/party'
import { openTransport } from '../../src/sync/transport'
import {
  MINI_PORT,
  NO_FLAGS,
  PANEL_PORT,
  VIDEO_PORT,
  type Flags,
  type FromUi,
  type FromWorker,
  type MiniMode,
  type Session,
  type ToUi,
  type VideoState,
} from './bridge'
import { compare, hostOf, pageMedia, shows } from './page'
import { Tab } from './tab'

type Port = chrome.runtime.Port

/** How long the others in a party have to tell us what is on, before our own video counts. */
const LISTEN_MS = 3000
/** The address may follow a bit later than the video. */
const ADDRESS_MS = 5000
/** Pages often move on by themselves a moment after the first one. Don't shout right away. */
const AWAY_MS = 2500
/** The others tell the length of their film every few seconds. */
const UNSURE_MS = 9000
/** Longer than this is no ad. */
const AD_MAX = 120
/** So long does the page have to find out that its clip is an ad. */
const SHORT_MS = 2000

let session: Session | null = null
let party: Party | null = null
let ctl: SyncController | null = null
let unsub: (() => void)[] = []
let flags: Flags = { ...NO_FLAGS }
let mini: MiniMode = 'bubble'
let read = 0
let draft = ''
const uis = new Map<Port, { kind: 'panel' | 'mini'; windowId?: number }>()
const waiting = new Set<Port>()

/** The film we last saw in the tab. `ours`: it was what the party watched. */
let last: { url: string; gen: number; length: number; at: number; ours: boolean } | null = null
let movedAt: number | null = null
let awayAt: number | null = null
let liveAt: number | null = null
let unsureAt: number | null = null
let shortAt: number | null = null
/** Our own video and the party's state have found each other. Until then neither touches the other. */
let joined = false
/** This address counts as what the party watches, because you said so or the site renamed it. */
let accepted: { media: string; url: string } | null = null

/** How long the film in the tab was when the party started to steer it. */
let boundLength = 0

const tab = new Tab(
  () => review(),
  (time, paused) => {
    // What came before the film was an ad, and the party took it for the film. If we only came in
    // with the film itself, the party knows better where it is.
    if (!ctl || !party || Math.abs(boundLength - (tab.film?.duration ?? 0)) <= 2) return
    if (paused) party.pause(time)
    else party.play(time)
  },
)

const send = (port: Port, m: ToUi) => {
  try {
    port.postMessage(m)
  } catch {
    /* that side is gone */
  }
}
const toUis = (m: ToUi) => uis.forEach((_, p) => send(p, m))
const hello = (): ToUi => ({
  t: 'hello',
  session,
  snap: party?.getSnapshot() ?? null,
  exp: party?.expected() ?? 0,
  flags,
  mini,
  read,
  draft,
})

function setFlags(patch: Partial<Flags>) {
  const next = { ...flags, ...patch }
  if (JSON.stringify(next) === JSON.stringify(flags)) return
  flags = next
  toUis({ t: 'flags', flags })
}

/** The floating window shows when you asked for it, or as a small bubble while no side panel is open. */
function pushMini() {
  if (!session) return
  const w = session.windowId
  const panels = [...uis.values()].some((u) => u.kind === 'panel' && (u.windowId === undefined || u.windowId === w))
  tab.showMini({ t: 'mini', show: mini === 'open' || (mini === 'bubble' && !panels), mode: mini })
}

// ---------------------------------------------------------------- the film and the party

const keyOf = (m: Media) => (m.kind === 'local' ? m.id : m.url)

/** Does the page show what the party watches? Null: the address alone doesn't tell, and we don't know more yet. */
function fits(url: string): boolean | null {
  const media = party?.state.media ?? null
  if (!party || !media) return false
  if (accepted?.media === keyOf(media) && compare(accepted.url, url) !== 'other') return true
  const match = shows(url, media)
  if (match !== 'maybe') return match === 'same'
  // Then the length of the film has to tell.
  const mine = tab.film?.duration ?? 0
  if (mine && party.duration) return Math.abs(mine - party.duration) <= 2
  unsureAt ??= performance.now()
  if (performance.now() - unsureAt < UNSURE_MS) return null
  // Nobody could say. Only something live has no length at all.
  return !mine
}

function bind() {
  if (ctl || !party) return
  ctl = new SyncController(party, tab.player, { tolerance: 0.6, onBlocked: (b) => setFlags({ blocked: b }) })
  boundLength = tab.film?.duration ?? 0
  tab.player.announce()
  if (last) last.ours = true
}

/** `forget`: the party moved on, so what happens in this tab is no longer its business. */
function unbind(forget = false) {
  if (forget && last) last.ours = false
  if (!ctl) return
  ctl.destroy()
  ctl = null
  setFlags({ blocked: false })
}

/** The next episode: everyone gets the new address. Without the right to, the party says no. */
function takeAlong(f: VideoState) {
  if (!party) return
  party.setMedia(pageMedia(tab.url, party.state.media), f.time, !f.paused, f.duration)
}

/** Which film is on in the tab, and is it still the one from before? False: wait a bit. */
function settle(f: VideoState): boolean {
  const now = performance.now()
  const url = tab.url
  if (!last) {
    last = { url, gen: f.gen, length: f.duration, at: now, ours: false }
    return true
  }
  const match = compare(last.url, url)
  if (f.gen === last.gen) {
    const moved = match === 'other' || (match === 'maybe' && now - last.at < ADDRESS_MS)
    if (f.duration) last.length = f.duration
    if (!moved) {
      last.url = url
      movedAt = null
      return true
    }
    movedAt ??= now
    if (now - last.at < ADDRESS_MS && last.ours && f.main) {
      // The new film was there first, now its address.
      last = { ...last, url, at: -Infinity }
      takeAlong(f)
    } else if (now - movedAt > ADDRESS_MS) {
      // Same film, the site only calls it something else now.
      const media = party?.state.media
      if (last.ours && media) accepted = { media: keyOf(media), url }
      last.url = url
    } else return true
    movedAt = null
    return true
  }
  const otherLength = !!last.length && !!f.duration && Math.abs(last.length - f.duration) > 2
  const moved = match === 'other' || (match === 'maybe' && otherLength)
  // A trailer on the start page is not the next episode.
  if (moved && last.ours && !f.main) return false
  const was = last
  last = { url, gen: f.gen, length: f.duration, at: now, ours: was.ours }
  movedAt = null
  if (!was.ours) return true
  if (moved) takeAlong(f)
  else if (otherLength) {
    if (f.paused) party?.pause(f.time)
    else party?.play(f.time)
  }
  return true
}

/** Joining: take what the party has. Starting one: our own video, from where it is right now. */
function join(f: VideoState, snap: Snapshot): boolean {
  if (joined) return true
  if (!party || !session) return false
  const st = party.state
  const untouched = st.rev === 0 || (st.rev === 1 && st.by === party.selfId)
  if (!session.create && untouched) {
    if (snap.status === 'connecting') return false
    if (snap.status === 'live') {
      liveAt ??= performance.now()
      if (performance.now() - liveAt < LISTEN_MS) return false
    }
  }
  if (untouched) {
    if (!f.ready || tab.ad) return false
    if (shows(tab.url, st.media) === 'same' && (f.time > 1 || !f.paused)) {
      if (f.paused) party.seek(f.time)
      else party.play(f.time)
    }
  }
  joined = true
  return true
}

/** What the party watched when we last looked. */
let watched = ''
let busy = false
/** Look at the tab and the party again: do they belong together? Called whenever either changes. */
function review() {
  if (busy) return
  busy = true
  try {
    look()
  } finally {
    busy = false
  }
}

function look() {
  if (!session) return
  if (tab.connected) setFlags({ noAccess: null, tabGone: false })
  if (tab.url && tab.url !== session.url) {
    session = { ...session, url: tab.url, host: hostOf(tab.url) }
    toUis({ t: 'session', session })
  }
  const f = tab.film
  // A teaser next to an embedded player is not the film. Ads come in frames as well, those don't count.
  setFlags({ hasVideo: !!f, frames: tab.ad || f?.main ? [] : tab.outside })
  if (!party) return
  const snap = party.getSnapshot()
  if (snap.removed) {
    // Your own video is yours again.
    unbind(true)
    return setFlags({ away: false })
  }
  const { media } = party.state
  tab.setLength(tab.url && shows(tab.url, media) === 'same' ? party.duration : 0)
  // Without a film nobody gets steered, but we remember what was on. The next episode may be loading.
  if (!f) {
    unbind()
    awayAt = null
    const told = joined || (party.state.rev > 0 && party.state.by !== party.selfId)
    return setFlags({ away: !!tab.url && told && !last?.ours && shows(tab.url, media) === 'other' })
  }
  // A short clip where the others watch a long film: an ad before it. The page looks again now that it knows.
  const { duration } = party
  const short = !tab.ad && f.duration > 0 && f.duration <= AD_MAX && duration >= f.duration * 2 && shows(tab.url, media) === 'same'
  shortAt = short ? (shortAt ?? performance.now()) : null
  if (shortAt !== null && performance.now() - shortAt < SHORT_MS) return unbind()
  if (!join(f, snap)) return unbind()
  const now = media ? keyOf(media) : ''
  if (last?.ours && now !== watched && fits(last.url) !== true) unbind(true)
  watched = now
  const known = f.ready && !tab.ad ? settle(f) : !!last && compare(last.url, tab.url) !== 'other'
  const ok = (known || !last?.ours) && fits(known && last ? last.url : tab.url)
  if (ok !== null) unsureAt = null
  if (ok) {
    bind()
    awayAt = null
    return setFlags({ away: false })
  }
  unbind(known)
  if (ok === null) return
  awayAt ??= performance.now()
  setFlags({ away: !!media && performance.now() - awayAt > AWAY_MS })
}

// ---------------------------------------------------------------- start and end

async function start(s: Session) {
  if (party || session) end(false)
  session = s
  flags = { ...NO_FLAGS }
  mini = 'bubble'
  read = 0
  draft = ''
  last = null
  accepted = null
  movedAt = awayAt = liveAt = unsureAt = null
  joined = false
  for (const p of waiting) if (p.sender?.tab?.id === s.tabId) attach(p)
  toUis(hello())
  try {
    if (s.create) await becomeHost(s.code)
    const identity = await hostIdentity(s.code)
    const tr = await openTransport(s.code)
    if (session?.code !== s.code || session.me !== s.me) return tr.leave()
    const p = new Party(tr, {
      name: s.me.name,
      color: s.me.color,
      media: pageMedia(s.url),
      device: deviceId(),
      room: s.code,
      host: identity,
      trust: hostTrust(s.code, s.fp ?? null),
      started: s.create,
    })
    party = p
    unsub = [
      p.subscribe(() => {
        toUis({ t: 'snap', snap: p.getSnapshot(), exp: p.expected() })
        review()
      }),
      p.onReaction((r) => toUis({ t: 're', r })),
    ]
    toUis(hello())
    review()
  } catch {
    setFlags({ failed: true })
  }
}

function end(notify = true) {
  unbind()
  unsub.forEach((u) => u())
  unsub = []
  party?.leave()
  party = null
  session = null
  tab.release()
  if (notify) toUis({ t: 'ended' })
}

function attach(port: Port) {
  waiting.delete(port)
  tab.add(port)
  pushMini()
}

/** Carry on in another tab. */
function moveTo(m: Extract<FromUi, { t: 'tab' }>) {
  if (!session) return
  unbind()
  session = { ...session, tabId: m.tabId, windowId: m.windowId }
  tab.release()
  // Going somewhere else with the tab was no wish to take the others along.
  last = null
  movedAt = awayAt = unsureAt = null
  setFlags({ tabGone: false, noAccess: null, hasVideo: false, frames: [] })
  toUis({ t: 'session', session })
}

function onUi(port: Port, m: FromUi) {
  switch (m?.t) {
    case 'start':
      return void start(m.session)
    case 'leave':
      return end()
    case 'tab':
      return moveTo(m)
    case 'here': {
      const media = party?.state.media
      if (media && tab.url) accepted = { media: keyOf(media), url: tab.url }
      last = null
      movedAt = null
      return review()
    }
    case 'chat':
      return party?.chat(m.text, m.men)
    case 'read':
      if (m.n <= read) return
      read = m.n
      return toUis({ t: 'read', n: read })
    case 'draft':
      draft = m.text
      return
    case 'go-on':
      return void party?.dontWait()
    case 'allow':
      return party?.setAllow(m.perm, m.on)
    case 'deny':
      return party?.setDeny(m.id, m.perm, m.denied)
    case 'kick':
      return party?.kick(m.id, m.ban)
    case 'unban':
      return party?.unbanAll()
    case 'react':
      return party?.react(m.e)
    case 'name':
      if (session) session.me.name = m.name
      return party?.setName(m.name)
    case 'pl-add':
      return void party?.addToPlaylist(m.media, m.start, m.title)
    case 'pl-del':
      return void party?.removeFromPlaylist(m.id)
    case 'pl-move':
      return void party?.movePlaylistItem(m.id, m.toIndex)
    case 'pl-play':
      return void party?.playFromPlaylist(m.id)
    case 'pl-next':
      return void party?.playNext()
    case 'mini':
      mini = m.mode
      toUis({ t: 'mini', mode: mini })
      return pushMini()
    case 'panel': {
      const u = uis.get(port)
      if (u) u.windowId = m.windowId
      return pushMini()
    }
  }
}

chrome.runtime.onConnect.addListener((port) => {
  const tabId = port.sender?.tab?.id
  if (port.name === PANEL_PORT || port.name === MINI_PORT) {
    // Any page could put mini.html into a frame. It only works in the party's own tab.
    if (port.name === MINI_PORT && tabId !== undefined && tabId !== session?.tabId) return port.disconnect()
    uis.set(port, { kind: port.name === PANEL_PORT ? 'panel' : 'mini' })
    port.onMessage.addListener((m: FromUi) => onUi(port, m))
    port.onDisconnect.addListener(() => {
      uis.delete(port)
      pushMini()
    })
    send(port, hello())
    pushMini()
  } else if (port.name === VIDEO_PORT) {
    if (session) {
      if (tabId === session.tabId) attach(port)
      else port.disconnect()
      return
    }
    // The page can be faster than the start message. Hold it for a moment.
    waiting.add(port)
    port.onDisconnect.addListener(() => waiting.delete(port))
    setTimeout(() => {
      if (waiting.delete(port)) port.disconnect()
    }, 5000)
  }
})

chrome.runtime.onMessage.addListener((m: FromWorker) => {
  if (!session || m?.tabId !== session.tabId) return
  if (m.t === 'cueup:tab-gone') {
    unbind()
    setFlags({ tabGone: true, hasVideo: false, noAccess: null, frames: [] })
  } else if (m.t === 'cueup:tab-moved') {
    session = { ...session, windowId: m.windowId }
    toUis({ t: 'session', session })
    pushMini()
  } else if (m.t === 'cueup:locked' && !tab.connected) setFlags({ noAccess: m.origin, hasVideo: false })
})
