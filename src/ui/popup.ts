import { useEffect, useLayoutEffect, useRef } from 'react'

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), a[href]'

/**
 * Keyboard and click behaviour for a popup. Put the ref around the button and the popup.
 * The popup has role="menu" (arrow keys move, Tab closes) or role="dialog" (Tab moves).
 * Opening moves the focus in, Escape closes and brings it back to the button.
 */
export function usePopup(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef(close)
  useLayoutEffect(() => {
    latest.current = close
  })
  useEffect(() => {
    const box = ref.current
    if (!open || !box) return
    const panel = box.querySelector<HTMLElement>('[role="menu"], [role="dialog"]')
    const button = box.querySelector<HTMLElement>('[aria-haspopup]')
    const items = () => [...(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
    const isMenu = panel?.getAttribute('role') === 'menu'
    if (panel) panel.inert = false
    const start = panel?.querySelector<HTMLElement>('[aria-checked="true"]') ?? items()[0]
    start?.focus({ preventScroll: true })

    const onPointer = (e: Event) => {
      if (!box.contains(e.target as Node)) latest.current()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        latest.current()
        button?.focus()
        return
      }
      if (!isMenu || !panel?.contains(document.activeElement)) return
      const list = items()
      const i = list.indexOf(document.activeElement as HTMLElement)
      const to =
        e.key === 'ArrowDown'
          ? (i + 1) % list.length
          : e.key === 'ArrowUp'
            ? (i + list.length - 1) % list.length
            : e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? list.length - 1
                : -1
      if (to >= 0) {
        e.preventDefault()
        list[to]?.focus()
      } else if (e.key === 'Tab') {
        // It fades out for a moment and must not catch the focus. The browser goes on from the button.
        panel.inert = true
        button?.focus()
        latest.current()
      }
    }
    // Something in here had the focus and is about to disappear: don't lose the place on the page.
    const onChosen = () => {
      if (isMenu) button?.focus({ preventScroll: true })
    }
    panel?.addEventListener('click', onChosen)
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      panel?.removeEventListener('click', onChosen)
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return ref
}
