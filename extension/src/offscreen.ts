// The offscreen document: a hidden page of the extension that stays alive while a party runs.
// It holds the party connection and drives the video, so the side panel can be closed.
import { SyncController } from '../../src/player/controller'
import { Party } from '../../src/sync/party'
import { openTransport } from '../../src/sync/transport'
import { deviceId } from '../../src/lib/device'
import { becomeHost, hostIdentity, hostTrust } from '../../src/lib/hostkey'
import {
  MINI_PORT,
  NO_FLAGS,
  PANEL_PORT,
  VIDEO_PORT,
  type Flags,
  type FromUi,
  type MiniMode,
  type Session,
  type ToContent,
  type ToUi,
} from './bridge'
import { PortPlayer } from './portPlayer'

type Port = chrome.runtime.Port

let session: Session | null = null
let party: Party | null = null
let unsub: (() => void)[] = []
let flags: Flags = { ...NO_FLAGS }
let mini: MiniMode = 'bubble'
const uis = new Map<Port, { kind: 'panel' | 'mini'; windowId?: number }>()
const waiting = new Set<Port>()
let video: { port: Port; player: PortPlayer; ctl: SyncController | null } | null = null

const send = (port: Port, m: ToUi | ToContent) => {
  try {
    port.postMessage(m)
  } catch {
    /* that side is gone */
  }
}
const toUis = (m: ToUi) => uis.forEach((_, p) => send(p, m))
const hello = (): ToUi => ({ t: 'hello', session, snap: party?.getSnapshot() ?? null, exp: party?.expected() ?? 0, flags, mini })

function setFlags(patch: Partial<Flags>) {
  const next = { ...flags, ...patch }
  if (JSON.stringify(next) === JSON.stringify(flags)) return
  flags = next
  toUis({ t: 'flags', flags })
}

/** The floating window shows when you asked for it, or as a small bubble while no side panel is open. */
function pushMini() {
  if (!video || !session) return
  const panels = [...uis.values()].filter(
    (u) => u.kind === 'panel' && (u.windowId === undefined || u.windowId === session!.windowId),
  ).length
  send(video.port, { t: 'mini', show: mini === 'open' || (mini === 'bubble' && panels === 0), mode: mini })
}

function bindController() {
  if (!party || !video || video.ctl) return
  video.ctl = new SyncController(party, video.player, { tolerance: 0.6, onBlocked: (b) => setFlags({ blocked: b }) })
}

function attachVideo(port: Port) {
  waiting.delete(port)
  if (video) {
    video.ctl?.destroy()
    try {
      video.port.disconnect()
    } catch {
      /* already closed */
    }
  }
  const player = new PortPlayer(port)
  player.onPresence = (has) => setFlags({ hasVideo: has })
  video = { port, player, ctl: null }
  port.onDisconnect.addListener(() => {
    if (video?.port !== port) return
    video.ctl?.destroy()
    video = null
  })
  setFlags({ tabGone: false })
  bindController()
  pushMini()
}

async function start(s: Session) {
  if (party) end(false)
  session = s
  flags = { ...NO_FLAGS }
  mini = 'bubble'
  for (const p of waiting) if (p.sender?.tab?.id === s.tabId) attachVideo(p)
  toUis(hello())
  try {
    if (s.create) await becomeHost(s.code)
    const identity = await hostIdentity(s.code)
    const tr = await openTransport(s.code, 'p2p')
    if (session !== s) return tr.leave()
    const p = new Party(tr, {
      name: s.me.name,
      color: s.me.color,
      media: { kind: 'page', url: s.url, host: s.host },
      device: deviceId(),
      room: s.code,
      host: identity,
      trust: hostTrust(s.code, null),
    })
    party = p
    unsub = [p.subscribe(() => toUis({ t: 'snap', snap: p.getSnapshot(), exp: p.expected() })), p.onReaction((r) => toUis({ t: 're', r }))]
    toUis(hello())
    bindController()
  } catch {
    setFlags({ failed: true })
  }
}

function end(notify = true) {
  unsub.forEach((u) => u())
  unsub = []
  party?.leave()
  party = null
  if (video) {
    send(video.port, { t: 'end' })
    video.ctl?.destroy()
    video = null
  }
  session = null
  if (notify) toUis({ t: 'ended' })
}

function onUi(port: Port, m: FromUi) {
  switch (m?.t) {
    case 'start':
      return void start(m.session)
    case 'leave':
      return end()
    case 'chat':
      return party?.chat(m.text, m.men)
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
      if (session) session = { ...session, me: { ...session.me, name: m.name } }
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
  if (port.name === PANEL_PORT || port.name === MINI_PORT) {
    uis.set(port, { kind: port.name === PANEL_PORT ? 'panel' : 'mini' })
    port.onMessage.addListener((m: FromUi) => onUi(port, m))
    port.onDisconnect.addListener(() => {
      uis.delete(port)
      pushMini()
    })
    send(port, hello())
    pushMini()
  } else if (port.name === VIDEO_PORT) {
    const tabId = port.sender?.tab?.id
    if (!session) {
      // The page can be faster than the start message. Hold it for a moment.
      waiting.add(port)
      port.onDisconnect.addListener(() => waiting.delete(port))
      setTimeout(() => {
        if (waiting.delete(port)) port.disconnect()
      }, 5000)
    } else if (tabId === session.tabId) attachVideo(port)
    else port.disconnect()
  }
})

chrome.runtime.onMessage.addListener((m: { t?: string; tabId?: number }) => {
  if (m?.t === 'cueup:tab-gone' && session && m.tabId === session.tabId) setFlags({ tabGone: true, hasVideo: false })
})
