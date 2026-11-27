// Keeps the browser's "install app" prompt so we can offer a button for it.
import { useSyncExternalStore } from 'react'

type InstallEvent = Event & { prompt: () => Promise<void> }

let deferred: InstallEvent | null = null
const subs = new Set<() => void>()
const notify = () => subs.forEach((cb) => cb())

export function listenForInstall() {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallEvent
    notify()
  })
  addEventListener('appinstalled', () => {
    deferred = null
    notify()
  })
}

export async function promptInstall() {
  const d = deferred
  if (!d) return
  deferred = null
  notify()
  await d.prompt().catch(() => {})
}

export function useInstallable() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => {
        subs.delete(cb)
      }
    },
    () => deferred !== null,
  )
}
