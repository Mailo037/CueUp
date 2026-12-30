// Looking around in a page we don't know: through shadow roots, and only at what people can see.

/** The shadow root of an element, also a closed one (only extensions may ask for those). */
export function shadowOf(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot
  // Only custom elements and a few plain ones can have one. Asking for the rest is a waste.
  if (!(el instanceof HTMLElement) || !(el.localName.includes('-') || el.localName === 'div')) return null
  try {
    return typeof chrome !== 'undefined' ? (chrome.dom?.openOrClosedShadowRoot(el) ?? null) : null
  } catch {
    return null
  }
}

/** Every film is at least this big on the page (400 x 225), unless the window is tiny. */
export const FILM_AREA = 90_000

const ROOTS_MS = 2000
let roots: ShadowRoot[] = []
let rootsAt = -Infinity

/** Every shadow root of the page. Looking for new ones takes a moment on big pages, so not every time. */
function shadowRoots(): ShadowRoot[] {
  const now = performance.now()
  if (now - rootsAt < ROOTS_MS) return roots
  rootsAt = now
  roots = []
  const walk = (root: ParentNode) => {
    for (const el of root.querySelectorAll('*')) {
      const inner = shadowOf(el)
      if (!inner) continue
      roots.push(inner)
      walk(inner)
    }
  }
  walk(document)
  return roots
}

/** Is `el` inside `box`, also through shadow roots? */
export function within(el: Element, box: Element): boolean {
  for (let x: Element | null = el; x; x = parentOf(x)) if (x === box) return true
  return false
}

/** All matches in the page (or in one box), including those inside shadow roots. */
export function findAll<T extends Element>(selector: string, box?: Element): T[] {
  const out = [...(box ?? document).querySelectorAll<T>(selector)]
  for (const r of shadowRoots()) if (r.host.isConnected && (!box || within(r.host, box))) out.push(...r.querySelectorAll<T>(selector))
  return out
}

/** One step up, also out of a shadow root. */
export function parentOf(el: Element): Element | null {
  if (el.parentElement) return el.parentElement
  const root = el.getRootNode()
  return root instanceof ShadowRoot ? root.host : null
}

export function area(el: Element): number {
  const r = el.getBoundingClientRect()
  return Math.max(0, r.width) * Math.max(0, r.height)
}

export function visible(el: Element): boolean {
  const r = el.getBoundingClientRect()
  if (r.width < 1 || r.height < 1) return false
  return el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true
}

/** How much of `inner` lies on `outer`, from 0 to 1. */
export function overlap(inner: Element, outer: Element): number {
  const a = inner.getBoundingClientRect()
  const b = outer.getBoundingClientRect()
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  const own = a.width * a.height
  return w > 0 && h > 0 && own > 0 ? (w * h) / own : 0
}
