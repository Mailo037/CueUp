// Peer-to-peer transport. Browsers find each other through public Nostr relays
// (handled by Trystero) and then talk directly over encrypted WebRTC.
// No server of our own is needed, which is why this runs on plain static hosting.
import { joinRoom } from 'trystero'
import { randomId } from '../lib/code'
import { Listeners, type Transport } from './transport'

const APP_ID = 'cueup.app/v1'

function turnConfig() {
  const urls = import.meta.env.VITE_TURN_URLS as string | undefined
  if (!urls) return undefined
  return [
    {
      urls: urls.split(',').map((s) => s.trim()),
      username: import.meta.env.VITE_TURN_USERNAME as string | undefined,
      credential: import.meta.env.VITE_TURN_CREDENTIAL as string | undefined,
    },
  ]
}

export async function p2pTransport(room: string): Promise<Transport> {
  const r = joinRoom({ appId: APP_ID, identity: 'none', turnConfig: turnConfig() }, room)
  const action = r.makeAction<string>('m')
  const events = new Listeners()

  let selfId = 'p-' + randomId(8)
  try {
    selfId = (await r.getSelf()).peerId
  } catch {
    /* keep the random id */
  }

  r.onPeerJoin(({ peerId }) => events.emit('join', peerId))
  r.onPeerLeave(({ peerId }) => events.emit('leave', peerId))
  action.onMessage((data, { peerId }) => {
    try {
      events.emit('message', JSON.parse(data), peerId)
    } catch {
      /* drop junk */
    }
  })

  return {
    selfId,
    send(data, to) {
      action.send(JSON.stringify(data), to ? { target: to } : undefined).catch(() => {})
    },
    on: (event, cb) => events.on(event, cb),
    ping: (peerId) => r.ping(peerId),
    leave() {
      r.leave().catch(() => {})
    },
  }
}
