// Room codes: 6 characters, no look-alikes (no I, L, O, 0, 1).
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 6

export function newCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH)
  crypto.getRandomValues(bytes)
  let out = ''
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length]
  return out
}

/** Clean up what someone typed: "k7q-x4m" -> "K7QX4M". Returns null if it can't be a code. */
export function normalizeCode(input: string): string | null {
  const c = input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  if (c.length !== CODE_LENGTH) return null
  for (const ch of c) if (!CODE_ALPHABET.includes(ch)) return null
  return c
}

/** Find a code inside a pasted party link or plain text. */
export function codeFromText(input: string): string | null {
  const m = input.match(/\/r\/([A-Za-z0-9]{6})(?![A-Za-z0-9])/)
  if (m) return normalizeCode(m[1])
  return normalizeCode(input.trim())
}

export function randomId(len = 10): string {
  const bytes = new Uint8Array(len)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('')
}
