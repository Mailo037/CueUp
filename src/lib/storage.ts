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

/** Only for this tab: gone when it closes. */
export function loadSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

export function saveSession(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value)
  } catch {
    /* ignore */
  }
}

export function remove(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

export const KEYS = {
  name: 'cueup.name',
  color: 'cueup.color',
  design: 'cueup.design',
  layout: 'cueup.layout',
  sideWidth: 'cueup.sideWidth',
  stageHeight: 'cueup.stageHeight',
  bottomChat: 'cueup.bottomChat',
  device: 'cueup.device',
  host: (code: string) => `cueup.host.${code}`,
  trust: (code: string) => `cueup.trust.${code}`,
} as const

/** Your name: remembered across visits only if you ticked "remember", otherwise just for this tab. */
export function loadName(): string | null {
  return load(KEYS.name) ?? loadSession(KEYS.name)
}

export function saveName(name: string, remember: boolean): void {
  saveSession(KEYS.name, name)
  if (remember) save(KEYS.name, name)
  else remove(KEYS.name)
}

/** Keep a name change in the same place the name already lives. */
export function updateName(name: string): void {
  saveName(name, load(KEYS.name) !== null)
}
