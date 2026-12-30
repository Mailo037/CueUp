// The host's key lives only in the browser that started the party.
import type { HostIdentity, Policy, Trust } from '../sync/party'
import { importPrivate, newKeyPair } from '../sync/sign'
import { KEYS, load, save } from './storage'

type Stored = { pub: string; priv: JsonWebKey; policy?: Policy; bannedIp?: string[] }

/** Call when you start a party: you become its host. */
export async function becomeHost(code: string): Promise<void> {
  if (load(KEYS.host(code))) return
  try {
    const kp = await newKeyPair()
    save(KEYS.host(code), JSON.stringify({ pub: kp.pub, priv: kp.privJwk } satisfies Stored))
  } catch {
    /* no WebCrypto: the party works, just without host controls */
  }
}

/** Your host key for this party, if you started it in this browser. */
export async function hostIdentity(code: string): Promise<HostIdentity | null> {
  const raw = load(KEYS.host(code))
  if (!raw) return null
  try {
    const s = JSON.parse(raw) as Stored
    const priv = await importPrivate(s.priv)
    return {
      pub: s.pub,
      priv,
      policy: s.policy ?? null,
      // CueUp 1.4 and older kept the addresses inside the rules.
      bannedIp: s.bannedIp ?? (s.policy as { bannedIp?: string[] } | undefined)?.bannedIp ?? [],
      stored: () => (JSON.parse(load(KEYS.host(code)) ?? '{}') as Partial<Stored>).bannedIp ?? [],
      save: (policy, bannedIp) => save(KEYS.host(code), JSON.stringify({ pub: s.pub, priv: s.priv, policy, bannedIp } satisfies Stored)),
    }
  } catch {
    return null
  }
}

/** Which host to believe: the one named in the link, else the one you met first in this party. */
export function hostTrust(code: string, fromLink: string | null): Trust {
  const known = load(KEYS.trust(code))
  return {
    fp: fromLink || known,
    remember: (fp) => save(KEYS.trust(code), fp),
  }
}
