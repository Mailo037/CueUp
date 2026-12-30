// Small checks for everything that comes from other people's devices.
export const MAX_NAME = 24
const MAX_TITLE = 120
const DAY = 24 * 60 * 60_000

/** A real number in range, or null. */
export const num = (v: unknown, min = -Infinity, max = Infinity): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null

/** A count that can still grow by one. */
export const count = (v: unknown): number | null => (Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 2 ** 50 ? (v as number) : null)

/** A time of day from another device. Clocks may be a little off, but not by years. */
export const cleanTs = (v: unknown, maxAge = DAY): number => {
  const now = Date.now()
  return num(v, now - maxAge, now + DAY) ?? now
}

export const cleanName = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '')

export const cleanTitle = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined
  const s = v.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE)
  return s || undefined
}

export const idList = (v: unknown, max = 20): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64).slice(0, max) : []
