import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

export const EXIT_MS = 220

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Runs a state/DOM change inside a blur cross-fade View Transition when supported. */
export function withViewTransition(run: () => void) {
  if (typeof document !== 'undefined' && 'startViewTransition' in document && !reducedMotion()) {
    document.startViewTransition(() => flushSync(run))
  } else {
    run()
  }
}

/**
 * Keeps an element mounted briefly while its blur-out animation plays.
 * `leaving` turns true on the exact render `open` flips to false, avoiding a 1-frame flicker.
 */
export function usePresence(open: boolean, ms = EXIT_MS): { mounted: boolean; leaving: boolean } {
  const [mounted, setMounted] = useState(open)

  useEffect(() => {
    if (open) {
      setMounted(true)
      return
    }
    if (!mounted) return
    if (reducedMotion()) {
      setMounted(false)
      return
    }
    const id = setTimeout(() => setMounted(false), ms)
    return () => clearTimeout(id)
  }, [open, mounted, ms])

  const reduced = reducedMotion()
  return {
    mounted: open || (mounted && !reduced),
    leaving: !open && mounted && !reduced,
  }
}

/**
 * Holds onto removed list items for `ms` with `leaving: true` so they can blur out smoothly
 * in place before disappearing from the DOM without a 1-frame unmount flicker.
 */
export function useExitList<T extends { id: string }>(items: T[], ms = EXIT_MS): { item: T; leaving: boolean }[] {
  const [prevItems, setPrevItems] = useState<T[]>(items)
  const [exiting, setExiting] = useState<Map<string, { item: T; index: number }>>(() => new Map())
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  if (items !== prevItems) {
    setPrevItems(items)
    if (!reducedMotion()) {
      const liveIds = new Set(items.map((x) => x.id))
      const removed: { item: T; index: number }[] = []
      prevItems.forEach((item, index) => {
        if (!liveIds.has(item.id)) removed.push({ item, index })
      })
      const stillExiting = new Map<string, { item: T; index: number }>()
      for (const [id, entry] of exiting) {
        if (!liveIds.has(id)) stillExiting.set(id, entry)
      }
      for (const r of removed) stillExiting.set(r.item.id, r)
      if (removed.length || stillExiting.size !== exiting.size) setExiting(stillExiting)
    } else if (exiting.size) {
      setExiting(new Map())
    }
  }

  useEffect(() => {
    for (const id of exiting.keys()) {
      if (timers.current.has(id)) continue
      const timer = setTimeout(() => {
        timers.current.delete(id)
        setExiting((cur) => {
          if (!cur.has(id)) return cur
          const next = new Map(cur)
          next.delete(id)
          return next
        })
      }, ms)
      timers.current.set(id, timer)
    }
    for (const [id, timer] of timers.current) {
      if (!exiting.has(id)) {
        clearTimeout(timer)
        timers.current.delete(id)
      }
    }
  }, [exiting, ms])

  useEffect(() => {
    const map = timers.current
    return () => {
      for (const id of map.values()) clearTimeout(id)
      map.clear()
    }
  }, [])

  if (!exiting.size) return items.map((item) => ({ item, leaving: false }))

  const liveIds = new Set(items.map((x) => x.id))
  const out: { item: T; leaving: boolean }[] = items.map((item) => ({ item, leaving: false }))
  const ghosts = [...exiting.values()]
    .filter((g) => !liveIds.has(g.item.id))
    .sort((a, b) => a.index - b.index)
  for (const g of ghosts) {
    out.splice(Math.min(g.index, out.length), 0, { item: g.item, leaving: true })
  }
  return out
}
