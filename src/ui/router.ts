import { useEffect, useState, type MouseEvent } from 'react'
import { withViewTransition } from './motion'

export function navigate(to: string, replace = false) {
  const go = () => {
    if (replace) history.replaceState(null, '', to)
    else history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
    if (!replace) scrollTo(0, 0)
  }
  withViewTransition(go)
}

export function useLocation() {
  const [loc, setLoc] = useState(() => ({ path: location.pathname, search: location.search }))
  useEffect(() => {
    const on = () => setLoc({ path: location.pathname, search: location.search })
    addEventListener('popstate', on)
    return () => removeEventListener('popstate', on)
  }, [])
  return loc
}

/** Plain <a> that navigates without a reload. */
export function linkProps(to: string) {
  return {
    href: to,
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
      e.preventDefault()
      navigate(to)
    },
  }
}
