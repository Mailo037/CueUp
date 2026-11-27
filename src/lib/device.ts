import { CODE_ALPHABET } from './code'
import { KEYS, load, save } from './storage'

/** 8 characters, same alphabet as party codes (no 0/O or 1/I mix-ups). */
export function newDeviceId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  let out = ''
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length]
  return out
}

/** Your ID in every party. It stays the same in this browser, so the host can tell people apart. */
export function deviceId(): string {
  const saved = load(KEYS.device)
  if (saved && /^[A-Z2-9]{8}$/.test(saved)) return saved
  const id = newDeviceId()
  save(KEYS.device, id)
  return id
}
