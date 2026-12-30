import { useState } from 'react'
import { t } from '../copy'
import { DESIGNS, setDesign, useDesign } from './design'
import { IconPalette } from './Icons'
import { usePresence } from './motion'
import { usePopup } from './popup'

export function DesignPicker() {
  const design = useDesign()
  const [open, setOpen] = useState(false)
  const menu = usePresence(open, 200)
  const ref = usePopup(open, () => setOpen(false))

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
        <div className="picker-menu" role="menu" aria-label={t.design} data-leaving={menu.leaving ? '' : undefined}>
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
