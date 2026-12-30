// Signatures for the party host (WebCrypto ECDSA P-256). Works in browsers, the extension and Node.
// The private key never leaves the host's browser. Everyone else only checks signatures.
const ALG = { name: 'ECDSA', namedCurve: 'P-256' } as const
const SIG = { name: 'ECDSA', hash: 'SHA-256' } as const
const enc = new TextEncoder()
const subtle = () => globalThis.crypto.subtle

export const b64u = (buf: ArrayBuffer | Uint8Array): string => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const unb64u = (s: string): Uint8Array<ArrayBuffer> => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

export interface KeyPair {
  /** Public key, raw and base64url. Shared with everyone. */
  pub: string
  priv: CryptoKey
  /** Private key as JWK, to keep it in the host's browser storage. */
  privJwk: JsonWebKey
}

export async function newKeyPair(): Promise<KeyPair> {
  const kp = await subtle().generateKey(ALG, true, ['sign', 'verify'])
  const pub = b64u(await subtle().exportKey('raw', kp.publicKey))
  const privJwk = await subtle().exportKey('jwk', kp.privateKey)
  return { pub, priv: kp.privateKey, privJwk }
}

export const importPrivate = (jwk: JsonWebKey) => subtle().importKey('jwk', jwk, ALG, false, ['sign'])

const pubKeys = new Map<string, Promise<CryptoKey>>()
const importPublic = (pub: string) => {
  let k = pubKeys.get(pub)
  if (!k) {
    k = subtle().importKey('raw', unb64u(pub), ALG, false, ['verify'])
    pubKeys.set(pub, k)
  }
  return k
}

export async function sign(priv: CryptoKey, data: string): Promise<string> {
  return b64u(await subtle().sign(SIG, priv, enc.encode(data)))
}

export async function verify(pub: string, data: string, sig: string): Promise<boolean> {
  try {
    return await subtle().verify(SIG, await importPublic(pub), unb64u(sig), enc.encode(data))
  } catch {
    return false
  }
}

/** Short id of a public key. Goes into party links so guests know which host to trust. */
export async function fingerprint(pub: string): Promise<string> {
  return b64u(await subtle().digest('SHA-256', enc.encode(pub))).slice(0, 12)
}

/**
 * An internet address, hashed per room. Someone patient can still try out all addresses,
 * so these stay in the host's own browser and are never sent to anyone.
 */
export async function hashAddress(room: string, address: string): Promise<string> {
  return b64u(await subtle().digest('SHA-256', enc.encode(room + '|' + address))).slice(0, 16)
}
