// localStorage can be missing or throw (private mode, blocked storage). Never let that break the app.

export function load(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* ignore */
  }
}

export const KEYS = {
  name: 'cueup.name',
  color: 'cueup.color',
  design: 'cueup.design',
} as const
