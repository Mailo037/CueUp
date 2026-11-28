import { useState, type ReactNode } from 'react'
import { t } from '../copy'
import { IconLayoutBottom, IconLayoutFocus, IconLayoutLeft, IconLayoutRight, IconReset } from './Icons'
import { isCustomSized, LAYOUTS, resetLayoutSizes, setLayout, useLayout, type Layout } from './layout'
import { usePresence } from './motion'
import { useDismiss } from './People'

const ICON: Record<Layout, ReactNode> = {
  right: <IconLayoutRight />,
  left: <IconLayoutLeft />,
  bottom: <IconLayoutBottom />,
  focus: <IconLayoutFocus />,
}

export function LayoutPicker({ unread = 0 }: { unread?: number }) {
  const st = useLayout()
  const [open, setOpen] = useState(false)
  const menu = usePresence(open, 200)
  const ref = useDismiss(open, () => setOpen(false))
  const custom = isCustomSized(st)

  return (
    <div className="picker layout-picker" ref={ref}>
      <button
        type="button"
        className="btn btn-ghost btn-icon"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t.layout}: ${t.layouts[st.layout]}`}
        data-tip={open ? undefined : t.layout}
        onClick={() => setOpen((o) => !o)}
      >
        {ICON[st.layout]}
        {st.layout === 'focus' && unread > 0 && <span className="icon-dot" aria-hidden="true" />}
      </button>
      {menu.mounted && (
        <div className="picker-menu layout-menu" role="menu" aria-label={t.layout} data-leaving={menu.leaving ? '' : undefined}>
          {LAYOUTS.map((l) => (
            <button
              key={l}
              type="button"
              role="menuitemradio"
              aria-checked={l === st.layout}
              className="picker-item"
              onClick={() => {
                setLayout(l)
                setOpen(false)
              }}
            >
              <span className="layout-icon" aria-hidden="true">
                {ICON[l]}
              </span>
              {t.layouts[l]}
            </button>
          ))}
          {custom && (
            <button
              type="button"
              role="menuitem"
              className="picker-item picker-reset"
              onClick={() => {
                resetLayoutSizes()
                setOpen(false)
              }}
            >
              <span className="layout-icon" aria-hidden="true">
                <IconReset size={16} />
              </span>
              {t.layoutReset}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
