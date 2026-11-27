import { useSyncExternalStore } from 'react'
import { KEYS, load, save } from '../lib/storage'

export const DESIGNS = ['kino', 'pop', 'klar'] as const
export type Design = (typeof DESIGNS)[number]

// Browser UI color per design (address bar on phones).
const THEME_COLOR: Record<Design, string> = { kino: '#110A0D', pop: '#EDE8FF', klar: '#F6F7F9' }

const subs = new Set<() => void>()

function initial(): Design {
  try {
    const q = new URLSearchParams(location.search).get('design')
    if (q && (DESIGNS as readonly string[]).includes(q)) return q as Design
  } catch {
    /* ignore */
  }
  const saved = load(KEYS.design)
  return saved && (DESIGNS as readonly string[]).includes(saved) ? (saved as Design) : 'klar'
}

let current: Design = initial()

export function applyDesign(d: Design = current) {
  document.documentElement.dataset.design = d
  const meta = document.querySelector('meta[name="theme-color"]')
  const dark = d === 'klar' && matchMedia('(prefers-color-scheme: dark)').matches
  meta?.setAttribute('content', dark ? '#0B0D10' : THEME_COLOR[d])
}

export function setDesign(d: Design) {
  current = d
  save(KEYS.design, d)
  applyDesign(d)
  for (const cb of subs) cb()
}

export function useDesign(): Design {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => {
        subs.delete(cb)
      }
    },
    () => current,
  )
}
