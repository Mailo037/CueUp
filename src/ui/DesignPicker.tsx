import { useEffect, useRef, useState } from 'react'
import { t } from '../copy'
import { DESIGNS, setDesign, useDesign } from './design'
import { IconPalette } from './Icons'
import { usePresence } from './motion'

export function DesignPicker() {
  const design = useDesign()
  const [open, setOpen] = useState(false)
  const menu = usePresence(open, 200)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  return (
    <div className="picker" ref={ref}>
      <button
        type="button"
        className="btn btn-ghost btn-icon"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t.design}: ${t.designs[design]}`}
        data-tip={open ? undefined : t.design}
        onClick={() => setOpen((o) => !o)}
      >
        <IconPalette />
      </button>
      {menu.mounted && (
        <div className="picker-menu" role="menu" data-leaving={menu.leaving ? '' : undefined}>
          {DESIGNS.map((d) => (
            <button
              key={d}
              type="button"
              role="menuitemradio"
              aria-checked={d === design}
              className="picker-item"
              onClick={() => {
                setDesign(d)
                setOpen(false)
              }}
            >
              <span className={`swatch swatch-${d}`} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              {t.designs[d]}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
