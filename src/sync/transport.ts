// A transport moves JSON messages between the people in one room.
// The party logic on top does not care how the bytes travel.

export type TransportEvents = {
  message: (data: unknown, from: string) => void
  join: (peerId: string) => void
  leave: (peerId: string) => void
}

export interface Transport {
  readonly selfId: string
  /** Send to one peer, or to everyone when `to` is left out. */
  send(data: unknown, to?: string): void
  on<K extends keyof TransportEvents>(event: K, cb: TransportEvents[K]): void
  /** Round trip time to a peer in ms, if the transport can measure it. */
  ping?(peerId: string): Promise<number>
  /** The internet address a peer connects from, if the transport can tell. */
  address?(peerId: string): Promise<string | null>
  /** Close the connection to one peer. */
  drop?(peerId: string): void
  /** Ask one peer for bytes (a piece of a shared file). Rejects on error or timeout. */
  fetchBytes?(peerId: string, req: BytesRequest, timeoutMs?: number): Promise<ArrayBuffer>
  /** Answer byte requests from others. Throw to say no. */
  serveBytes?(handler: (req: unknown, from: string) => Promise<ArrayBuffer>): void
  leave(): void
}

/** Which piece of which file. */
export type BytesRequest = { id: string; b: number }

export type TransportKind = 'p2p' | 'local'

/** `?net=local` syncs tabs of the same browser without any network. Handy for testing. */
export function pickTransport(): TransportKind {
  try {
    const q = new URLSearchParams(location.search).get('net') ?? new URLSearchParams(location.hash.slice(1)).get('net')
    if (q === 'local') return 'local'
  } catch {
    /* not in a browser */
  }
  return import.meta.env.VITE_TRANSPORT === 'local' ? 'local' : 'p2p'
}

export async function openTransport(room: string, kind: TransportKind = pickTransport()): Promise<Transport> {
  if (kind === 'local') {
    const { localTransport } = await import('./local')
    return localTransport(room)
  }
  const { p2pTransport } = await import('./p2p')
  return p2pTransport(room)
}

export class Listeners {
  private map: { [K in keyof TransportEvents]: TransportEvents[K][] } = { message: [], join: [], leave: [] }
  on<K extends keyof TransportEvents>(event: K, cb: TransportEvents[K]) {
    this.map[event].push(cb)
  }
  emit<K extends keyof TransportEvents>(event: K, ...args: Parameters<TransportEvents[K]>) {
    for (const cb of this.map[event]) (cb as (...a: unknown[]) => void)(...args)
  }
}
