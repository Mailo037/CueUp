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
  // Raw file pieces travel on their own channel, so chat and sync never wait behind them.
  const bytes = r.makeAction<{ id: string; b: number }, ArrayBuffer>('b', { kind: 'request' })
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
    async address(peerId) {
      const pc = r.getPeers()[peerId]?.connection
      if (!pc) return null
      const stats = await pc.getStats()
      let pairId: string | undefined
      stats.forEach((s) => {
        if (s.type === 'transport' && s.selectedCandidatePairId) pairId = s.selectedCandidatePairId
      })
      let remoteId: string | undefined
      stats.forEach((s) => {
        if (s.type === 'candidate-pair' && (pairId ? s.id === pairId : s.nominated && s.state === 'succeeded')) remoteId = s.remoteCandidateId
      })
      const remote = remoteId ? stats.get(remoteId) : undefined
      // Relayed connections only show the relay's address, and .local names hide the real one.
      if (!remote || remote.candidateType === 'relay') return null
      const addr: string | undefined = remote.address ?? remote.ip
      return addr && !addr.endsWith('.local') ? addr : null
    },
    fetchBytes: async (peerId, req, timeoutMs = 30_000) => {
      const res: unknown = await bytes.request(req, { target: peerId, timeoutMs })
      if (res instanceof ArrayBuffer) return res
      if (ArrayBuffer.isView(res)) return res.buffer.slice(res.byteOffset, res.byteOffset + res.byteLength) as ArrayBuffer
      throw new Error('not bytes')
    },
    serveBytes(handler) {
      bytes.onRequest((req, { peerId }) => handler(req, peerId))
    },
    drop(peerId) {
      try {
        r.getPeers()[peerId]?.connection?.close()
      } catch {
        /* already gone */
      }
    },
    leave() {
      r.leave().catch(() => {})
    },
  }
}
